import logging
import threading
import json
import pandas as pd
from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit
from functools import cmp_to_key

# Local imports
import config
from database import db_manager
from utils import load_f_from_parquet
from tasks import run_queries, run_export_task, run_text_export_task

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = Flask(__name__)
socketio = SocketIO(app, async_mode='threading')

user_query_data = {}

@app.route('/')
def home():
    F_data = load_f_from_parquet(config.FILES['dropdown_values'])
    
    # We pass the config variables to the frontend via Jinja
    try:
        return render_template(
            "index.html",
            D=config.DIMENSIONS,
            M=config.MEASURES,
            F=F_data,
            T=len(F_data),
            pre_selections=config.PRE_SELECTIONS,
            predefined_query=config.PREDEFINED_QUERY,
            db_schema=config.DB_SCHEMA,  # Passing schema from Python config
            smart_filter_columns=config.SMART_FILTER_COLUMNS
        )
    except Exception as e:
        logger.error(f"Render failed: {e}")
        return "Error: Failed to render template", 500

@socketio.on('execute_query')
def execute_query_socket(data):
    sid = request.sid
    user_ip = request.remote_addr
    main_query, summary_query = data.get('mainQuery'), data.get('summaryQuery')

    if not main_query:
        emit('query_error', {"error": "No query provided."}, room=sid)
        return
    if sid in user_query_data and user_query_data[sid].get("running", False):
        emit('query_error', {"error": "Query already running."}, room=sid)
        return

    user_query_data[sid] = {"running": True, "cancel": False}
    threading.Thread(target=run_queries, args=(main_query, summary_query, user_ip, sid, user_query_data, socketio)).start()

@socketio.on('cancel_query')
def cancel_query_socket():
    sid = request.sid
    if sid in user_query_data and user_query_data[sid].get("running", False):
        user_query_data[sid]["cancel"] = True
        emit('query_cancellation_acknowledged', {"message": "Cancellation request received."}, room=sid)
    else:
        emit('query_error', {"error": "No query running to cancel or invalid session."}, room=sid)

@app.route('/export_to_excel')
def export_to_excel_route(): 
    sid = request.args.get('sid')
    user_ip = request.remote_addr
    if not sid or sid not in user_query_data:
        return jsonify({"error": "No results to export or invalid session."}), 400
    
    data_store = user_query_data[sid]
    query_results = data_store.get('query_results')
    query_columns = data_store.get('query_columns')
    summary_results = data_store.get('summary_results')
    summary_columns = data_store.get('summary_columns')

    if not query_results or not query_columns:
        return jsonify({"error": "No data available in results to export."}), 400

    sort_order_param = request.args.get('sortOrder')
    sorted_results = list(query_results) if query_results else [] 
    if sort_order_param and sorted_results:
        try:
            sort_order = json.loads(sort_order_param)
            if sort_order:
                def cmp_rows(a, b):
                    for sort_item in sort_order:
                        col_idx = sort_item.get("col")
                        if not (isinstance(col_idx, int) and 0 <= col_idx < len(a) and 0 <= col_idx < len(b)): continue 
                        direction = sort_item.get("direction", 1)
                        val_a, val_b = a[col_idx], b[col_idx]
                        try:
                            num_a = float(str(val_a).replace(',', '.')) if pd.notna(val_a) else float('-inf')
                            num_b = float(str(val_b).replace(',', '.')) if pd.notna(val_b) else float('-inf')
                            if num_a != num_b: return int((num_a - num_b) * direction)
                        except (ValueError, TypeError):
                            str_a = str(val_a if pd.notna(val_a) else "")
                            str_b = str(val_b if pd.notna(val_b) else "")
                            if str_a != str_b: return (-1 if str_a < str_b else 1) * direction
                    return 0
                sorted_results = sorted(sorted_results, key=cmp_to_key(cmp_rows))
        except Exception as e:
            logger.error(f"Sorting error during Excel export for SID {sid}: {e}")
    
    threading.Thread(target=run_export_task, args=(sid, user_ip, sorted_results, query_columns, summary_results, summary_columns, socketio)).start()
    return jsonify({"message": "Excel export started."}), 202

@app.route('/request_text_export')
def request_text_export_route(): 
    sid = request.args.get('sid')
    sort_order_param = request.args.get('sortOrder') 
    user_ip = request.remote_addr
    if not sid or sid not in user_query_data:
        return jsonify({"error": "No data available or invalid session."}), 400

    data_store = user_query_data.get(sid, {})
    query_results = data_store.get('query_results')
    query_columns = data_store.get('query_columns')
    summary_results = data_store.get('summary_results')
    summary_columns = data_store.get('summary_columns')

    if not query_results or not query_columns:
        return jsonify({"error": "No query results found."}), 400
    results_copy = list(query_results) if query_results else []
    columns_copy = list(query_columns) if query_columns else []
    
    threading.Thread(target=run_text_export_task, args=(sid, sort_order_param, user_ip, results_copy, columns_copy, summary_results, summary_columns, socketio)).start()
    return jsonify({"message": "Text export initiated."}), 202

@socketio.on('disconnect')
def on_disconnect():
    sid = request.sid
    if sid in user_query_data:
        if user_query_data[sid].get("running", False):
            user_query_data[sid]["cancel"] = True
        user_query_data.pop(sid, None)
    logger.info(f"User disconnected: SID {sid}.")

def main():
    try:
        db_manager.init_db()
        logger.info("Starting Flask-SocketIO server on host 0.0.0.0 port 5000.")
        socketio.run(app, host='0.0.0.0', port=5000, debug=False, allow_unsafe_werkzeug=True)
    except Exception as e:
        logger.critical(f"Application critical error: {e}", exc_info=True)
    finally:
        db_manager.close()

if __name__ == '__main__':
    main()