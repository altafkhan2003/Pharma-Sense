"""Reproduce the audit's small and grown SQLite shapes with synthetic rows."""
import argparse
from contextlib import closing
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
from statistics import median, quantiles
import sys
from threading import Thread
from time import perf_counter
from urllib.request import Request, urlopen
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
args = argparse.ArgumentParser(description=__doc__)
args.add_argument("--source", type=Path, default=ROOT)
args.add_argument("--directory", type=Path, required=True)
args.add_argument("--samples", type=int, default=15)
args.add_argument("--http-samples", type=int, default=25)
args.add_argument("--seed-only", action="store_true")
opts = args.parse_args()
backend = opts.source.resolve() / "backend"
sys.path.insert(0, str(backend))

from app import create_app
from database.initialize import BUNDLED_CATALOGUE, initialize
from werkzeug.serving import WSGIRequestHandler, make_server
from werkzeug.security import generate_password_hash

EMAIL = "benchmark@example.test"
PASSWORD = "fictional-phase-four-owner"
MEDICINES = 1607
BATCHES = 1311
DAYS = 180
TODAY = date.today()
FROM = (TODAY - timedelta(days=30)).isoformat()
PATHS = {
    "medicines": "/medicines",
    "medicines_text": "/medicines?q=fixture",
    "sale_catalogue": "/sales/catalogue?q=fixture",
    "search": "/search?q=fixture",
    "dashboard_90": "/dashboard/summary?days=90",
    "inventory_detail": "/reports/inventory?detail=true",
    "expiry": "/expiry",
    "invoices": "/sales",
    "sales_detail": "/reports/sales?detail=true",
    "orders": "/orders",
    "purchase_detail": "/reports/orders?detail=true",
    "medicines_status": "/medicines?q=fixture&status=in_stock&page=2",
    "medicines_wildcards": "/medicines?q=%25&status=out_of_stock",
    "sale_catalogue_literal": "/sales/catalogue?q=%25&includeUnavailable=true",
    "invoices_filtered": f"/sales?from={FROM}&q=fixture&paymentMethod=Cash&page=2",
    "orders_filtered": "/orders?status=delayed&q=BENCH-P&page=2",
    "credit_filtered": f"/reports/credit?from={FROM}&q=fixture",

}
PLANS = {
    "sale_day_range": "SELECT SUM(total_amount) FROM sales WHERE date(sale_date) BETWEEN '2025-01-01' AND '2099-01-01'",
    "order_lines": "SELECT * FROM purchase_order_items WHERE purchase_order_id = 1 ORDER BY id",
    "medicine_batch": "SELECT id FROM medicine_batches WHERE medicine_id = 1 AND stock_in_base_units > 0 ORDER BY expiry_date,id LIMIT 1",
    "sale_lines": "SELECT * FROM sale_items WHERE sale_id = 1 ORDER BY id",
}


def create_fixture(path, grown):
    initialize(path, BUNDLED_CATALOGUE.resolve())
    with closing(sqlite3.connect(path)) as conn, conn:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("""
            INSERT INTO users (id,full_name,email,password_hash,role) VALUES (1,'Fictional benchmark owner',?,?,'owner')
        """, (EMAIL, generate_password_hash(PASSWORD)))
        for user_id in (2, 3):
            conn.execute("""
                INSERT INTO users (id,full_name,email,password_hash,role)
                VALUES (?, ?, ?, ?, 'staff')
            """, (user_id, f"Fictional staff {user_id}", f"fixture-{user_id}@example.test", generate_password_hash(PASSWORD)))
        conn.execute("INSERT INTO suppliers (supplier_code,name) VALUES ('BENCH-S','Fixture Supplier')")
        count = conn.execute("SELECT COUNT(*) FROM medicines").fetchone()[0]
        conn.executemany("""
            INSERT INTO medicines (sku,name,brand,unit,package_unit,base_unit,package_quantity,selling_price,gst_rate)
            VALUES (?,?,'Benchmark','strip','strip','tablet',10,112,12)
        """, ((f"BENCH-{i:06}", f"{'Fixture' if i % 5 == 0 else 'Benchmark'} Medicine {i:06}")
              for i in range(MEDICINES - count + 10000 * grown)))
        medicine = conn.execute("SELECT id,coalesce(package_quantity,1) FROM medicines ORDER BY id").fetchall()
        selected = medicine[:BATCHES - 20] + medicine[MEDICINES - 20:MEDICINES] + (medicine[MEDICINES:] if grown else [])
        batches = [(mid, f"BENCH-B{i:06}", (TODAY+timedelta(days=(i % 120)-12)).isoformat(), 20, 20 * pack)
                   for i, (mid, pack) in enumerate(selected)]
        conn.executemany("""
            INSERT INTO medicine_batches (medicine_id,batch_number,expiry_date,quantity_on_hand,stock_in_base_units)
            VALUES (?,?,?,?,?)
        """, batches)
        conn.execute("""
            INSERT INTO stock_movements (medicine_batch_id,movement_type,quantity_change,performed_by_user_id)
            SELECT id,'opening',stock_in_base_units,1 FROM medicine_batches
        """)
        sales, orders = 40 + 25000 * grown, 12 + 5000 * grown
        calendar = [(TODAY - timedelta(days=i)).isoformat() for i in range(DAYS)]
        conn.executemany("""
            INSERT INTO sales (invoice_number,sale_date,customer_name,payment_method,payment_status,
                               subtotal,tax_amount,total_amount,amount_paid,created_by_user_id)
            VALUES (?,?,?,?,?,100,12,112,?,1)
        """, ((f"BENCH-S{i:06}", calendar[i % DAYS], f"Fixture Customer {i % 33}",
               "Credit" if i % 9 == 0 else "Cash", "pending" if i % 9 == 0 else "paid", 0 if i % 9 == 0 else 112)
              for i in range(1, sales + 1)))
        conn.executemany("""
            INSERT INTO sale_items (sale_id,medicine_id,medicine_batch_id,medicine_name_snapshot,batch_number_snapshot,
                                    quantity,unit_price,tax_rate,tax_amount,line_total)
            VALUES (?,?,?,? ,?, 1,112,12,12,112)
        """, ((i, batches[i % len(batches)][0], i % len(batches) + 1,
               f"Fixture line {i}", batches[i % len(batches)][1]) for i in range(1, sales + 1)))
        conn.executemany("""
            INSERT INTO purchase_orders (order_number,supplier_id,order_date,expected_delivery_date,
                                         status,subtotal,total_amount,created_by_user_id)
            VALUES (?,1,?,?,?,360,360,1)
        """, ((f"BENCH-P{i:06}", calendar[i % DAYS], calendar[(i + 2) % DAYS],
               ("received", "processing", "in_transit", "cancelled")[i % 4]) for i in range(1, orders + 1)))
        conn.executemany("""
            INSERT INTO purchase_order_items (purchase_order_id,medicine_id,quantity_ordered,quantity_received,unit_cost,line_total)
            VALUES (?,?,6,?,60,360)
        """, ((i, medicine[i % len(medicine)][0], 6 if i % 4 == 0 else 0) for i in range(1, orders + 1)))


