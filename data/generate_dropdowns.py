import pandas as pd
import numpy as np
import os

def generate_dropdowns():
    print("Generating dropdown_values.parquet...")

    # Define source files and columns to extract
    sources = [
        ("central.parquet", [
            "product_name", "location_name", "date", "year", "month", 
            "is_test", "product_id", "location_id"
        ]),
        ("customer_info.parquet", [
            "customer_age"
        ]),
        ("customer_segment.parquet", [
            "segment_name"
        ])
    ]

    distinct_values = {}
    
    for filename, cols in sources:
        if not os.path.exists(filename):
            print(f"Warning: {filename} not found. Skipping.")
            continue
            
        print(f"Reading {filename}...")
        df = pd.read_parquet(filename)
        
        for col in cols:
            if col in df.columns:
                # Get distinct values, dropping nulls
                uniques = df[col].dropna().unique()
                
                # Format values to strings cleanly (Fix for 2025.0 issue)
                cleaned_values = []
                for val in uniques:
                    # Check if value is a number (int or float)
                    if isinstance(val, (int, float, np.integer, np.floating)):
                        # If it's a float like 2025.0, convert to int first to drop decimal
                        if float(val).is_integer():
                            cleaned_values.append(str(int(val)))
                        else:
                            cleaned_values.append(str(val))
                    else:
                        cleaned_values.append(str(val))
                
                # Sort the values (descending for time, ascending for others)
                if col in ["date", "year", "month"]:
                    cleaned_values.sort(reverse=True)
                else:
                    try:
                        cleaned_values.sort()
                    except:
                        pass # mixed types sorting fallback
                
                distinct_values[col] = cleaned_values
                print(f" -> {col}: {len(cleaned_values)} distinct values")

    if not distinct_values:
        print("No data found.")
        return

    # Pad columns to same length for DataFrame
    max_len = max(len(vals) for vals in distinct_values.values())
    data_dict = {}
    for col, vals in distinct_values.items():
        # Pad with None
        padded = vals + [None] * (max_len - len(vals))
        data_dict[col] = padded

    # Create DataFrame ensuring string type
    df_dropdowns = pd.DataFrame(data_dict).astype(str)
    
    # Replace the string 'None' (from padding) with actual None or empty string if preferred
    # But usually 'None' string in dropdowns is ugly. 
    # Let's replace 'None' and 'nan' with actual None so pyarrow handles them as nulls
    df_dropdowns = df_dropdowns.replace({'None': None, 'nan': None})

    output_path = "dropdown_values.parquet"
    df_dropdowns.to_parquet(output_path, index=False)
    print(f"Successfully saved {output_path}")

if __name__ == "__main__":
    generate_dropdowns()