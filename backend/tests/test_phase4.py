"""Phase 4 regressions for date boundaries, snapshots and administrative history."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from werkzeug.security import generate_password_hash

from app import create_app
from database.db import get_db_connection, transaction
from database.initialize import SCHEMA, initialize
from database.migrations import DIRECTORY, MIGRATIONS, VERSION, migrate
from database.store_operations import migration_preflight, verify_store
from functions import report_functions
from functions.auth_functions import create_user
from functions.inventory_functions import stock_movement
from functions.records import day


OWNER = "phase4-owner@example.test"
STAFF = "phase4-staff@example.test"
PASSWORD = "phase4-disposable-password"


def add_medicine(conn, sku, *, price=112):
    return conn.execute("""
        INSERT INTO medicines (sku, name, unit, package_unit, base_unit, package_quantity, selling_price, gst_rate)
        VALUES (?, ?, 'strip', 'strip', 'tablet', 10, ?, 0)
    """, (sku, f"Fixture {sku}", price)).lastrowid


def add_batch(conn, medicine_id, number, expiry, packs=2):
    return conn.execute("""
        INSERT INTO medicine_batches (medicine_id, batch_number, expiry_date, quantity_on_hand, stock_in_base_units)
        VALUES (?, ?, ?, ?, ?)
    """, (medicine_id, number, expiry, packs, packs * 10)).lastrowid


class Phase4ApiTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.database = Path(temporary.name) / "store.sqlite3"
        initialize(self.database, None)
        self.app = create_app({"TESTING": True, "DATABASE": str(self.database), "SECRET_KEY": "fixture-key",
                               "BUSINESS_TIMEZONE": "Asia/Kolkata"})
        password = generate_password_hash(PASSWORD)
        with self.app.app_context():
            self.owner = create_user("Fixture administrator", OWNER, password, None)
            self.staff = create_user("Fixture staff", STAFF, password, "555-0198", role="staff",
                                     permissions=["reports.view", "inventory.view"], creator=self.owner["id"])
        self.owner_headers = self.login(OWNER)
        self.staff_headers = self.login(STAFF)

    def login(self, email):
        with self.app.test_client() as client:
            result = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
        self.assertEqual(result.status_code, 200, result.get_json())
        return {"Authorization": f"Bearer {result.get_json()['data']['accessToken']}"}

    def request(self, path, *, headers=None, status=200, method="GET", payload=None):
        with self.app.test_client() as client:
            result = client.open("/api" + path, headers=self.owner_headers if headers is None else headers,
                                 method=method, json=payload)
        self.assertEqual(result.status_code, status, result.get_json())
        return result, result.get_json().get("data")

    def test_export_snapshot_is_consistent_when_a_writer_commits_between_count_and_rows(self):
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("PRAGMA journal_mode = WAL")
            add_medicine(conn, "ABC")
            add_medicine(conn, "DEF")

        def write():
            with closing(sqlite3.connect(self.database, timeout=1)) as conn, conn:
                conn.execute("UPDATE medicines SET is_active = 0 WHERE sku = 'ABC'")
                add_medicine(conn, "GHI")
                add_medicine(conn, "JKL")

        _, first_page = self.request("/reports/inventory?detail=true&pageSize=1")
        self.assertEqual(first_page["items"][0]["sku"], "ABC")
        real_page = report_functions.page
        with ThreadPoolExecutor(max_workers=1) as executor:
            def interpose(conn, query, args, number, size):
                self.assertTrue(conn.in_transaction)
                self.assertEqual(conn.execute(f"SELECT COUNT(*) FROM ({query})", args).fetchone()[0], 2)
                executor.submit(write).result(timeout=2)
                return real_page(conn, query, args, number, size)

            with patch.object(report_functions, "page", side_effect=interpose):
                response, snapshot = self.request("/reports/inventory/snapshot?detail=true&page=2&pageSize=1",
                                                  headers=self.staff_headers)
        self.assertEqual([item["sku"] for item in snapshot["items"]], ["ABC", "DEF"])
        self.assertEqual(snapshot["total"], 2)
        self.assertRegex(snapshot["snapshotAt"], r"T.*Z$")
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        _, current = self.request("/reports/inventory/snapshot?detail=true")
        self.assertEqual([item["sku"] for item in current["items"]], ["DEF", "GHI", "JKL"])
        _, next_page = self.request("/reports/inventory?detail=true&page=2&pageSize=1")
        self.assertEqual(next_page["items"][0]["sku"], "GHI")
        _, archived = self.request("/medicines?status=archived")
        self.assertEqual([item["sku"] for item in archived["items"]], ["ABC"])
        self.assertEqual(archived["total"], 1)
        self.request("/reports/sales/snapshot", headers=self.staff_headers, status=403)
        self.request("/reports/inventory/snapshot", headers={}, status=401)
        with patch("routes.reports.MAX_EXPORT_ROWS", 2):
            self.assertEqual(self.request("/reports/inventory/snapshot", status=422)[0].get_json()["error"]["code"],
                             "EXPORT_LIMIT")
        with patch("routes.reports.MAX_EXPORT_BYTES", 100):
            self.request("/reports/inventory/snapshot", status=422)

    def test_business_day_and_expiry_at_midnight_and_thirty_days(self):
        before = datetime(2026, 9, 30, 18, 29, 59, tzinfo=timezone.utc)
        after = before + timedelta(seconds=1)
        with self.app.app_context(), transaction() as conn:
            medicine = add_medicine(conn, "CALENDAR")
            batch = add_batch(conn, medicine, "boundary", "2026-09-30")
            add_batch(conn, medicine, "day30", "2026-10-31")
            add_batch(conn, medicine, "day31", "2026-11-01")
            stock_movement(conn, batch, "opening", 20, self.owner["id"], "medicine", medicine,
                           created_at="2026-09-30 18:30:00")
            conn.execute("INSERT INTO suppliers (supplier_code, name) VALUES ('CAL', 'Fixture')")
            conn.execute("""
                INSERT INTO purchase_orders (order_number, supplier_id, order_date, expected_delivery_date,
                                             status, total_amount)
                VALUES ('CAL-PO', 1, '2026-09-29', '2026-09-30', 'in_transit', 10)
            """)
            conn.execute("""
                INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity_ordered, unit_cost, line_total)
                VALUES (1, ?, 2, 5, 10)
            """, (medicine,))
        with patch("database.business_time.now", return_value=before):
            self.assertEqual(self.request("/business-date")[1]["businessDate"], "2026-09-30")
            _, expiry = self.request("/expiry")
            self.assertEqual({row["batchNumber"]: row["daysRemaining"] for row in expiry["items"]},
                             {"boundary": 0, "day30": 31, "day31": 32})
            self.assertEqual(self.request("/orders?status=delayed")[1]["total"], 0)
        with patch("database.business_time.now", return_value=after):
            self.assertEqual(self.request("/business-date")[1]["businessDate"], "2026-10-01")
            _, expiry = self.request("/expiry?days=30")
            self.assertEqual({row["batchNumber"]: row["daysRemaining"] for row in expiry["items"]},
                             {"boundary": -1, "day30": 30})
            _, late = self.request("/orders?status=delayed")
            self.assertEqual(late["items"][0]["workflowStatus"], "in_transit")
            with self.app.app_context(), transaction() as conn:
                stock_movement(conn, batch, "adjustment", 1, self.owner["id"], None, None)
            _, movements = self.request("/stock/movements?from=2026-10-01&to=2026-10-01")
            self.assertEqual([row["createdAt"] for row in movements["items"]], ["2026-09-30T18:30:00.000Z"])
            _, dashboard = self.request("/dashboard/summary?days=7&metric=movements")
            self.assertEqual(dashboard["chart"][-2:], [{"day": "2026-09-30", "amount": 1.0},
                                                       {"day": "2026-10-01", "amount": 1.0}])
            self.request("/settings", method="PUT", payload={"storeName": "Fixture"})
        with self.app.app_context():
            conn = get_db_connection()
            self.assertEqual(conn.execute("SELECT updated_at FROM store_settings").fetchone()[0],
                             "2026-09-30T18:30:00.000Z")
            self.assertEqual(conn.execute("SELECT event_day('2026-09-30T18:30:00.000Z'), "
                                          "event_day('2026-09-30 18:30:00')").fetchone()[:],
                             ("2026-10-01", "2026-09-30"))
        with self.app.app_context(), patch("database.business_time.now", side_effect=[before, after]):
            self.assertEqual(day(), "2026-09-30")
            self.assertEqual(get_db_connection().execute("SELECT business_day()").fetchone()[0], "2026-09-30")

    def test_owner_audit_redacts_secrets_and_rejects_mutation(self):
        staff_path = f"/users/{self.staff['id']}"
        self.request(staff_path, method="PATCH", payload={"permissions": ["inventory.view"], "phone": "secret-phone"})
        self.request(staff_path + "/password", method="POST", payload={"password": "secret-reset-password"})
        self.request("/settings", method="PUT", payload={"email": "secret-store@example.test"})
        response, audit = self.request("/settings/admin-audit")
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        serialized = json.dumps(audit)
        for private in (OWNER, STAFF, PASSWORD, "secret-phone", "secret-reset-password",
                        "secret-store@example.test", self.owner_headers["Authorization"]):
            self.assertNotIn(private, serialized)
        grant = next(event for event in audit["items"] if event["action"] == "account.updated")
        self.assertEqual((grant["actorId"], grant["targetId"]), (self.owner["id"], self.staff["id"]))
        self.assertEqual(grant["before"]["permissions"], ["inventory.view", "reports.view"])
        self.assertEqual(grant["after"]["permissions"], ["inventory.view"])
        self.assertEqual(grant["after"]["changedProfileFields"], ["phone"])
        self.assertRegex(grant["occurredAt"], r"T.*Z$")
        self.request("/settings/admin-audit", headers={}, status=401)
        with self.app.test_client() as client:
            response = client.post("/api/auth/login", json={"email": STAFF, "password": "secret-reset-password"})
        headers = {"Authorization": f"Bearer {response.get_json()['data']['accessToken']}"}
        self.request("/settings/admin-audit", headers=headers, status=403)
        with closing(sqlite3.connect(self.database)) as conn:
            for statement in ("UPDATE admin_audit SET action='replaced'", "DELETE FROM admin_audit",
                              "INSERT OR REPLACE INTO admin_audit SELECT * FROM admin_audit LIMIT 1"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "append-only"):
                    conn.execute(statement)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM admin_audit").fetchone()[0], audit["total"])


class Phase4MigrationTests(unittest.TestCase):
    def test_preflight_blocks_atomic_upgrade_then_keeps_legacy_amounts_and_ids(self):
        with TemporaryDirectory() as temporary:
            database = Path(temporary) / "legacy.sqlite3"
            with closing(sqlite3.connect(database)) as conn, conn:
                conn.executescript(SCHEMA.read_text())
                for script in MIGRATIONS[:7]:
                    conn.executescript((DIRECTORY / script).read_text())
                conn.execute("PRAGMA user_version = 7")
                first = add_medicine(conn, "CANON")
                duplicate = add_medicine(conn, " canon ")
                batch = add_batch(conn, first, "Lot-1", "2027-01-02")
                conn.execute("UPDATE medicine_batches SET quantity_on_hand = 3 WHERE id = ?", (batch,))
                conn.execute("INSERT INTO users (id, full_name, email, password_hash, role) "
                             "VALUES (41, 'Historical', 'historical@example.test', 'test', 'staff')")
                conn.execute("""
                    INSERT INTO sales (id, invoice_number, sale_date, created_by_user_id, created_at,
                                       payment_method, payment_status, subtotal, tax_amount, total_amount, amount_paid)
                    VALUES (42, 'HIST-42', '2025-01-01', 41, '2025-01-01 23:59:42',
                            'Cash', 'paid', 100, 12, 112, 112)
                """)
            findings = migration_preflight(database)["integrity"]["blocking"]
            self.assertEqual(findings["canonicalSku"]["sampleIds"], [first, duplicate])
            self.assertEqual(findings["batchStock"]["sampleIds"], [batch])
            with self.assertRaisesRegex(sqlite3.IntegrityError, "canonicalSku=2.*batchStock=1"):
                migrate(database)
            self.assertEqual(verify_store(database)["schemaVersion"], 7)
            with closing(sqlite3.connect(database)) as conn, conn:
                self.assertIsNone(conn.execute("SELECT 1 FROM sqlite_schema WHERE name = 'sales_business_date'").fetchone())
                conn.execute("UPDATE medicines SET sku='resolved-catalogue-id' WHERE id = ?", (duplicate,))
                conn.execute("UPDATE medicine_batches SET quantity_on_hand = 2 WHERE id = ?", (batch,))
            migrate(database)
            migrate(database)
            self.assertEqual(verify_store(database)["schemaVersion"], VERSION)
            with closing(sqlite3.connect(database)) as conn, conn:
                conn.execute("PRAGMA foreign_keys = ON")
                self.assertEqual(conn.execute("SELECT id, total_amount, amount_paid, created_at FROM sales").fetchone(),
                                 (42, 112, 112, "2025-01-01 23:59:42"))
                self.assertEqual(conn.execute("SELECT id, permissions_json FROM users").fetchone(), (41, None))
                with self.assertRaises(sqlite3.IntegrityError):
                    add_medicine(conn, " canon ")
                with self.assertRaises(sqlite3.IntegrityError):
                    add_batch(conn, first, "lot-1", "2027-02-01")
                for units in (-1, 19, 20.25):
                    with self.assertRaises(sqlite3.IntegrityError):
                        conn.execute("UPDATE medicine_batches SET stock_in_base_units = ? WHERE id = ?", (units, batch))
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute("UPDATE medicines SET package_quantity = 12 WHERE id = ?", (first,))
                conn.execute("INSERT INTO suppliers (supplier_code, name) VALUES ('SUP-TEST', 'Fixture')")
                conn.execute("""
                    INSERT INTO purchase_orders (order_number, supplier_id, order_date, status, total_amount)
                    VALUES ('PO-TEST', 1, '2026-01-01', 'partially_received', 10)
                """)
                conn.execute("""
                    INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity_ordered,
                                                     quantity_received, unit_cost, line_total)
                    VALUES (1, ?, 2, 1, 5, 10)
                """, (first,))
                conn.execute("INSERT INTO purchase_receipts (order_id, performed_by_user_id) VALUES (1, 41)")
                write = """INSERT INTO purchase_receipt_items
                           (receipt_id, order_item_id, batch_id, quantity_received, purchase_price)
                           VALUES (1, 1, ?, ?, 5)"""
                wrong_batch = add_batch(conn, duplicate, "DIFF", "2027-01-02")
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute(write, (wrong_batch, 1))
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute(write, (batch, 2))
                conn.execute(write, (batch, 1))
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute("UPDATE purchase_order_items SET quantity_received = 0")
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute("UPDATE purchase_order_items SET quantity_received = 3")
