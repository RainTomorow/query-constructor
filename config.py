import os
from pathlib import Path

# --- PATHS ---
APP_DIR = Path(__file__).parent
PARQUET_DIR = APP_DIR / "data"

FILES = {
    "central": PARQUET_DIR / "central.parquet",
    "customer_segment": PARQUET_DIR / "customer_segment.parquet",
    "customer_info": PARQUET_DIR / "customer_info.parquet",
    "dropdown_values": PARQUET_DIR / "dropdown_values.parquet"
}

# --- DATABASE SETTINGS ---
DB_CONFIG = {
    "memory_limit": "5.25GB",
    "allow_unsigned_extensions": "true"
}

# --- DATA MODEL ---
DIMENSIONS = [
    'customer_id', 'product_name', 'product_id', 'location_name', 'location_id',
    'date', 'year', 'month', 'txid', 'id', 'is_test',
    'segment_name', 'customer_age', 'customer_phone'
]

MEASURES = [
    {'turnover': 'ROUND(SUM("turnover"), 2) AS "turnover"'},
    {'qty': 'ROUND(SUM("qty"), 2) AS "qty"'},
    {'avg check': 'ROUND(SUM("turnover") / NULLIF(COUNT(DISTINCT "txid"), 0), 2) AS "avg check"'}
]

DB_SCHEMA = {
    "main": {
        "table": "read_parquet('data/central.parquet')",
        "alias": "l",
        "columns": ["customer_id", "product_id", "product_name", "location_id", "location_name", "qty", "turnover", "date", "year", "month", "txid", "id", "is_test"]
    },
    "joinedTables": [
        {
            "id": "customer_info",
            "table": "read_parquet('data/customer_info.parquet')",
            "alias": "c",
            "type": "one-to-many",
            "joinOn": {"main": "customer_id", "related": "customer_id"},
            "defaultJoin": "LEFT JOIN",
            "columns": ["customer_age", "customer_phone"]
        },
        {
            "id": "customer_segment",
            "table": "read_parquet('data/customer_segment.parquet')",
            "alias": "r",
            "type": "many-to-many",
            "joinOn": {"main": "customer_id", "related": "customer_id"},
            "columns": ["segment_name"],
            "defaultJoin": "LEFT JOIN"
        }
    ]
}

# --- UI BEHAVIOR ---
PRE_SELECTIONS = {"is_test": "0"}

SMART_FILTER_COLUMNS = ["customer_id", "txid", "id"]

PREDEFINED_QUERY = f"SELECT * FROM read_parquet('{FILES['central']}') WHERE \"is_test\"='0' LIMIT 1000"