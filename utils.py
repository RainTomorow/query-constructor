import threading
import psutil
import os
import time
import logging
import pandas as pd
from pathlib import Path

logger = logging.getLogger(__name__)

class ResourceMonitor(threading.Thread):
    def __init__(self):
        super().__init__()
        self.process = psutil.Process(os.getpid())
        self.running = True
        self.peak_ram = 0
        self.start_ram = 0
        self.end_ram = 0

    def run(self):
        try:
            self.start_ram = self.process.memory_info().rss
            self.peak_ram = self.start_ram
            while self.running:
                try:
                    current_ram = self.process.memory_info().rss
                    if current_ram > self.peak_ram:
                        self.peak_ram = current_ram
                except Exception:
                    pass
                time.sleep(0.1)
        except Exception as e:
            logger.error(f"Monitor thread error: {e}")

    def stop(self):
        self.running = False
        time.sleep(0.1)
        try:
            self.end_ram = self.process.memory_info().rss
        except:
            self.end_ram = self.peak_ram

def load_f_from_parquet(file_path: Path): 
    try:
        if not file_path.exists(): return []
        df = pd.read_parquet(file_path)
        return [{"field": str(col).lower().replace(" ", "_"), "title": col, "data": df[col].dropna().unique().tolist()} for col in df.columns]
    except Exception as e:
        logger.error(f"Error loading Parquet from {file_path}: {e}")
        return []

def format_value_de_style(value):
    if pd.isna(value): return ""
    if isinstance(value, float):
        if value == float('inf'): return "∞"
        if value == float('-inf'): return "-∞"
        return "{:.2f}".format(value).replace('.', ',')
    if isinstance(value, int):
        return str(value)
    return str(value)

def convert_results_to_tsv(columns, rows):
    if not columns: return ""
    tsv_lines = ["\t".join(str(col) for col in columns)]
    for row in rows:
        tsv_lines.append("\t".join(format_value_de_style(cell_value) for cell_value in row))
    return "\n".join(tsv_lines)

def get_series(df, col):
    if col not in df.columns: return pd.Series([], dtype='object')
    series = df[col]
    return series.astype(str)