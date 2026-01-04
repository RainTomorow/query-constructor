import threading
import time
import psutil
import pandas as pd
import io
import json
import logging
from functools import cmp_to_key
from utils import ResourceMonitor, get_series, convert_results_to_tsv
from database import db_manager

logger = logging.getLogger(__name__)

def run_queries(main_query, summary_query, user_ip, sid, user_query_data, socketio):
    main_cursor, summary_cursor = None, None
    db_connection = db_manager.get_connection()
    monitor = ResourceMonitor()
    monitor.start()
    start_time = time.time()

    try:
        if summary_query:
            summary_cursor = db_connection.cursor()
            summary_cursor.execute(summary_query)
            summary_results = summary_cursor.fetchall()
            summary_columns = [desc[0] for desc in summary_cursor.description] if summary_cursor.description else []
            user_query_data[sid]['summary_results'] = summary_results
            user_query_data[sid]['summary_columns'] = summary_columns
            summary_cursor.close()
            summary_cursor = None

        main_cursor = db_connection.cursor()
        main_cursor.execute(main_query)
        query_columns = [desc[0] for desc in main_cursor.description] if main_cursor.description else []
        results = []
        while True:
            if user_query_data.get(sid, {}).get("cancel", False):
                break
            row = main_cursor.fetchone()
            if row is None: break
            results.append(row)
        main_cursor.close()
        main_cursor = None

        monitor.stop()
        monitor.join()

        end_time = time.time()
        execution_duration = end_time - start_time
        peak_ram_mb = monitor.peak_ram / 1024 / 1024
        ram_delta_mb = (monitor.end_ram - monitor.start_ram) / 1024 / 1024
        
        metrics = {
            "exec_time_sec": round(execution_duration, 4),
            "peak_ram_mb": round(peak_ram_mb, 1),
            "ram_delta_mb": round(ram_delta_mb, 1),
            "rows_fetched": len(results),
            "system_ram_pct": round(psutil.virtual_memory().percent, 1)
        }

        if user_query_data.get(sid, {}).get("cancel", False):
            socketio.emit('query_cancelled', room=sid)
        else:
            user_query_data[sid]['query_results'] = results
            user_query_data[sid]['query_columns'] = query_columns
            socketio.emit('query_result', {
                "results": results, 
                "columns": query_columns, 
                "summaryResults": user_query_data[sid].get('summary_results'), 
                "summaryColumns": user_query_data[sid].get('summary_columns'),
                "metrics": metrics
            }, room=sid)
            
    except Exception as e:
        monitor.stop()
        logger.error(f"Query error for SID {sid}: {e} [IP: {user_ip}]")
        socketio.emit('query_error', {"error": str(e)}, room=sid)
    finally:
        if main_cursor: main_cursor.close()
        if summary_cursor: summary_cursor.close()
        if sid in user_query_data: user_query_data[sid]['running'] = False

def run_export_task(sid, user_ip, results_to_export, columns_for_export, summary_results, summary_columns, socketio):
    try:
        output = io.BytesIO()
        df = pd.DataFrame(results_to_export, columns=columns_for_export) 
        with pd.ExcelWriter(output, engine='xlsxwriter') as writer:
            df.to_excel(writer, index=False, sheet_name='Query Results')
            workbook  = writer.book
            worksheet = writer.sheets['Query Results']

            if summary_results and summary_columns:
                totals_map = dict(zip(summary_columns, summary_results[0]))
                aligned_total_row = [totals_map.get(col) for col in columns_for_export]
                
                label_placed = False
                for i, col in enumerate(columns_for_export):
                    if col not in totals_map:
                        aligned_total_row[i] = "Всього"
                        label_placed = True
                        break
                if not label_placed and aligned_total_row:
                     aligned_total_row[0] = "Всього"

                bold_format = workbook.add_format({'bold': True})
                worksheet.write_row(len(df) + 1, 0, [''] * len(df.columns))
                worksheet.write_row(len(df) + 2, 0, aligned_total_row, bold_format)

            for i, col_name in enumerate(df.columns):
                series = get_series(df, col_name) 
                max_len_data = series.map(len).max() if not series.empty else 0
                max_length = max(max_len_data, len(str(col_name))) + 2
                worksheet.set_column(i, i, max_length)
                
            if "customer_id" in df.columns:
                cell_format = workbook.add_format({'num_format': '0'})
                col_idx = df.columns.get_loc("customer_id")
                worksheet.set_column(col_idx, col_idx, None, cell_format)
                
        output.seek(0)
        socketio.emit('export_complete', {'data': output.getvalue()}, room=sid)
    except Exception as e:
        logger.error(f"Excel export task error for SID {sid}: {e} [IP: {user_ip}]", exc_info=True)
        socketio.emit('query_error', {"error": f"Excel export failed: {str(e)}"}, room=sid)

def run_text_export_task(current_sid, current_sort_order_param, current_user_ip, results_to_export, columns_for_export, summary_results, summary_columns, socketio):
    try:
        if not results_to_export or not columns_for_export:
            socketio.emit('query_error', {"error": "Failed to retrieve data for text export."}, room=current_sid)
            return
            
        sorted_results_for_tsv = results_to_export
        if current_sort_order_param:
            try:
                sort_order_list = json.loads(current_sort_order_param)
                if sort_order_list:
                    def cmp_rows_for_tsv(a, b):
                        for sort_item in sort_order_list:
                            col_idx = sort_item.get("col")
                            if not (isinstance(col_idx, int) and 0 <= col_idx < len(columns_for_export)): continue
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
                    sorted_results_for_tsv = sorted(sorted_results_for_tsv, key=cmp_to_key(cmp_rows_for_tsv))
            except Exception as e: 
                logger.error(f"Sorting error text export SID {current_sid}: {e}")
        
        rows_for_tsv = sorted_results_for_tsv
        if summary_results and summary_columns:
            totals_map = dict(zip(summary_columns, summary_results[0]))
            aligned_total_row = [totals_map.get(col) for col in columns_for_export]
            
            label_placed = False
            for i, col in enumerate(columns_for_export):
                if col not in totals_map:
                    aligned_total_row[i] = "Всього"
                    label_placed = True
                    break
            if not label_placed and aligned_total_row:
                 aligned_total_row[0] = "Всього"

            blank_row = [''] * len(columns_for_export)
            rows_for_tsv = rows_for_tsv + [blank_row] + [aligned_total_row]

        tsv_data_string = convert_results_to_tsv(columns_for_export, rows_for_tsv)
        socketio.emit('text_export_complete', {'textData': tsv_data_string}, room=current_sid)
    except Exception as e:
        logger.error(f"Error in run_text_export_task SID {current_sid}: {e} [IP: {current_user_ip}]", exc_info=True)
        socketio.emit('query_error', {"error": f"Text export failed: {str(e)}"}, room=current_sid)