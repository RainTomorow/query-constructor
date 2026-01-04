import pyarrow as pa
import pyarrow.parquet as pq
import numpy as np
import random
from datetime import date, timedelta
import os

def generate_datasets():
    print("Generating data via PyArrow... This may take a moment.")

    # --- CONFIGURATION ---
    NUM_CUSTOMERS = 50000
    NUM_TRANSACTIONS = 300000  # Results in ~1.5M rows
    DATE_START = date(2024, 1, 1)
    DATE_END = date(2025, 12, 31)
    
    # --- HELPER FUNCTIONS ---
    def generate_dates(start, end, n):
        days_range = (end - start).days
        random_days = np.random.randint(0, days_range + 1, size=n)
        # Vectorized date generation
        base = np.array([start], dtype='datetime64[D]')
        dates = base + random_days
        return dates

    # --- 1. GENERATE CENTRAL.PARQUET ---
    print("Building central.parquet...")
    
    # A. Generate Transaction Level Data (txid, customer, date, location)
    # txid: int64
    tx_ids = np.arange(1, NUM_TRANSACTIONS + 1, dtype=np.int64)
    
    # customer_id: int32 (0 or 1-50000)
    customers = np.random.randint(0, NUM_CUSTOMERS + 1, size=NUM_TRANSACTIONS, dtype=np.int32)
    # Force 40% to be 0 (unloyal)
    mask_unloyal = np.random.rand(NUM_TRANSACTIONS) < 0.4
    customers[mask_unloyal] = 0
    
    # date: string (YYYY-MM-DD)
    dates_dt64 = generate_dates(DATE_START, DATE_END, NUM_TRANSACTIONS)
    dates_str = dates_dt64.astype(str)
    
    # location_id: int8 (1-3)
    locations = np.random.randint(1, 4, size=NUM_TRANSACTIONS, dtype=np.int8)
    
    # B. Explode to Row Level (Items)
    # Items per transaction: 1-10
    items_per_tx = np.random.randint(1, 11, size=NUM_TRANSACTIONS, dtype=np.int32)
    
    # Repeats for explosion
    repeats = items_per_tx
    
    # Explode columns
    col_txid = np.repeat(tx_ids, repeats)
    col_customer = np.repeat(customers, repeats)
    col_date = np.repeat(dates_str, repeats)
    col_loc_id = np.repeat(locations, repeats)
    
    num_rows = len(col_txid)
    
    # C. Generate Item Specifics
    # id: int64 (Sequential)
    col_id = np.arange(1, num_rows + 1, dtype=np.int64)
    
    # product_id: int8 (1-10)
    col_prod_id = np.random.randint(1, 11, size=num_rows, dtype=np.int8)
    
    # product_name: string (Dictionary encoded automatically by Parquet if repetitive, but we pass as string)
    # Create map array
    prod_names_map = np.array([f"product_{chr(64+i)}" for i in range(0, 11)]) # Index 1-11
    col_prod_name = prod_names_map[col_prod_id]
    
    # location_name: string
    loc_names_map = np.array(["", "location_A", "location_B", "location_C"]) # Index 0-3
    col_loc_name = loc_names_map[col_loc_id]
    
    # qty: int32 (1-20)
    col_qty = np.random.randint(1, 21, size=num_rows, dtype=np.int32)
    
    # turnover: double (0.01 - 100.00)
    col_turnover = np.round(np.random.uniform(0.01, 100.00, size=num_rows), 2)
    # yes, this means that the prices for products are purely random - don't care
    
    # year: int32
    col_year = dates_dt64.astype('datetime64[Y]').astype(int) + 1970
    col_year = np.repeat(col_year, repeats).astype(np.int32)
    
    # month: string (YYYY-MM)
    col_month = np.repeat(dates_dt64.astype('datetime64[M]').astype(str), repeats)
    
    # is_test: int8 (0 or 1, 99.9% 0)
    col_is_test = np.where(np.random.rand(num_rows) > 0.999, 1, 0).astype(np.int8)

    # --- DEFINE SCHEMA & WRITE CENTRAL ---
    central_schema = pa.schema([
        ('customer_id', pa.int32()),
        ('product_id', pa.int8()),
        ('product_name', pa.string()),
        ('location_id', pa.int8()),
        ('location_name', pa.string()),
        ('qty', pa.int32()),
        ('turnover', pa.float64()),
        ('date', pa.string()),
        ('year', pa.int32()),
        ('month', pa.string()),
        ('txid', pa.int64()),
        ('id', pa.int64()),
        ('is_test', pa.int8())
    ])

    central_batch = pa.RecordBatch.from_arrays(
        [
            col_customer, col_prod_id, col_prod_name, col_loc_id, col_loc_name, 
            col_qty, col_turnover, col_date, col_year, col_month, 
            col_txid, col_id, col_is_test
        ],
        schema=central_schema
    )
    
    table_central = pa.Table.from_batches([central_batch])
    pq.write_table(table_central, 'central.parquet', compression='snappy')
    
    file_size_mb = os.path.getsize('central.parquet') / (1024 * 1024)
    print(f"central.parquet created: {num_rows} rows, {file_size_mb:.2f} MB")

    # --- 2. GENERATE CUSTOMER_SEGMENT.PARQUET ---
    print("Building customer_segment.parquet...")
    
    segment_names = [
        "VIP_CLIENT", "TO_RECEIVE_GIFT", "TO_PROMOTE_UPSALE", 
        "NEW_ARRIVAL", "CHURN_RISK", "HIGH_SPENDER", 
        "BUDGET_SHOPPER", "WEEKEND_VISITOR", "ONLINE_USER", "LOYALTY_MEMBER"
    ]
    
    # Generate segments
    # Logic: Create a list of (cid, segment) tuples
    cids = np.arange(1, NUM_CUSTOMERS + 1, dtype=np.int32)
    
    # To be efficient, we can pre-generate count of segments per user
    counts = np.random.randint(0, 11, size=NUM_CUSTOMERS) # 0 to 10 segments
    
    # Create exploded arrays
    seg_cids = np.repeat(cids, counts)
    
    # Assign random segments
    # Since pure random choice per row is slow in loop, we can just assign randomly from list
    # Note: This might theoretically create duplicates for one user, but with 10 options and small k, it's rare-ish.
    # To be strictly correct (no dups per user), we'd need a slower loop or clever matrix logic.
    # Given the request context, a vectorized 'choice' is usually sufficient for mock data.
    
    total_seg_rows = len(seg_cids)
    seg_indices = np.random.randint(0, len(segment_names), size=total_seg_rows)
    seg_vals = np.array(segment_names)[seg_indices]
    
    # Remove duplicates (customer_id, segment_name)
    # Simple way: DataFrame drop_duplicates (fastest for dev time vs pure numpy complexity)
    # But since we want PyArrow/Numpy purity where possible:
    # We will just write it and assume the slight overlap is acceptable noise for 100MB mock data, 
    # OR strictly: use pandas for this specific de-dupe step as it's efficient.
    import pandas as pd
    df_seg = pd.DataFrame({'customer_id': seg_cids, 'segment_name': seg_vals})
    df_seg.drop_duplicates(inplace=True)
    
    seg_schema = pa.schema([
        ('customer_id', pa.int32()),
        ('segment_name', pa.string())
    ])
    
    table_seg = pa.Table.from_pandas(df_seg, schema=seg_schema)
    pq.write_table(table_seg, 'customer_segment.parquet', compression='snappy')
    print("customer_segment.parquet created.")

    # --- 3. GENERATE CUSTOMER_INFO.PARQUET ---
    print("Building customer_info.parquet...")
    
    info_cids = np.arange(1, NUM_CUSTOMERS + 1, dtype=np.int32)
    info_ages = np.random.randint(18, 100, size=NUM_CUSTOMERS, dtype=np.int16)
    info_phones = np.random.randint(1000000000, 9999999999, size=NUM_CUSTOMERS, dtype=np.int64)
    
    info_schema = pa.schema([
        ('customer_id', pa.int32()),
        ('customer_age', pa.int16()),
        ('customer_phone', pa.int64())
    ])
    
    table_info = pa.Table.from_arrays(
        [info_cids, info_ages, info_phones],
        schema=info_schema
    )
    pq.write_table(table_info, 'customer_info.parquet', compression='snappy')
    print("customer_info.parquet created.")
    print("Done!")

if __name__ == "__main__":
    generate_datasets()