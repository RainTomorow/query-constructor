import duckdb
import logging
from config import DB_CONFIG, APP_DIR

logger = logging.getLogger(__name__)

class DatabaseManager:
    def __init__(self):
        self.connection = None

    def init_db(self):
        try:
            self.connection = duckdb.connect(database=':memory:', config=DB_CONFIG)
            self.connection.execute(f"SET home_directory='{str(APP_DIR)}';")
            logger.info(f"DuckDB connection initialized. Home directory: {APP_DIR}")
        except Exception as e:
            logger.critical(f"DB init error: {e}", exc_info=True) 
            raise
    
    def get_connection(self):
        return self.connection
    
    def close(self):
        if self.connection:
            self.connection.close()
            logger.info("DB connection closed.")

db_manager = DatabaseManager()