"""Regression coverage for store permissions, retryable writes and database upgrades."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from threading import Barrier
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import uuid4

from werkzeug.security import check_password_hash, generate_password_hash

from app import create_app
from database.db import transaction
from database.migrations import DIRECTORY, MIGRATIONS, VERSION, migrate
from functions.auth_functions import create_user
from functions.permissions import PERMISSIONS
from manage import SCHEMA, initialize, seed_demo_users


PASSWORD = "fixture-only-password"
OWNER = "owner@example.test"
STAFF = "staff@example.test"


class CompletionTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.database = Path(temp.name) / "store.sqlite3"
        initialize(self.database, None)
        self.app = create_app({"TESTING": True, "DATABASE": str(self.database), "SECRET_KEY": "test-secret"})
        with self.app.app_context():
            owner = create_user("Owner", OWNER, generate_password_hash(PASSWORD), None)
        self.owner_id = owner["id"]
        self.owner_token = self.login(OWNER)
        self.expiry = (date.today() + timedelta(days=15)).isoformat()

    def request(self, method, path, payload=None, status=200, *, token=None, key=None):
        headers = {}
        if token is not False:
            headers["Authorization"] = f"Bearer {token or self.owner_token}"
        if key:
            headers["Idempotency-Key"] = key
        with self.app.test_client() as client:
            response = client.open("/api" + path, method=method, json=payload, headers=headers)
        self.assertEqual(response.status_code, status, response.get_json())
        envelope = response.get_json()
        return envelope["data"] if status < 400 else envelope["error"]

    def login(self, email, password=PASSWORD, status=200):
        result = self.request("POST", "/auth/login", {"email": email, "password": password}, status, token=False)
        return result["accessToken"] if status == 200 else result

    def staff(self, permissions):
        with patch("email_service.send_otp") as send:
            challenge = self.request("POST", "/users", {
                "fullName": "Staff", "email": STAFF, "password": PASSWORD,
                "phone": "5550100", "permissions": permissions,
            }, 202)
        self.login(STAFF, status=401)
        body = {"challengeId": challenge["challengeId"], "otp": send.call_args.args[1]}
        user = self.request("POST", "/users/confirm", body, 201)
        self.request("POST", "/users/confirm", body, 400)
        return user

    def test_inline_staff_email_verification_requires_a_matching_unused_proof(self):
        send_url = "/users/email-verification"
        confirm_url = f"{send_url}/confirm"
        profile = {"fullName": "Inline Staff", "email": STAFF, "password": PASSWORD, "phone": "5550100", "permissions": []}
        with patch("email_service.send_otp") as send:
            challenge = self.request("POST", send_url, {"email": STAFF.upper()}, 202)
        challenge_id = challenge["challengeId"]
        otp = send.call_args.args[1]
        self.assertEqual(send.call_args.args[0], STAFF)
        self.assertEqual(self.request("POST", "/users", {**profile, "verifiedChallengeId": challenge_id}, 422)["code"],
                         "EMAIL_VERIFICATION_REQUIRED")
        incorrect = "000000" if otp != "000000" else "000001"
        self.request("POST", confirm_url, {"challengeId": challenge_id, "otp": incorrect}, 400)
        self.assertEqual(self.request("POST", confirm_url, {"challengeId": challenge_id, "otp": otp})["email"], STAFF)
        self.request("POST", confirm_url, {"challengeId": challenge_id, "otp": otp}, 400)
        self.login(STAFF, status=401)
        self.request("POST", "/users", {**profile, "email": "different@example.test",
                     "verifiedChallengeId": challenge_id}, 422)
        user = self.request("POST", "/users", {**profile, "verifiedChallengeId": challenge_id}, 201)
        self.assertTrue(user["emailVerified"])
        self.request("POST", "/users", {**profile, "verifiedChallengeId": challenge_id}, 422)
        self.assertTrue(self.request("GET", "/users?q=Inline")["items"][0]["emailVerified"])
        self.assertTrue(self.request("PATCH", f"/users/{user['id']}", {"email": STAFF.upper()})["emailVerified"])
        self.assertFalse(self.request("PATCH", f"/users/{user['id']}", {"email": "changed@example.test"})["emailVerified"])

    def medicine(self, sku="MED-1", quantity=0, gst=12, *, approve=True, **extras):
        medicine_id = self.request("POST", "/medicines", {
            "name": f"Fixture {sku}", "sku": sku, "unit": "strip", "packageUnit": "strip",
            "baseUnit": "tablet", "packageQuantity": 10, "sellingPrice": 112, "gstRate": gst,
            "minimumStock": 4, **extras,
            "initialBatch": {
                "batchNumber": "OPEN", "expiryDate": self.expiry, "quantityOnHand": quantity,
                "stockInBaseUnits": quantity * 10,
            },
        }, 201)["id"]
        if quantity and approve:
            self.approve_batch(medicine_id, self.batches(medicine_id)[0]["id"])
        return medicine_id

    def approve_batch(self, medicine_id, batch_id, **changes):
        return self.request("POST", f"/medicines/{medicine_id}/batches/{batch_id}/price-approval", {
            "printedMrp": 112, "packUnit": "strip", "packQuantity": 10, "baseUnit": "tablet",
            "sourceReference": "Verified fixture pack label", **changes,
        }, 201)

    def quoted_sale(self, body, *, token=None):
        quote = self.request("POST", "/sales/preview", {"items": body["items"]}, token=token)
        return {**body, "quoteId": quote["quoteId"]}

    def order(self, *medicine_ids):
        supplier = self.request("POST", "/suppliers", {"name": "Fixture supplier"}, 201)
        return self.request("POST", "/orders", {
            "supplierId": supplier["id"], "expectedDeliveryDate": self.expiry,
            "items": [{"medicineId": medicine_id, "quantity": 6, "unitCost": 75} for medicine_id in medicine_ids],
        }, 201, key=uuid4().hex)

    def receipt_line(self, order, index=0, quantity=2, **values):
        return {
            "purchaseOrderItemId": order["lines"][index]["id"], "quantityReceived": quantity,
            "batchNumber": "DELIVERY", "expiryDate": self.expiry, "mrp": 112, **values,
        }

    def batches(self, medicine_id):
        return self.request("GET", f"/medicines/{medicine_id}/batches")["items"]

    def sale(self, medicine_id, quantity=1):
        return {"customerName": "Receipt Test Customer", "items": [{"medicineId": medicine_id, "quantity": quantity}]}

    def test_permissions_and_permission_changes_on_existing_sessions(self):
        medicine_id = self.medicine(quantity=2)
        order = self.order(medicine_id)
        invoice = self.request("POST", "/sales", self.quoted_sale(self.sale(medicine_id)), 201, key=uuid4().hex)
        staff = self.staff(["inventory.view"])
        self.assertFalse({"passwordHash", "password_hash", "accessToken", "sessionVersion"} & staff.keys())
        self.assertEqual(self.request("GET", "/users?q=STAFF@")["items"], [staff])
        self.assertEqual(self.request("GET", "/users")["defaultPermissions"], [])
        token = self.login(STAFF)
        for endpoint in ("/users", "/sales", f"/sales/{invoice['id']}", "/orders", f"/orders/{order['id']}",
                         "/suppliers", "/reports/inventory", "/reports/expiry", "/sales/catalogue?q=Fixture"):
            with self.subTest(endpoint=endpoint):
                self.request("GET", endpoint, status=403, token=token)
        for method, endpoint in (
            ("POST", "/sales"), ("POST", "/orders"), ("POST", f"/orders/{order['id']}/receive"),
            ("POST", "/medicines"), ("POST", f"/medicines/{medicine_id}/batches"),
            ("POST", "/stock/adjustments"), ("POST", "/suppliers"), ("PUT", "/settings"),
            ("DELETE", f"/medicines/{medicine_id}"),
        ):
            with self.subTest(method=method, endpoint=endpoint):
                self.request(method, endpoint, {}, 403, token=token)
        self.assertEqual(self.request("GET", f"/medicines/{medicine_id}", token=token)["id"], medicine_id)
        self.assertNotIn("salesTotal", self.request("GET", "/dashboard/summary", token=token))
        self.assertEqual(self.request("GET", "/search?q=Fixture", token=token)["items"][0]["type"], "medicine")
        self.assertEqual(self.request("GET", "/search?q=Receipt+Test", token=token)["items"], [])
        movement = self.request("GET", "/stock/movements?movementType=sale", token=token)["items"][0]
        self.assertIsNone(movement["referenceId"])
        self.assertIsNone(movement["referenceNumber"])
        self.request("PATCH", f"/users/{staff['id']}", {"fullName": "Counter Staff", "phone": "12345",
                     "permissions": ["reports.view", "sales.view", "orders.receive", "inventory.change", "stock.adjust"]})
        self.request("POST", f"/orders/{order['id']}/receive", {}, 403, token=token)
        self.assertEqual(self.request("GET", "/auth/me", token=token)["fullName"], "Counter Staff")
        self.request("GET", f"/medicines/{medicine_id}", status=403, token=token)
        self.request("POST", "/stock/adjustments", {}, status=403, token=token)
        self.request("POST", "/medicines", {}, status=403, token=token)
        self.request("GET", "/reports/inventory", status=403, token=token)
        self.assertEqual(self.request("GET", "/reports/sales", token=token)["total"], 1)
        self.assertEqual(self.request("GET", "/dashboard/summary", token=token), {
            "salesTotal": 112.0, "weeklySales": self.request("GET", "/dashboard/summary")["weeklySales"],
        })
        self.assertEqual(self.request("GET", "/search?q=Receipt+Test", token=token)["items"][0]["type"], "invoice")

    def test_password_reset_disable_reactivation_and_last_owner(self):
        staff = self.staff(["sales.create"])
        self.request("POST", "/users", {
            "fullName": "Duplicate", "email": STAFF.upper(), "password": PASSWORD, "phone": "5550100", "permissions": [],
        }, 409)
        self.request("POST", f"/users/{staff['id']}/password", {"password": "12345"}, 422)
        old_token = self.login(STAFF)
        self.request("POST", f"/users/{staff['id']}/password", {"password": "123456"})
        self.request("GET", "/auth/me", status=401, token=old_token)
        self.login(STAFF, status=401)
        token = self.login(STAFF, "123456")
        sale = self.request("POST", "/sales", self.quoted_sale(self.sale(self.medicine(quantity=2)), token=token), 201, token=token, key=uuid4().hex)
        self.request("DELETE", f"/users/{self.owner_id}", status=409)
        self.request("PATCH", f"/users/{self.owner_id}", {"status": "inactive"}, 409)
        self.assertEqual(self.request("DELETE", f"/users/{staff['id']}")["status"], "inactive")
        self.request("GET", "/auth/me", status=401, token=token)
        self.login(STAFF, "123456", status=401)
        self.assertEqual(self.request("GET", f"/sales/{sale['id']}")["createdByUserId"], staff["id"])
        self.request("PATCH", f"/users/{staff['id']}", {"status": "active"})
        self.request("GET", "/auth/me", status=401, token=token)
        self.login(STAFF, "123456")

    def test_partial_receipt_replays_original_after_completion_and_distinct_receipts_apply(self):
        medicine_id = self.medicine()
        order = self.order(medicine_id)
        path = f"/orders/{order['id']}/receive"
        self.assertEqual(self.request("GET", f"/medicines/{medicine_id}")["quantityOnHand"], 0)
        body = {"items": [self.receipt_line(order)]}
        first = self.request("POST", path, body, key="receipt-first")
        self.assertEqual(first["status"], "partially_received")
        self.assertEqual(first["lines"][0]["quantityRemaining"], 4)
        self.assertEqual(self.request("POST", path, body, key="receipt-first"), first)
        self.request("POST", path, {"items": [self.receipt_line(order, quantity=3)]}, 409, key="receipt-first")
        self.request("POST", path, {"items": [self.receipt_line(order, quantity=5)]}, 409, key="too-many-packs")
        self.request("POST", path, {"items": [self.receipt_line(order, mrp=120)]}, 409, key="different-mrp")
        second = self.request("POST", path, body, key="receipt-second")
        self.assertEqual(second["lines"][0]["quantityReceived"], 4)
        final = self.request("POST", path, body, key="receipt-final")
        self.assertEqual(final["status"], "received")
        self.assertEqual(len(final["receipts"]), 3)
        self.assertEqual(self.request("POST", path, body, key="receipt-first"), first)
        self.assertEqual(self.request("POST", path, body, key="receipt-final"), final)
        self.request("POST", path, body, 409, key="receipt-too-late")
        batch = next(row for row in self.batches(medicine_id) if row["batchNumber"] == "DELIVERY")
        self.assertEqual((batch["quantityOnHand"], batch["stockInBaseUnits"]), (6, 60))
        self.assertEqual(self.request("GET", "/stock/movements?movementType=receipt")["total"], 3)

    def test_delayed_order_keeps_partial_workflow_status(self):
        order = self.order(self.medicine())
        order_path = f"/orders/{order['id']}"
        with closing(sqlite3.connect(self.database)) as connection, connection:
            connection.execute("UPDATE purchase_orders SET expected_delivery_date='2000-01-01' WHERE id=?", (order["id"],))
        result = self.request("POST", f"{order_path}/receive", {"items": [self.receipt_line(order)]},
                              key="delayed-receipt")
        self.assertEqual(result["status"], "delayed")
        self.assertEqual(result["workflowStatus"], "partially_received")
        self.assertEqual(self.request("GET", "/reports/orders?status=partially_received")["total"], 1)
        self.assertEqual(self.request("GET", "/reports/orders?status=delayed")["total"], 1)

    def test_failed_multi_line_receipt_rolls_back_batches_history_and_balances(self):
        first, second = self.medicine("FIRST"), self.medicine("SECOND")
        order = self.order(first, second)
        detail = f"/orders/{order['id']}"
        lines = [self.receipt_line(order), self.receipt_line(order, 1, expiryDate="2000-01-01")]
        self.request("POST", f"{detail}/receive", {"items": lines}, 422, key="receipt-expired")
        self.assertEqual(self.request("GET", detail), order)
        self.assertEqual(self.request("GET", "/stock/movements")["total"], 0)
        self.assertEqual(len(self.batches(first)), 1)
        self.request("POST", f"{detail}/receive", {"items": [lines[0]]}, key="valid-receipt")
        self.request("POST", f"{detail}/receive", {"items": [
            self.receipt_line(order, expiryDate=(date.today() + timedelta(days=16)).isoformat()),
        ]}, 409, key="wrong-expiry")
        self.assertEqual(self.request("GET", detail)["lines"][0]["quantityReceived"], 2)

    def test_adjustment_retries_preserve_pack_units_and_history(self):
        medicine_id = self.medicine(quantity=3)
        batch_id = self.batches(medicine_id)[0]["id"]
        path = "/stock/adjustments"
        body = {"batchId": batch_id, "quantityChangePacks": -1, "reason": "Damaged pack"}
        first = self.request("POST", path, body, 201, key="first-adjustment")
        self.assertEqual((first["quantityOnHand"], first["stockInBaseUnits"]), (2, 20))
        self.request("POST", path, {**body, "quantityChangePacks": -3}, 409, key="negative-stock")
        self.request("POST", path, {**body, "reason": " "}, 422, key="missing-reason")
        self.request("POST", path, {"batchId": batch_id, "quantityChangeBaseUnits": 1, "reason": "Fractional"},
                     422, key="fractional-pack")
        distinct = self.request("POST", path, body, 201, key="second-adjustment")
        self.assertEqual(distinct["stockInBaseUnits"], 10)
        self.assertEqual(self.request("POST", path, body, 201, key="first-adjustment"), first)
        movements = self.request("GET", f"/stock/movements?medicineId={medicine_id}&movementType=adjustment")
        self.assertEqual(movements["total"], 2)
        for movement in movements["items"]:
            self.assertEqual((movement["quantityChange"], movement["unit"], movement["performedBy"], movement["reason"]),
                             (-10, "tablet", "Owner", "Damaged pack"))

    def test_sale_retries_and_concurrent_sales_cannot_oversell(self):
        medicine_id = self.medicine(quantity=4)
        body = self.quoted_sale(self.sale(medicine_id, 2))
        def submit(key):
            with self.app.test_client() as client:
                return client.post("/api/sales", json=body, headers={
                    "Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": key,
                })

        with ThreadPoolExecutor(max_workers=2) as pool:
            same = list(pool.map(submit, ["repeat-sale"] * 2))
            self.assertEqual([response.status_code for response in same], [201, 201])
            self.assertEqual(same[0].get_json(), same[1].get_json())
            distinct = list(pool.map(submit, ["simultaneous-a", "simultaneous-b"]))
        self.assertEqual(sorted(response.status_code for response in distinct), [201, 409])
        self.assertEqual(self.request("GET", "/sales")["total"], 2)
        self.assertEqual(self.batches(medicine_id)[0]["stockInBaseUnits"], 0)
        self.assertEqual(self.request("GET", "/stock/movements?movementType=sale")["total"], 2)

    def test_late_sale_failure_rolls_back_invoice_batch_and_operation_key(self):
        medicine_id = self.medicine(quantity=3)
        with closing(sqlite3.connect(self.database)) as connection, connection:
            connection.execute("""
                CREATE TRIGGER fail_sale_movement BEFORE INSERT ON stock_movements WHEN NEW.movement_type = 'sale'
                BEGIN SELECT RAISE(ABORT, 'fixture movement failure'); END
            """)
        body = self.quoted_sale(self.sale(medicine_id))
        with self.assertLogs(self.app.logger, level="ERROR"):
            self.request("POST", "/sales", body, 500, key="sale-rollback")
        self.assertEqual(self.request("GET", "/sales")["total"], 0)
        self.assertEqual(self.batches(medicine_id)[0]["quantityOnHand"], 3)
        self.assertEqual(self.request("GET", "/stock/movements?movementType=sale")["total"], 0)
        with closing(sqlite3.connect(self.database)) as connection, connection:
            connection.execute("DROP TRIGGER fail_sale_movement")
        self.request("POST", "/sales", body, 201, key="sale-rollback")

    def test_invalid_inputs_and_unverified_gst(self):
        medicine_id = self.medicine(quantity=2, gst=None)
        body = self.sale(medicine_id)
        for method in ({}, [], 1, None, "unknown"):
            self.request("POST", "/sales", {**body, "paymentMethod": method}, 422, key=uuid4().hex)
        self.request("POST", "/sales", body, 422)
        for quantity in (float("inf"), -1, True, 1.5, "1_0", 1 << 63):
            self.request("POST", "/sales", self.sale(medicine_id, quantity), 422, key=uuid4().hex)
        self.assertIn("GST rate", self.request("POST", "/sales/preview", {"items": body["items"]}, 422)["message"])
        self.assertIsNone(self.request("GET", f"/medicines/{medicine_id}")["gstRate"])
        catalogue = {"name": "Another medicine", "sku": "ANOTHER", "unit": "strip", "sellingPrice": 1}
        self.request("POST", "/medicines", {**catalogue, "gstRate": 100.01}, 422)
        self.request("POST", "/medicines", {**catalogue, "sellingPrice": 10**30}, 422)
        self.assertEqual(self.request("POST", "/medicines", {**catalogue, "gstRate": 0}, 201)["gstRate"], 0)
        for path in (
            "/medicines?page=10002&pageSize=200", "/medicines?page=10000000000000000000",
            "/medicines?includeInactive=maybe", "/orders?supplierId=foo", "/orders?from=2025-02-29",
            "/expiry?days=100000000", "/expiry?status=unknown", "/suppliers?hasPendingOrder=maybe",
            "/sales?paymentMethod=cheque", "/reports/sales?status=unknown", "/reports/sales?from=20260101",
            "/dashboard/summary?from=2028-01-01&to=2027-01-01", "/medicines/999999999999999999999999",
        ):
            with self.subTest(path=path):
                self.request("GET", path, status=422)

    def test_fractional_writes_leave_real_staff_transaction_state_unchanged(self):
        medicine_id = self.medicine(quantity=3)
        order = self.order(medicine_id)
        order_path = f"/orders/{order['id']}"
        batches = self.batches(medicine_id)
        batch_id = batches[0]["id"]
        initial_movements = self.request("GET", "/stock/movements")
        self.staff(["inventory.view", "stock.adjust", "orders.view", "orders.receive", "sales.create"])
        token = self.login(STAFF)
        for invalid in (1.9, "1.9", True, None, [1], {"quantity": 1}, 0):
            with self.subTest(value=invalid):
                sale_error = self.request("POST", "/sales", self.sale(medicine_id, invalid),
                                          422, token=token, key=uuid4().hex)
                self.assertIn("quantity", sale_error["message"].lower())
                receipt_error = self.request("POST", f"{order_path}/receive",
                                             {"items": [self.receipt_line(order, quantity=invalid)]},
                                             422, token=token, key=uuid4().hex)
                self.assertIn("quantityReceived", receipt_error["message"])
                adjustment_error = self.request("POST", "/stock/adjustments",
                                                {"batchId": batch_id, "quantityChangePacks": invalid,
                                                 "reason": "Fixture recount"},
                                                422, token=token, key=uuid4().hex)
                self.assertIn("quantity", adjustment_error["message"].lower())

        self.assertEqual(self.request("GET", order_path), order)
        self.assertEqual(self.batches(medicine_id), batches)
        self.assertEqual(self.request("GET", "/stock/movements"), initial_movements)
        self.assertEqual(self.request("GET", "/sales")["total"], 0)

        self.request("POST", f"{order_path}/receive",
                     {"items": [self.receipt_line(order, quantity="2")]},
                     token=token, key=uuid4().hex)
        adjustment = self.request("POST", "/stock/adjustments",
                                  {"batchId": str(batch_id), "quantityChangePacks": "-1",
                                   "reason": "Fixture recount"},
                                  201, token=token, key=uuid4().hex)
        self.assertEqual(adjustment["quantityOnHand"], 2)
        invoice = self.request("POST", "/sales", self.quoted_sale(self.sale(medicine_id, "1"), token=token),
                               201, token=token, key=uuid4().hex)
        self.assertEqual(invoice["totalAmount"], 112)
        self.assertEqual(self.request("GET", "/stock/movements?movementType=receipt")["total"], 1)
        self.assertEqual(self.request("GET", "/stock/movements?movementType=sale")["total"], 1)

    def test_dashboard_filter_totals_include_day_thirty_and_exclude_day_thirty_one(self):
        empty = self.request("GET", "/dashboard/summary")
        self.assertEqual([empty[key] for key in ("totalMedicines", "lowStockCount", "expiringSoonCount")],
                         [0, 0, 0])
        self.expiry = (date.today() + timedelta(days=30)).isoformat()
        both = self.medicine("DAY30", quantity=2)
        self.expiry = (date.today() + timedelta(days=31)).isoformat()
        self.medicine("DAY31", quantity=8)
        self.medicine("ZERO", quantity=0)
        dashboard = self.request("GET", "/dashboard/summary")
        for status, count in (("all", "totalMedicines"), ("low_stock", "lowStockCount"),
                              ("expiring_soon", "expiringSoonCount"), ("out_of_stock", "outOfStockCount")):
            filtered = self.request("GET", f"/medicines?status={status}")
            self.assertEqual(filtered["total"], dashboard[count])
            if status in ("low_stock", "expiring_soon"):
                self.assertEqual([item["id"] for item in filtered["items"]], [both])

    def test_inventory_definitions_and_filtered_reports_agree(self):
        low_and_expiring = self.medicine("LOW", quantity=2)
        self.medicine("OUT")
        expired = self.medicine("EXPIRED", quantity=8)
        with closing(sqlite3.connect(self.database)) as connection, connection:
            connection.execute("UPDATE medicine_batches SET expiry_date='2000-01-01' WHERE medicine_id=?", (expired,))
        dashboard = self.request("GET", "/dashboard/summary")
        inventory = self.request("GET", "/medicines")
        self.assertEqual(inventory["summary"], {key: dashboard[key] for key in inventory["summary"]})
        self.assertEqual((dashboard["lowStockCount"], dashboard["outOfStockCount"], dashboard["expiringSoonCount"]), (1, 2, 1))
        expiry = self.request("GET", "/reports/expiry?status=expiring_soon")
        self.assertEqual(expiry["expiringSoonMedicineCount"], dashboard["expiringSoonCount"])
        self.assertEqual([item["medicineId"] for item in expiry["items"]], [low_and_expiring])
        self.assertEqual(self.request("GET", "/reports/inventory?status=out_of_stock&pageSize=1&page=2")["total"], 2)
        self.assertEqual(self.request("GET", "/reports/inventory?q=LOW&status=expiring_soon")["total"], 1)
        order = self.order(low_and_expiring)
        self.request("POST", "/suppliers", {"name": "FIXTURE SUPPLIER"}, 409)
        self.assertEqual(self.request("GET", f"/reports/orders?supplierId={order['supplierId']}&status=processing")["total"], 1)
        self.request("POST", "/sales", self.quoted_sale(self.sale(low_and_expiring)), 201, key=uuid4().hex)
        self.assertEqual(self.request("GET", "/reports/sales?status=paid&paymentMethod=Cash&q=Receipt")["summary"]["totalAmount"], 112)
        self.assertEqual(self.request("GET", "/reports/sales?status=paid&paymentMethod=UPI")["total"], 0)

    def test_loose_credit_sale_reports_and_receipt_into_opened_batch(self):
        medicine_id = self.medicine(looseSaleAllowed=True, unitSellingPrice=11.20)
        order = self.order(medicine_id)
        order_id = order["id"]
        self.assertEqual(self.request("GET", f"/orders/catalogue/{medicine_id}/purchase-cost")["unitCost"], 75)
        self.assertEqual(self.request("PATCH", f"/orders/{order_id}/status", {"status": "in_transit"})["workflowStatus"], "in_transit")
        receive = f"/orders/{order_id}/receive"
        self.request("POST", receive, {"items": [self.receipt_line(order, quantity=1)]}, key="first-receipt")
        self.request("PATCH", f"/orders/{order_id}/status", {"status": "cancelled"}, 409)
        body = {"paymentMethod": "Credit", "items": [{"medicineId": medicine_id, "quantity": 2, "quantityMode": "loose"}]}
        self.request("POST", "/sales", body, 422, key="missing-contact")
        body.update(customerName="Loose Customer", customerPhone="5550134")
        delivered = next(b for b in self.batches(medicine_id) if b["batchNumber"] == "DELIVERY")
        self.approve_batch(medicine_id, delivered["id"])
        invoice = self.request("POST", "/sales", self.quoted_sale(body), 201, key="loose-credit-sale")
        self.assertEqual((invoice["totalAmount"], invoice["lines"][0]["unitSnapshot"]), (22.4, "tablet"))
        batch = next(b for b in self.batches(medicine_id) if b["batchNumber"] == "DELIVERY")
        self.assertEqual((batch["quantityOnHand"], batch["stockInBaseUnits"]), (0, 8))
        self.assertEqual(self.request("GET", "/dashboard/summary?days=30&metric=invoices")["chart"][-1]["amount"], 1)
        self.assertEqual(self.request("GET", "/dashboard/summary")["inStockCount"], 1)
        self.assertEqual(self.request("GET", "/expiry")["items"][0]["looseQuantity"], 8)
        self.assertEqual(self.request("GET", "/reports/inventory?detail=true&supplier=Fixture&inStock=true")["items"][0]["looseQuantity"], 8)
        self.assertEqual(self.request("GET", "/reports/credit?customer=Loose")["items"][0]["amountDue"], 22.4)
        query = "/reports/sales?detail=true&medicine=MED-1&minAmount=22&maxAmount=23&pageSize=1"
        self.assertEqual(self.request("GET", query)["items"][0]["quantity"], 2)
        self.request("POST", "/sales", {"items": [{"medicineId": medicine_id, "quantity": 1}]}, 409, key="no-full-packs")
        self.request("POST", "/sales", {"items": [{"medicineId": medicine_id, "quantity": 9, "quantityMode": "loose"}]}, 409,
                     key="insufficient-loose")
        settlement = f"/sales/{invoice['id']}/settlement"
        staff = self.staff(["sales.view", "orders.view"])
        token = self.login(staff["email"])
        self.request("POST", settlement, {"method": "UPI"}, 403, key="restricted-settlement", token=token)
        paid = self.request("POST", settlement, {"method": "UPI"}, key="settle-credit")
        self.assertEqual((paid["paymentMethod"], paid["paymentStatus"], paid["settlementMethod"]), ("Credit", "paid", "UPI"))
        self.assertEqual(self.request("POST", settlement, {"method": "UPI"}, key="settle-credit"), paid)
        self.request("POST", settlement, {"method": "Cash"}, 409, key="duplicate-payment")
        self.assertEqual(self.request("GET", "/reports/credit")["total"], 0)
        self.assertEqual(self.request("GET", "/sales?paymentMethod=UPI&customer=Loose")["total"], 1)
        self.assertEqual(self.batches(medicine_id)[-1]["stockInBaseUnits"], 8)

        payment = f"/orders/{order_id}/payment"
        self.request("POST", payment, {"method": "Card"}, 409, key="before-receipt")
        self.request("POST", receive, {"items": [self.receipt_line(order, quantity=5)]}, key="rest-of-receipt")
        self.assertEqual(self.batches(medicine_id)[-1]["stockInBaseUnits"], 58)
        approved = self.request("POST", f"/orders/{order_id}/payable", {
            "basis": "receipts", "amount": 450, "sourceReference": "Fixture receipts", "previousApprovalId": None,
        }, 201)
        self.assertEqual(self.request("GET", "/suppliers")["summary"]["payable"], 450)
        payment_body = {"method": "Card", "payableApprovalId": approved["payableApprovalId"]}
        self.request("POST", payment, payment_body, 403, key="restricted-payment", token=token)
        paid_order = self.request("POST", payment, payment_body, key="paid-supplier")
        self.assertEqual((paid_order["supplierPaymentAmount"], paid_order["supplierPaidByUserId"]), (450, self.owner_id))
        self.assertEqual(self.request("POST", payment, payment_body, key="paid-supplier"), paid_order)
        self.request("POST", payment, {"method": "Cash"}, 409, key="duplicate-supplier")
        self.assertEqual(self.request("GET", "/suppliers")["summary"]["payable"], 0)
        self.assertEqual(self.request("GET", "/reports/orders?detail=true&supplier=Fixture")["items"][0]["quantityReceived"], 6)

    def test_catalogue_ranking_and_zero_purchase_cost(self):
        exact = self.medicine("ONE", quantity=1, name="Test")
        prefix = self.medicine("TWO", quantity=1, name="Test Plus")
        partial = self.medicine("THREE", quantity=1, name="A Test")
        for path in ("/sales/catalogue", "/orders/catalogue"):
            for page, expected in enumerate((exact, prefix, partial), start=1):
                row = self.request("GET", f"{path}?q=Test&pageSize=1&page={page}")["items"][0]
                self.assertEqual(row["id"], expected)
        self.assertEqual([row["id"] for row in self.request("GET", "/search?q=Test")["items"]], [exact, prefix, partial])
        path = f"/orders/catalogue/{exact}/purchase-cost"
        self.assertIsNone(self.request("GET", path)["unitCost"])
        supplier = self.request("POST", "/suppliers", {"name": "Zero cost supplier"}, 201)
        order = self.request("POST", "/orders", {"supplierId": supplier["id"], "expectedDeliveryDate": self.expiry,
            "items": [{"medicineId": exact, "quantity": 1, "unitCost": 0}]}, 201, key=uuid4().hex)
        self.assertEqual(self.request("GET", path)["unitCost"], 0)
        self.request("PATCH", f"/orders/{order['id']}/status", {"status": "cancelled"})
        self.assertIsNone(self.request("GET", path)["unitCost"])

        inactive = self.medicine("FOUR", name="Test")
        self.request("DELETE", f"/medicines/{inactive}")
        path = "/medicines/name-matches"
        first = self.request("GET", f"{path}?q=tEsT&pageSize=2")
        second = self.request("GET", f"{path}?q=tEsT&pageSize=2&page=2")
        self.assertEqual(first["total"], 4)
        self.assertEqual([row["id"] for row in first["items"]], [exact, inactive])
        self.assertFalse(first["items"][1]["isActive"])
        self.assertEqual([row["id"] for row in second["items"]], [prefix, partial])
        self.assertEqual(self.request("GET", f"{path}?q=ONE")["total"], 0)



    def test_card_sale_with_six_unapproved_batches(self):
        medicine_ids = [
            self.medicine(sku=f"DEMO-{index}", quantity=1, gst=5, approve=False)
            for index in range(6)
        ]
        mrp_medicine = medicine_ids[0]
        batch_id = self.batches(mrp_medicine)[0]["id"]
        with self.app.app_context(), transaction() as conn:
            conn.execute("UPDATE medicine_batches SET mrp = 100 WHERE id = ?", (batch_id,))
        body = {"customerName": "Demo Card Customer", "paymentMethod": "Card",
                "items": [{"medicineId": medicine_id, "quantity": 1} for medicine_id in medicine_ids]}
        quote = self.request("POST", "/sales/preview", {"items": body["items"]})
        self.assertEqual([line["unitPrice"] for line in quote["lines"]], [100, 112, 112, 112, 112, 112])
        invoice = self.request("POST", "/sales", {**body, "quoteId": quote["quoteId"]}, 201, key=uuid4().hex)
        self.assertEqual(invoice["totalAmount"], 660)
        self.assertEqual(invoice["paymentMethod"], "Card")
        self.assertEqual([line["lotPriceApprovalId"] for line in invoice["lines"]], [None] * 6)
        self.assertEqual([self.batches(medicine_id)[0]["quantityOnHand"] for medicine_id in medicine_ids], [0] * 6)

    def test_lot_price_sources_multi_lot_proration_stale_quotes_and_frozen_invoice(self):
        medicine = self.medicine(quantity=1, approve=False, looseSaleAllowed=True, unitSellingPrice=13)
        first = self.batches(medicine)[0]
        body = self.sale(medicine)
        self.assertEqual(self.request("POST", "/sales", body, 409, key="missing-preview")["code"], "SALE_QUOTE_REQUIRED")
        unapproved_quote = self.request("POST", "/sales/preview", body)
        self.assertEqual(unapproved_quote["lines"][0]["unitPrice"], 112)
        self.assertIsNone(unapproved_quote["lines"][0]["unitPriceCeiling"])
        path = f"/medicines/{medicine}/batches/{first['id']}/price-approval"
        proof = {"printedMrp": "100.01", "packQuantity": 10, "packUnit": "strip", "baseUnit": "tablet",
                 "sourceReference": "Label for OPEN"}
        for invalid in ({"sourceReference": " "}, {"packQuantity": 9}, {"baseUnit": "capsule"}, {"printedMrp": 100.009}):
            self.request("POST", path, {**proof, **invalid}, 422)
        staff = self.staff(["inventory.view", "inventory.change"])
        self.request("POST", path, proof, 403, token=self.login(staff["email"]))
        self.request("POST", path, proof, 201)
        self.assertEqual(self.request("POST", path, {**proof, "printedMrp": 90}, 409)["code"], "LOT_MRP_CONFLICT")
        second = self.request("POST", f"/medicines/{medicine}/batches", {
            "batchNumber": "NEXT", "expiryDate": self.expiry, "quantityOnHand": 2, "stockInBaseUnits": 20,
        }, 201)
        approval = self.approve_batch(medicine, second["id"], printedMrp=116, currentPriceLimit=90.09)
        two_packs = self.sale(medicine, 2)
        stale = self.quoted_sale(two_packs)
        self.approve_batch(medicine, second["id"], printedMrp=116, currentPriceLimit=91.09)
        self.assertEqual(self.request("POST", "/sales", stale, 409, key="changed-price")["code"], "STALE_PRICE")
        quote = self.request("POST", "/sales/preview", two_packs)
        self.assertEqual([line["unitPrice"] for line in quote["lines"]], [100.01, 91.09])
        invoice = self.request("POST", "/sales", {**two_packs, "quoteId": quote["quoteId"]}, 201, key="two-lot-invoice")
        self.assertEqual((invoice["totalAmount"], invoice["taxAmount"]), (191.1, quote["taxAmount"]))
        self.assertEqual(sum(round(line["taxAmount"] * 100) for line in invoice["lines"]), round(quote["taxAmount"] * 100))
        self.assertNotEqual(invoice["lines"][1]["lotPriceApprovalId"], approval["id"])
        loose = {"items": [{"medicineId": medicine, "quantity": 3, "quantityMode": "loose"}]}
        loose_invoice = self.request("POST", "/sales", self.quoted_sale(loose), 201, key="loose-floor")
        self.assertEqual((loose_invoice["totalAmount"], loose_invoice["lines"][0]["unitPriceCeiling"]), (27.3, 9.1))
        self.approve_batch(medicine, second["id"], printedMrp=116, currentPriceLimit=80)
        self.assertEqual(self.request("GET", f"/sales/{invoice['id']}"), invoice)

    def test_checkout_requires_new_preview_when_fefo_allocation_changes(self):
        medicine = self.medicine(quantity=1)
        sale = self.quoted_sale(self.sale(medicine))
        next_batch = self.request("POST", f"/medicines/{medicine}/batches", {
            "batchNumber": "LATER", "expiryDate": self.expiry, "quantityOnHand": 1, "stockInBaseUnits": 10,
        }, 201)
        self.approve_batch(medicine, next_batch["id"])
        self.request("POST", "/sales", sale, 201, key="first-checkout")
        self.assertEqual(self.request("POST", "/sales", sale, 409, key="different-checkout")["code"], "STOCK_CHANGED")
        self.assertEqual(self.batches(medicine)[1]["stockInBaseUnits"], 10)

    def test_receipt_payable_uses_approved_source_and_preserves_legacy_balances(self):
        medicine = self.medicine()
        supplier = self.request("POST", "/suppliers", {"name": "Reconciliation Supplier"}, 201)
        payload = {"supplierId": supplier["id"], "expectedDeliveryDate": self.expiry,
                   "items": [{"medicineId": medicine, "quantity": 3, "unitCost": 60}]}
        def create(key):
            return self.request("POST", "/orders", payload, 201, key=key)
        order = create("quote-original")
        order_path = f"/orders/{order['id']}"
        approve = {"basis": "receipts", "amount": 225, "sourceReference": "Receipts R1 and R2",
                   "previousApprovalId": None}
        self.assertEqual(self.request("POST", order_path + "/payable", approve, 409)["code"], "ORDER_NOT_RECEIVED")
        for i, count in enumerate((1, 2)):
            current = self.request("POST", order_path + "/receive", {
                "items": [self.receipt_line(order, quantity=count, batchNumber=f"R{i}", purchasePrice=75)],
            }, key=f"receipt-{i}")
        self.assertEqual((current["totalAmount"], current["receivedAmount"], current["payableAmount"]), (180, 225, None))
        self.request("POST", order_path + "/payable", {**approve, "amount": 180}, 409)
        self.request("POST", order_path + "/payment", {"method": "UPI"}, 409, key="unapproved-payment")
        approved = self.request("POST", order_path + "/payable", approve, 201)
        self.assertEqual(self.request("GET", "/orders?status=unpaid_received")["total"], 1)
        self.assertEqual(self.request("GET", f"/suppliers/{supplier['id']}")["outstandingAmount"], 225)
        payment = {"method": "UPI", "payableApprovalId": approved["payableApprovalId"]}
        barrier = Barrier(2)
        def settle(key):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                return client.post(f"/api{order_path}/payment", json=payment, headers={
                    "Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": key,
                })
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(settle, ["settle-original", "settle-concurrent"]))
        self.assertEqual(sorted(result.status_code for result in results), [200, 409])
        paid = next(result.get_json()["data"] for result in results if result.status_code == 200)
        self.assertEqual((paid["supplierPaymentAmount"], paid["totalAmount"], paid["payableBalance"]), (225, 180, 0))
        self.assertEqual(self.request("GET", "/reports/orders")["summary"]["approvedAmountDue"], 0)

        legacy = create("quote-historic")
        legacy_path = f"/orders/{legacy['id']}"
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE purchase_orders SET status='received', amount_paid=180 WHERE id=?", (legacy["id"],))
            conn.execute("UPDATE purchase_order_items SET quantity_received=quantity_ordered WHERE purchase_order_id=?",
                         (legacy["id"],))
            conn.execute("INSERT INTO supplier_payments (order_id, amount, method, user_id) VALUES (?,180,'UPI',?)",
                         (legacy["id"], self.owner_id))
        self.assertEqual(self.request("POST", legacy_path + "/payable", approve, 409)["code"], "RECEIPT_COST_INCOMPLETE")
        lower = self.request("POST", legacy_path + "/payable",
                             {**approve, "basis": "invoice", "amount": 150, "sourceReference": "Invoice 5"}, 201)
        self.assertEqual((lower["payableBalance"], lower["supplierPaymentAmount"], lower["amountPaid"]), (-30, 180, 180))
        self.assertEqual(self.request("POST", legacy_path + "/payment", {
            "method": "UPI", "payableApprovalId": lower["payableApprovalId"],
        }, 409, key="overpaid-balance")["code"], "SUPPLIER_OVERPAID")
        self.assertEqual(self.request("GET", f"/suppliers/{supplier['id']}")["overpaidAmount"], 30)

    def test_purchase_order_replay_after_restart_and_simultaneous_intent(self):
        medicine = self.medicine()
        supplier = self.request("POST", "/suppliers", {"name": "Replay Supplier"}, 201)
        body = {"supplierId": supplier["id"], "expectedDeliveryDate": self.expiry,
                "items": [{"medicineId": medicine, "quantity": 1, "unitCost": 60}]}
        self.request("POST", "/orders", body, 422)
        barrier = Barrier(2)
        def send(_):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                return client.post("/api/orders", json=body, headers={
                    "Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": "same-order-intent",
                })
        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(send, range(2))
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        self.assertEqual(first.get_json(), second.get_json())
        original = second.get_json()["data"]
        self.app = create_app(self.app.config)
        self.request("PATCH", f"/orders/{original['id']}/status", {"status": "cancelled"})
        with patch("functions.order_functions.day", return_value="2099-01-01"):
            self.assertEqual(self.request("POST", "/orders", body, 201, key="same-order-intent"), original)
            self.request("POST", "/orders", body, 422, key="new-but-past")
        conflict = self.request("POST", "/orders", {**body, "notes": "changed"}, 409, key="same-order-intent")
        self.assertEqual(conflict["code"], "OPERATION_KEY_CONFLICT")
        duplicate = self.request("POST", "/orders", body, 201, key="intentional-duplicate")
        self.assertNotEqual(duplicate["id"], original["id"])
        self.assertEqual(self.request("GET", "/orders")["total"], 2)

    def test_archive_checks_expired_loose_stock_and_open_order_under_write_lock(self):
        medicine = self.medicine(quantity=1)
        path = f"/medicines/{medicine}"
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("""
                UPDATE medicine_batches SET expiry_date='2000-01-01', stock_in_base_units=1, quantity_on_hand=0
                WHERE medicine_id=?
            """, (medicine,))
        self.assertEqual(self.request("GET", path + "/archive-check")["baseUnits"], 1)
        self.assertEqual(self.request("DELETE", path, status=409)["code"], "ARCHIVE_BLOCKED")
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE medicine_batches SET stock_in_base_units=0 WHERE medicine_id=?", (medicine,))
        order = self.order(medicine)
        self.assertEqual(self.request("GET", path + "/archive-check")["openOrderCount"], 1)
        barrier = Barrier(2)
        def race(receive):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                options = {"headers": {"Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": "receive-race"}}
                if receive:
                    return client.post(f"/api/orders/{order['id']}/receive", json={
                        "items": [self.receipt_line(order, quantity=6)],
                    }, **options).status_code
                return client.delete("/api" + path, **options).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(race, (False, True))), [409, 200])
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE medicines SET is_active=0 WHERE id=?", (medicine,))
        self.assertEqual(self.request("GET", "/medicines?status=archived")["items"][0]["id"], medicine)
        self.assertEqual(self.request("POST", path + "/reactivate")["id"], medicine)
        zero = self.medicine("ZERO")
        self.request("DELETE", f"/medicines/{zero}")


    def test_catalogue_rate_preview_disambiguates_and_logs_zero_on_fresh_import(self):
        from database.initialize import BUNDLED_CATALOGUE
        imported = self.database.with_name("rated-import.sqlite3")
        initialize(imported, BUNDLED_CATALOGUE)
        self.app.config["DATABASE"] = str(imported)
        with self.app.app_context():
            create_user("Owner", OWNER, generate_password_hash(PASSWORD), None)
        self.owner_token = self.login(OWNER)
        path = "/medicines/catalogue-review"
        queue = self.request("GET", path + "?reason=gst_missing")
        self.assertGreater(queue["counts"]["gst_missing"], 1000)
        first, second = queue["items"][:2]
        self.assertIsNone(first["gstRate"])
        body = {
            "items": [{"sku": first["sku"], "gstRate": 0}, {"sku": second["sku"], "gstRate": 5},
                      {"sku": second["sku"], "gstRate": 12}, {"sku": "MISSING-REVIEW-SKU", "gstRate": 18}],
            "sourceReference": "Approved fictional rate sheet", "effectiveDate": date.today().isoformat(),
        }
        staff = self.staff(["inventory.view", "inventory.change"])
        self.request("GET", path, status=403, token=self.login(staff["email"]))
        preview = self.request("POST", path + "/preview", body)
        self.assertEqual([item["status"] for item in preview["items"]], ["ready", "ambiguous", "unmatched"])
        self.assertIsNone(self.request("GET", f"/medicines/{first['id']}")["gstRate"])
        self.request("POST", path + "/apply", {**body, "sourceReference": "Changed", "previewId": preview["previewId"]}, 409)
        self.assertEqual(self.request("POST", path + "/apply", {**body, "previewId": preview["previewId"]})["applied"], 1)
        self.assertEqual(self.request("GET", f"/medicines/{first['id']}")["gstRate"], 0)
        self.assertIsNone(self.request("GET", f"/medicines/{second['id']}")["gstRate"])
        self.assertEqual(self.request("GET", path + "?reason=gst_missing")["total"], queue["total"] - 1)
        with closing(sqlite3.connect(imported)) as conn:
            self.assertEqual(conn.execute("""
                SELECT previous_rate, approved_rate, source_reference, approved_by FROM catalogue_rate_reviews
            """).fetchone(), (None, 0, "Approved fictional rate sheet", self.owner_id))

    def test_split_receipt_rollback_short_close_payable_and_delayed_in_transit(self):
        medicine = self.medicine()
        order = self.order(medicine)
        path = f"/orders/{order['id']}"
        self.request("PATCH", path + "/status", {"status": "in_transit"})
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE purchase_orders SET expected_delivery_date=date('now','localtime') WHERE id=?", (order["id"],))
        self.assertEqual(self.request("GET", "/orders?status=delayed")["total"], 0)
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE purchase_orders SET expected_delivery_date=date('now','localtime','-1 day') WHERE id=?", (order["id"],))
        late = self.request("GET", "/orders?status=delayed")
        self.assertEqual((late["total"], late["items"][0]["workflowStatus"], late["summary"]["inTransitCount"]), (1, "in_transit", 1))
        self.assertEqual(self.request("GET", "/reports/orders?status=delayed&detail=true")["total"], 1)
        batch_a = self.receipt_line(order, quantity=1, batchNumber="SPLIT-A", purchasePrice=60)
        batch_b = self.receipt_line(order, quantity=2, batchNumber="SPLIT-B", purchasePrice=80)
        payload = {"items": [batch_a, batch_b], "supplierInvoiceNumber": "ONE-INVOICE"}
        self.request("POST", path + "/receive", {**payload, "items": [batch_a, {**batch_b, "batchNumber": "split-a"}]},
                     422, key="duplicate-part")
        self.request("POST", path + "/receive", {**payload, "items": [batch_a, {**batch_b, "quantityReceived": 6}]},
                     409, key="overdelivery-part")
        self.assertEqual(self.request("GET", path)["receipts"], [])
        self.assertEqual(len(self.batches(medicine)), 1)
        received = self.request("POST", path + "/receive", payload, key="corrected-splits")
        self.assertEqual(len(received["receipts"][0]["lines"]), 2)
        self.assertEqual((received["lines"][0]["quantityReceived"], received["receivedAmount"]), (3, 220))
        close = {"reason": "Supplier confirmed the remainder was unavailable", "expectedReceivedPacks": 3}
        staff = self.staff(["orders.view", "orders.receive"])
        self.request("POST", path + "/short-close", close, 403, token=self.login(staff["email"]), key="staff-close")
        self.request("POST", path + "/short-close", {**close, "expectedReceivedPacks": 2}, 409, key="stale-close")
        closed = self.request("POST", path + "/short-close", close, key="approved-close")
        self.assertEqual(closed, self.request("POST", path + "/short-close", close, key="approved-close"))
        line = closed["lines"][0]
        self.assertEqual((closed["workflowStatus"], line["quantityOrdered"], line["quantityRemaining"],
                          line["quantityShortClosed"]), ("short_closed", 6, 0, 3))
        self.assertEqual(self.request("GET", "/orders?status=delayed")["total"], 0)
        self.assertEqual(self.request("GET", f"/medicines/{medicine}/archive-check")["openOrderCount"], 0)
        self.request("POST", path + "/receive", payload, 409, key="after-close")
        approved = self.request("POST", path + "/payable", {
            "basis": "receipts", "amount": 220, "sourceReference": "ONE-INVOICE", "previousApprovalId": None,
        }, 201)
        self.assertEqual(approved["payableBalance"], 220)
        paid = self.request("POST", path + "/payment", {"method": "UPI", "payableApprovalId": approved["payableApprovalId"]},
                            key="short-close-paid")
        self.assertEqual((paid["supplierPaymentAmount"], paid["totalAmount"]), (220, 450))

    def test_cost_provenance_prioritizes_same_supplier_actual_receipt_including_zero(self):
        medicine = self.medicine()
        order = self.order(medicine)
        self.request("POST", f"/orders/{order['id']}/receive", {
            "items": [self.receipt_line(order, quantity=1, purchasePrice=0)],
        }, key="zero-received-cost")
        other = self.request("POST", "/suppliers", {"name": "Alternative supplier"}, 201)
        def quote(supplier, price, key):
            return self.request("POST", "/orders", {"supplierId": supplier, "expectedDeliveryDate": self.expiry,
                                "items": [{"medicineId": medicine, "quantity": 1, "unitCost": price}]}, 201, key=key)
        quote(other["id"], 85, "alternative-quote")
        quote(order["supplierId"], 99, "newer-quote")
        cost = f"/orders/catalogue/{medicine}/purchase-cost?supplierId="
        verified = self.request("GET", cost + str(order["supplierId"]))
        self.assertEqual((verified["unitCost"], verified["source"], verified["supplierId"], verified["reference"]),
                         (0, "receipt", order["supplierId"], order["orderNumber"]))
        proposed = self.request("GET", cost + str(other["id"]))
        self.assertEqual((proposed["unitCost"], proposed["source"]), (85, "order_quote"))
        self.assertIsNone(self.request("GET", cost + "999")["unitCost"])

    def test_invoice_snapshot_and_interrupted_sale_resolution_reuse_original_write(self):
        medicine = self.medicine(quantity=3, hsnCode="30049099")
        sale = self.sale(medicine)
        old_quote = self.quoted_sale(sale)
        profile_path = "/settings/invoice-profile"
        body = {"documentType": "gst_local", "sellerName": "Fictional Pharmacy", "address": "Test address",
                "gstin": "27ABCDE1234F1Z5", "stateName": "Maharashtra", "localTaxLabel": "SGST",
                "sourceReference": "Fictional registration", "previousProfileId": None}
        self.request("POST", profile_path, {**body, "gstin": "bad"}, 422)
        profile = self.request("POST", profile_path, body, 201)
        self.assertEqual(self.request("POST", "/sales", old_quote, 409, key="profile-stale")["code"], "STALE_PRICE")
        quoted = self.quoted_sale(sale)
        invoice = self.request("POST", "/sales", quoted, 201, key="lost-sale-response")
        result = self.request("POST", "/sales/resolve-intent", key="lost-sale-response")
        self.assertEqual(result, {"outcome": "posted", "invoice": invoice})
        self.assertEqual(self.request("POST", "/sales/resolve-intent", key="never-arrived"), {"outcome": "closed"})
        self.request("POST", "/sales", quoted, 409, key="never-arrived")
        self.assertEqual(self.request("GET", "/sales")["total"], 1)
        line = invoice["lines"][0]
        self.assertEqual((line["hsnSnapshot"], line["expirySnapshot"], line["packQuantitySnapshot"],
                          line["cgstAmount"] + line["localTaxAmount"]), ("30049099", self.expiry, 10, invoice["taxAmount"]))
        self.request("POST", profile_path, {**body, "sellerName": "New seller", "previousProfileId": profile["id"]}, 201)
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE medicines SET hsn_code = 'OTHER' WHERE id=?", (medicine,))
        self.assertEqual(self.request("GET", f"/sales/{invoice['id']}"), invoice)
        self.assertEqual(self.request("POST", "/sales/preview", sale, 409)["code"], "INVOICE_HSN_REQUIRED")
        with self.app.test_client() as client:
            response = client.get(f"/api/sales/{invoice['id']}/pdf", headers={"Authorization": f"Bearer {self.owner_token}"})
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.data.startswith(b"%PDF"))

    def test_resolve_and_sale_race_cannot_post_after_the_intent_is_closed(self):
        medicine = self.medicine(quantity=2)
        payload = self.quoted_sale(self.sale(medicine))
        barrier = Barrier(2)
        key = "sale-resolve-race"
        def run(resolve):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                return client.post("/api/sales/resolve-intent" if resolve else "/api/sales",
                    json=None if resolve else payload, headers={
                        "Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": key,
                    })
        with ThreadPoolExecutor(max_workers=2) as pool:
            posting, recovery = list(pool.map(run, (False, True)))
        result = recovery.get_json()["data"]
        self.assertEqual(result["outcome"], "posted" if posting.status_code == 201 else "closed")
        self.assertEqual(self.request("GET", "/sales")["total"], int(posting.status_code == 201))


class MigrationTests(unittest.TestCase):
    def test_v6_upgrade_keeps_issue_fields_and_never_backfills_unknown_seller(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "v6.sqlite3"
            with closing(sqlite3.connect(path)) as conn, conn:
                conn.executescript(SCHEMA.read_text())
                for script in MIGRATIONS[:6]:
                    conn.executescript((DIRECTORY / script).read_text())
                conn.execute("PRAGMA user_version = 6")
                conn.execute("INSERT INTO users (id,full_name,email,password_hash,role) VALUES (4,'Owner',?,?,'owner')",
                             (OWNER, generate_password_hash(PASSWORD)))
                conn.execute("INSERT INTO store_settings (store_name,address) VALUES ('Later name','Later address')")
                conn.execute("""INSERT INTO sales (id, invoice_number, sale_date, payment_method, payment_status,
                    subtotal, tax_amount, total_amount, amount_paid, created_by_user_id)
                    VALUES (8,'SAVED-008','2025-01-01','Cash','paid',100,12,112,112,4)""")
            migrate(path)
            migrate(path)
            with closing(sqlite3.connect(path)) as conn:
                self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], VERSION)
                self.assertEqual(conn.execute("PRAGMA foreign_key_check").fetchall(), [])
            app = create_app({"TESTING": True, "DATABASE": str(path), "SECRET_KEY": "v6-legacy"})
            with app.test_client() as client:
                token = client.post("/api/auth/login", json={"email": OWNER, "password": PASSWORD}).get_json()["data"]["accessToken"]
                invoice = client.get("/api/sales/8", headers={"Authorization": f"Bearer {token}"}).get_json()["data"]
                self.assertEqual((invoice["invoiceNumber"], invoice["totalAmount"], invoice["amountPaid"]), ("SAVED-008", 112, 112))
                self.assertIsNone(invoice["seller"])
                self.assertIsNone(invoice["documentType"])

    def test_preserves_legacy_records_and_opt_in_demo_accounts(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "legacy.sqlite3"
            old_hash = generate_password_hash(PASSWORD)
            with closing(sqlite3.connect(path)) as connection, connection:
                connection.executescript(SCHEMA.read_text())
                connection.execute("""
                    INSERT INTO users (id, full_name, email, password_hash, role)
                    VALUES (17, 'Existing Altaf', 'altaf@example.test', ?, 'staff')
                """, (old_hash,))
                connection.execute("""
                    INSERT INTO medicines (id, sku, name, unit, selling_price) VALUES (32, 'LEGACY', 'Legacy', 'strip', 6)
                """)
                connection.execute("""
                    INSERT INTO medicine_batches (id, medicine_id, batch_number, expiry_date, quantity_on_hand, stock_in_base_units)
                    VALUES (33, 32, 'PREVIOUS', '2099-01-01', 3, 3)
                """)
                connection.execute("""
                    INSERT INTO stock_movements (medicine_batch_id, movement_type, quantity_change, performed_by_user_id)
                    VALUES (33, 'opening', 3, 17)
                """)
                connection.execute("""
                    INSERT INTO sales (id, invoice_number, sale_date, payment_method, payment_status,
                        subtotal, total_amount, created_by_user_id)
                    VALUES (41, 'LEGACY-INV', '2025-01-01', 'Credit', 'pending', 6, 6, 17)
                """)
                connection.execute("""
                    INSERT INTO sale_items (sale_id, medicine_id, medicine_batch_id, medicine_name_snapshot,
                        batch_number_snapshot, quantity, unit_price, line_total)
                    VALUES (41, 32, 33, 'Legacy', 'PREVIOUS', 1, 6, 6)
                """)
                connection.execute("INSERT INTO suppliers (id, supplier_code, name) VALUES (29, 'OLD', 'Old Supplier')")
                connection.execute("""
                    INSERT INTO purchase_orders (id, order_number, supplier_id, order_date, status, total_amount)
                    VALUES (23, 'OLD-PO', 29, '2025-01-01', 'received', 12)
                """)
            app = create_app({"TESTING": True, "DATABASE": str(path), "SECRET_KEY": "migration-test"})
            self.assertEqual(app.test_client().get("/api/health").status_code, 503)
            migrate(path)
            migrate(path)
            self.assertEqual(app.test_client().get("/api/health").status_code, 200)
            self.assertEqual(seed_demo_users(path), 3)
            self.assertEqual(seed_demo_users(path), 0)
            with closing(sqlite3.connect(path)) as connection:
                self.assertEqual(connection.execute("SELECT full_name, password_hash FROM users WHERE id=17").fetchone(),
                                 ("Existing Altaf", old_hash))
                for email, password_hash in connection.execute("SELECT email, password_hash FROM users WHERE id<>17"):
                    self.assertIn(email, {"nancy@example.test", "meera@example.test", "rohan@example.test"})
                    self.assertTrue(check_password_hash(password_hash, "123456"))
                self.assertEqual(connection.execute(
                    "SELECT quantity_change, performed_by_user_id FROM stock_movements"
                ).fetchone(), (3, 17))
                self.assertEqual(connection.execute(
                    "SELECT quantity, unit_snapshot, quantity_mode FROM sale_items WHERE sale_id=41"
                ).fetchone(), (1, "strip", "pack"))
                self.assertEqual(connection.execute(
                    "SELECT order_number, total_amount FROM purchase_orders WHERE id=23"
                ).fetchone(), ("OLD-PO", 12))
                self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])
            session = app.test_client().post("/api/auth/login", json={"email": "altaf@example.test", "password": PASSWORD})
            self.assertEqual(session.get_json()["data"]["user"]["permissions"], list(PERMISSIONS))