def timing(values):
    return {"median_ms": round(median(values), 2),
            "p95_ms": round(quantiles(values, n=100, method="inclusive")[94], 2)}


class QuietHandler(WSGIRequestHandler):
    def log_request(self, *_args):
        pass


def measure_http(app, headers):
    server = make_server("127.0.0.1", 0, app, threaded=True, request_handler=QuietHandler)
    worker = Thread(target=server.serve_forever)
    worker.start()
    try:
        result = {}
        for name, route in {"health": "/health", **PATHS}.items():
            url = f"http://127.0.0.1:{server.server_port}/api{route}"
            values = []
            for _ in range(opts.http_samples):
                start = perf_counter()
                with urlopen(Request(url, headers=headers), timeout=10) as response:
                    response.read()
                values.append((perf_counter() - start) * 1000)
            result[name] = timing(values)
        return result
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def stable_response(value):
    if isinstance(value, list):
        return [stable_response(item) for item in value]
    if isinstance(value, dict):
        # Fixture creation timestamps vary by the time it was provisioned.
        return {key: stable_response(item) for key, item in value.items() if not key.endswith("At")}
    return value


def measure(path, grown):
    env = {
        "TESTING": True, "DATABASE": str(path), "SECRET_KEY": "benchmark-fixture-not-a-deployed-secret",
        "AUTO_INITIALIZE_DATABASE": False,
    }
    app = create_app(env)
    client = app.test_client()
    response = client.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    token = response.get_json()["data"]["accessToken"]
    headers = {"Authorization": f"Bearer {token}"}
    timings = {}
    for name, route in PATHS.items():
        result = []
        answers = []
        for _ in range(opts.samples + 1):
            start = perf_counter()
            response = client.get("/api" + route, headers=headers)
            result.append(round((perf_counter() - start) * 1000, 2))
            assert response.status_code == 200, response.get_json()
            answer = response.get_json()["data"]
            answers.append(answer.get("total", answer.get("salesTotal")))
        assert len(set(answers)) == 1
        fingerprint = sha256(json.dumps(stable_response(answer), sort_keys=True).encode()).hexdigest()
        timings[name] = {"cold_ms": result[0], **timing(result[1:]),
                         "count_or_total": answers[0], "result_sha256": fingerprint}
    http = measure_http(app, headers) if not grown and opts.http_samples else {}
    with closing(sqlite3.connect(path)) as conn:
        batch_id = conn.execute("""
            SELECT b.id FROM medicine_batches b JOIN medicines m ON m.id = b.medicine_id
            WHERE b.expiry_date >= ? AND m.is_active = 1 AND m.package_unit IS NOT NULL
            ORDER BY b.id LIMIT 1
        """, (TODAY.isoformat(),)).fetchone()[0]
    writes = []
    for index in range(opts.samples):
        started = perf_counter()
        write = client.post("/api/stock/adjustments", headers={**headers, "Idempotency-Key": uuid4().hex},
                            json={"batchId": batch_id, "quantityChangePacks": -1 if index % 2 == 0 else 1,
                                  "reason": "Fictional benchmark write"})
        assert write.status_code == 201, write.get_json()
        writes.append((perf_counter() - started) * 1000)
    with closing(sqlite3.connect(path)) as conn:
        shapes = {table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                  for table in ("medicines", "medicine_batches", "sales", "sale_items", "purchase_orders", "purchase_order_items")}
        plans = {key: [row[3] for row in conn.execute("EXPLAIN QUERY PLAN "+sql)] for key, sql in PLANS.items()}
        version = conn.execute("PRAGMA user_version").fetchone()[0]
    return {"schema": version, "shape": shapes, "paths": timings, "http": http,
            "adjustment": timing(writes), "plans": plans, "bytes": path.stat().st_size}


opts.directory.mkdir(parents=True, exist_ok=True)
results = {}
for name, grown in (("small", False), ("grown", True)):
    database = (opts.directory / f"{name}.sqlite3").resolve()
    create_fixture(database, grown)
    if not opts.seed_only:
        results[name] = measure(database, grown)
print(json.dumps(results, indent=2))
