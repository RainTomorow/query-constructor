# Query Constructor

A high-performance, lightweight analytics web application built with **Flask**, **DuckDB**, and **Socket.IO**. This tool allows users to interactively query, filter, and analyze large datasets (Parquet files) directly from a browser interface without needing a heavy database server or SQL knowledge. Fast engine + quick query construction make it a convenient tool for your datasets. Originally I've made if for specific needs, and remade into this version that just tries to be unified for most usecases you can imagine - shouldn't be hard to add there any feature you like (like table update, data upload, custom measures etc)  
And don't forget to generate test dataset using scripts in `data` folder if you need  
[Try it on Google Colab](https://colab.research.google.com/gist/RainTomorow/bd3d02f5efd4796bae2d9d49bbc22115/query_constructor.ipynb)

## Features

* **In-Memory Speed**: OLAP performance powered by [DuckDB](https://duckdb.org/) for lightning-fast SQL queries on Parquet files.
* **Interactive Query Builder**: No SQL knowledge required. Drag-and-drop Dimensions and Measures to build complex queries instantly. Still you have the access to SQL query line so you can manually change input however you wish.
* **Resource monitoring**: WebSocket-based tracking of query execution time, row counts, and RAM usage + DuckDB query explain feature.
* **Smart Interaction**:
    * **Click-to-Filter**: Click any table cell to immediately filter results by that value, and double click to de/select the whole visible column
    * **History Tracking**: Some columns (like `customer_id`, `txid`, `id`) maintain a history of selections for complex drill-downs with no need to create a dropdown filter
* **Export Capabilities**:
    * **Excel Export**: Download results as `.xlsx` with auto-formatted columns and summary rows
    * **Clipboard Copy**: One-click copy to paste directly into spreadsheet tools
* **Visual Analytics**: 
    * Toggle conditional formatting (heatmaps) to identify trends in numerical data
    * Sort data by values
    * Compare date periods
    * Easy data filtering tools

## Tech Stack

* **Backend**: Python, Flask, Flask-SocketIO, DuckDB
* **Frontend**: HTML5, CSS3, jQuery, SortableJS
* **Data Format**: Apache Parquet