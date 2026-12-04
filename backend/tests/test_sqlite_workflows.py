"""Exercise Flask against a fresh SQLite database, without production data."""
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from werkzeug.security import generate_password_hash

from app import create_app
from functions.auth_functions import create_user
from manage import initialize


class CatalogueImportTests(unittest.TestCase):
    def test_import_skips_incomplete_packs_and_stale_stock(self):
        with TemporaryDirectory() as temp:
            source = Path(temp) / "source.sqlite3"
            target = Path(temp) / "target.sqlite3"
            copied = Path(temp) / "copied.sqlite3"
            initialize(source, None)
            with closing(sqlite3.connect(source)) as conn, conn:
                conn.executemany("""
                    INSERT INTO medicines (
                        sku, name, package_quantity, package_unit, base_unit, unit, selling_price, gst_rate
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, [
                    ("A", "Complete bottle", 60, "bottle", "ml", "ml", 20, 5),
                    ("B", "Incomplete pack", 10, None, "tablet", "tablet", 18, 5),
                ])
                conn.execute("""
                    INSERT INTO medicine_batches (medicine_id, batch_number, expiry_date,
                        quantity_on_hand, stock_in_base_units)
                    VALUES (1, 'OLD', '2000-01-01', 2, 120)
                """)
            initialize(target, source)
            initialize(copied, target)
            for database in (target, copied):
                with closing(sqlite3.connect(database)) as conn:
                    self.assertEqual(conn.execute("""
                        SELECT sku, package_quantity, package_unit, base_unit, unit, description, gst_rate
                        FROM medicines
                    """).fetchall(), [("A", 1, "bottle", "bottle", "bottle", "60 ml per bottle", None)])
                    self.assertEqual(conn.execute("SELECT count(*) FROM medicine_batches").fetchone(), (0,))


class SqliteWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        database = Path(self.temp.name) / "test.sqlite3"
        initialize(database, None)
        self.app = create_app({"TESTING": True, "SECRET_KEY": "test-key", "DATABASE": str(database)})
        self.client = self.app.test_client()
        with self.app.app_context():
            create_user("Fixture Owner", "owner@example.test", generate_password_hash("fixture-only-password"), None)

    def call(self, method, path, payload=None, status=200):
        headers = {**getattr(self, "headers", {}), "Idempotency-Key": uuid4().hex}
        response = self.client.open("/api" + path, method=method, json=payload, headers=headers)
        self.assertEqual(response.status_code, status, response.get_json())
        body = response.get_json()
        return body["data"] if status < 400 else body["error"]

    def authenticate(self):
        result = self.call("POST", "/auth/login", {"email": "owner@example.test", "password": "fixture-only-password"})
        self.headers = {"Authorization": "Bearer " + result["accessToken"]}

    def test_controlled_accounts_and_protected_access(self):
        self.assertEqual(self.call("GET", "/auth/me", status=401)["code"], "AUTH_REQUIRED")
        self.assertEqual(self.call("POST", "/auth/register", {}, 403)["code"], "ACCOUNT_PROVISIONING_REQUIRED")
        self.assertEqual(self.call("POST", "/auth/login", {"email": "owner@example.test", "password": "bad"}, 401)["code"], "INVALID_CREDENTIALS")
        self.authenticate()
        user = self.call("GET", "/auth/me")
        self.assertEqual(user["role"], "owner")
        self.assertNotIn("password_hash", user)

    def test_staff_can_view_but_cannot_edit_store_profile(self):
        with self.app.app_context():
            create_user("Fixture Staff", "staff@example.test", generate_password_hash("fixture-only-password"), None, "staff")
        result = self.call("POST", "/auth/login", {"email":"staff@example.test", "password":"fixture-only-password"})
        self.headers = {"Authorization": "Bearer " + result["accessToken"]}
        self.assertEqual(self.call("GET", "/settings")["storeName"], "PharmaSense")
        self.assertEqual(self.call("PUT", "/settings", {"storeName":"Restricted"}, 403)["code"], "FORBIDDEN")

    def test_inventory_orders_fefo_sale_and_transaction_rollback(self):
        self.authenticate()
        first = (date.today() + timedelta(days=14)).isoformat()
        second = (date.today() + timedelta(days=28)).isoformat()
        medicine = self.call("POST", "/medicines", {
            "name": "Fixture Tablets", "sku": "FIX-01", "unit": "strip", "packageUnit": "strip",
            "baseUnit": "tablet", "packageQuantity": 10, "sellingPrice": 112, "gstRate": 12, "minimumStock": 2,
            "initialBatch": {"batchNumber": "FIRST", "expiryDate": first, "quantityOnHand": 2, "stockInBaseUnits": 20},
        }, 201)
        med_id = medicine["id"]
        supplier = self.call("POST", "/suppliers", {"name": "Fixture Supplier"}, 201)
        self.assertEqual(self.call("GET", f"/suppliers/{supplier['id']}")["name"], supplier["name"])
        order = self.call("POST", "/orders", {"supplierId": supplier["id"], "expectedDeliveryDate": first,
            "items": [{"medicineId": med_id, "quantity": 4, "unitCost": 78.50}]}, 201)
        order_id = order["id"]
        self.assertEqual(self.call("GET", f"/medicines/{med_id}")["quantityOnHand"], 2)
        self.assertEqual(order["totalAmount"], 314)
        receipt = {"items": [{"purchaseOrderItemId": order["lines"][0]["id"], "quantityReceived": 4,
            "batchNumber": "SECOND", "expiryDate": second}]}
        self.assertEqual(self.call("POST", f"/orders/{order_id}/receive", receipt)["status"], "received")
        self.call("POST", f"/orders/{order_id}/receive", receipt, 409)
        self.assertEqual(self.call("GET", f"/medicines/{med_id}")["stockInBaseUnits"], 60)
        self.call("POST", f"/medicines/{med_id}/batches", {"batchNumber":"THIRD", "expiryDate":second,
            "quantityOnHand":1,"stockInBaseUnits":10},201)
        for batch in self.call("GET", f"/medicines/{med_id}/batches")["items"]:
            self.call("POST", f"/medicines/{med_id}/batches/{batch['id']}/price-approval", {
                "printedMrp": 112, "packQuantity": 10, "packUnit": "strip", "baseUnit": "tablet",
                "sourceReference": "Fixture pack label",
            }, 201)
        items = [{"medicineId": med_id, "quantity": 3}]
        quote = self.call("POST", "/sales/preview", {"items": items})
        sale = self.call("POST", "/sales", {"paymentMethod": "Credit", "customerName": "Credit customer",
            "customerPhone": "5550102", "items": items, "quoteId": quote["quoteId"]}, 201)
        self.assertEqual(sale["totalAmount"], 336)
        self.assertEqual(sale["taxAmount"], 36)
        self.assertEqual(sale["paymentStatus"], "pending")
        self.assertEqual([(line["batchNumber"], line["quantity"]) for line in sale["lines"]], [("FIRST", 2), ("SECOND", 1)])
        self.assertEqual(self.call("GET", f"/sales/{sale['id']}")["invoiceNumber"], sale["invoiceNumber"])
        error = self.call("POST", "/sales/preview", {"items": [{"medicineId": med_id, "quantity": 5}]}, 409)
        self.assertEqual(error["code"], "INSUFFICIENT_STOCK")
        self.assertEqual(self.call("GET", "/sales")["total"], 1)
        self.assertEqual(self.call("GET", f"/medicines/{med_id}")["stockInBaseUnits"], 40)
        self.assertEqual(self.call("GET", f"/stock/movements?medicineId={med_id}")["total"], 5)
        self.assertEqual(self.call("GET", "/expiry")["total"], 2)
        self.assertEqual(self.call("GET", "/reports/inventory")["total"], 1)
        self.assertEqual(self.call("GET", "/reports/orders")["total"], 1)
        self.assertEqual(self.call("GET", "/reports/sales")["summary"]["amountDue"], 336)
        self.assertEqual(self.call("GET", "/dashboard/summary")["salesTotal"], 336)
        self.assertEqual(self.call("GET", "/search?q=FIX-01")["items"][0]["id"], med_id)
        self.assertEqual(self.call("PUT", "/settings", {"storeName": "Fixture Pharmacy"})["storeName"], "Fixture Pharmacy")
