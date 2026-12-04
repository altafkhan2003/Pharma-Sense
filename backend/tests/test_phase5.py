"""Disposable pilot-store regressions for lot controls, identity and settlements."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from uuid import uuid4
import json
import sqlite3
import unittest

from werkzeug.security import generate_password_hash

from database.db import get_db_connection, store_identity
from database.initialize import SCHEMA
from database.migrations import DIRECTORY, MIGRATIONS, VERSION, migrate
from database.store_operations import verify_store
from functions.auth_functions import create_user
import test_completion as support


class Phase5Tests(unittest.TestCase):
    request = support.CompletionTests.request
    login = support.CompletionTests.login
    medicine = support.CompletionTests.medicine
    approve_batch = support.CompletionTests.approve_batch
    quoted_sale = support.CompletionTests.quoted_sale
    order = support.CompletionTests.order
    receipt_line = support.CompletionTests.receipt_line
    batches = support.CompletionTests.batches
    sale = support.CompletionTests.sale

    def setUp(self):
        support.CompletionTests.setUp(self)
        with self.app.app_context():
            self.store_id = store_identity(get_db_connection())
        self.app.config.update(PHASE5_STORE_ID=self.store_id, PHASE5_PAYMENT_POLICY="prepare")

    def staff(self, stem, grants):
        email = f"{stem}@example.test"
        with self.app.app_context():
            user = create_user(stem, email, generate_password_hash(support.PASSWORD), None, "staff", grants)
        return user, self.login(email)

    def quality_payload(self, batch, action, kind=None):
        return {"action": action, "holdKind": kind, "expectedEventId": batch["qualityEventId"],
                "expectedStatus": batch["qualityStatus"], "expectedUnits": batch["stockInBaseUnits"],
                "sourceReference": "Fictional verified evidence 01"}

    def quality(self, batch, action, kind=None, *, status=201, key=None, token=None):
        return self.request("POST", f"/stock/batches/{batch['id']}/quality",
                            self.quality_payload(batch, action, kind), status, key=key or uuid4().hex, token=token)

    def test_pilot_recall_disposal_receipt_and_ledger_agree(self):
        med = self.medicine(quantity=3)
        opening = self.batches(med)[0]
        other = self.request("POST", f"/medicines/{med}/batches", {
            "batchNumber": "SECOND", "expiryDate": self.expiry, "quantityOnHand": 3, "stockInBaseUnits": 30,
        }, 201)
        self.approve_batch(med, other["id"])
        old_quote = self.quoted_sale(self.sale(med))
        _, staff_token = self.staff("stock-staff", ["inventory.view", "inventory.change", "stock.adjust"])
        self.assertEqual(self.quality(opening, "hold", "recall", status=403, token=staff_token)["code"], "FORBIDDEN")
        self.app.config["PHASE5_STORE_ID"] = "different-store"
        self.assertEqual(self.quality(opening, "hold", "recall", status=403)["code"], "PILOT_DISABLED")
        self.app.config["PHASE5_STORE_ID"] = self.store_id

        replay_key = uuid4().hex
        held = self.quality(opening, "hold", "recall", key=replay_key)
        self.assertEqual(held["stockInBaseUnits"], 30)
        self.assertEqual(self.quality(opening, "hold", "recall", key=replay_key), held)
        quote_error = self.request("POST", "/sales", old_quote, 409, key=uuid4().hex)
        self.assertEqual(quote_error["code"], "STOCK_CHANGED")
        posted = self.request("POST", "/sales", self.quoted_sale(self.sale(med)), 201, key=uuid4().hex)
        self.assertEqual({line["batchNumber"] for line in posted["lines"]}, {"SECOND"})
        inventory = self.request("GET", f"/medicines/{med}")
        self.assertEqual(inventory["stockInBaseUnits"], 20)
        expiry = self.request("GET", "/expiry?status=held")
        export = self.request("GET", "/reports/expiry/snapshot?status=held")
        self.assertEqual(expiry["items"], export["items"])
        self.assertEqual(expiry["items"][0]["qualityStatus"], "held")
        self.assertEqual(expiry["items"][0]["batchId"], opening["id"])
        detail = self.request("GET", "/reports/inventory?detail=true&inStock=true")
        self.assertEqual([row["batchNumber"] for row in detail["items"]], ["SECOND"])

        review = self.batches(med)[0]
        self.assertEqual(self.quality(review, "release", status=409)["code"], "BATCH_RELEASE_BLOCKED")
        for amount in (-1, 1):
            error = self.request("POST", "/stock/adjustments", {
                "batchId": opening["id"], "quantityChangePacks": amount, "reason": "Fixture",
            }, 409, key=uuid4().hex)
            self.assertEqual(error["code"], "BATCH_QUALITY_BLOCKED")
        order = self.order(med)
        receipt = {"items": [
            self.receipt_line(order, quantity=1, batchNumber="FRESH"),
            self.receipt_line(order, quantity=1, batchNumber="OPEN"),
        ]}
        self.assertEqual(self.request("POST", f"/orders/{order['id']}/receive", receipt, 409,
                                      key=uuid4().hex)["code"], "BATCH_QUALITY_BLOCKED")
        self.assertEqual(len(self.batches(med)), 2)
        self.assertFalse(self.request("GET", f"/orders/{order['id']}")["receipts"])
        self.request("POST", "/stock/adjustments", {
            "batchId": other["id"], "quantityChangePacks": 1, "reason": "Returned by customer",
            "referenceType": "customer_return",
        }, 422, key=uuid4().hex)
        self.request("POST", f"/sales/{posted['id']}/returns", {"items": []}, 404, key=uuid4().hex)

        disposed = self.quality(review, "dispose", key=replay_key + "-dispose")
        self.assertEqual((disposed["qualityStatus"], disposed["stockInBaseUnits"]), ("disposed", 0))
        self.assertEqual(self.quality(review, "dispose", key=replay_key + "-dispose"), disposed)
        self.assertEqual(self.request("GET", "/expiry?status=held")["total"], 0)
        blocked = self.request("POST", f"/orders/{order['id']}/receive", receipt, 409, key=uuid4().hex)
        self.assertEqual(blocked["code"], "BATCH_QUALITY_BLOCKED")
        self.app.config["PHASE5_STORE_ID"] = ""
        self.assertEqual(self.request("GET", f"/medicines/{med}")["stockInBaseUnits"], 20)
        self.app.config["PHASE5_STORE_ID"] = self.store_id
        history = self.request("GET", f"/stock/batches/{opening['id']}/quality")
        self.assertEqual([event["action"] for event in history["items"]], ["dispose", "hold"])
        self.request("GET", f"/stock/batches/{opening['id']}/quality", status=403, token=staff_token)
        moves = self.request("GET", f"/stock/movements?batchId={opening['id']}&movementType=disposal")
        self.assertEqual(moves["total"], 1)
        self.assertEqual((moves["items"][0]["quantityChange"], moves["items"][0]["referenceId"]),
                         (-30, history["items"][0]["id"]))
        self.assertEqual(self.request("GET", f"/sales/{posted['id']}"), posted)
        self.assertEqual(self.request("GET", f"/medicines/{med}")["stockInBaseUnits"], 20)
        audit = self.request("GET", "/settings/admin-audit")
        self.assertNotIn("Fictional verified evidence", json.dumps(audit))
        self.assertEqual(sum(row["action"] == "batch.dispose" for row in audit["items"]), 1)
        self.assertEqual(verify_store(self.database)["schemaVersion"], VERSION)

    def test_sale_and_hold_share_the_writer_lock(self):
        medicine = self.medicine(quantity=2)
        batch = self.batches(medicine)[0]
        quote = self.quoted_sale(self.sale(medicine))
        barrier = Barrier(2)

        def submit(path, body):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                return client.post("/api" + path, json=body, headers={
                    "Authorization": f"Bearer {self.owner_token}", "Idempotency-Key": uuid4().hex,
                }).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            sale = pool.submit(submit, "/sales", quote)
            hold = pool.submit(submit, f"/stock/batches/{batch['id']}/quality",
                               self.quality_payload(batch, "hold", "quality"))
            outcomes = sale.result(timeout=10), hold.result(timeout=10)
        self.assertIn(outcomes, ((201, 409), (409, 201)))
        state = self.batches(medicine)[0]
        self.assertEqual(state["stockInBaseUnits"], 10 if outcomes[0] == 201 else 20)
        if outcomes[1] == 201:
            self.quality(state, "release")
            self.assertEqual(self.batches(medicine)[0]["qualityStatus"], "available")

    def test_reviewed_exact_barcode_disambiguates_same_name_and_pack(self):
        first = self.medicine("CAT-ONE", quantity=2, name="Same fixture name")
        second = self.medicine("CAT-TWO", quantity=2, name="Same fixture name")
        _, staff_token = self.staff("catalogue-staff", ["inventory.view", "inventory.change", "sales.create", "orders.create"])
        payload = {"expectedRevision": None, "strength": "10 mg", "activeIngredient": "Fictional ingredient",
                   "barcode": "001234567890", "pack": {"quantity": 10, "packageUnit": "strip", "baseUnit": "tablet"},
                   "sourceReference": "Fictional verified pack"}
        path = f"/medicines/{first}/identity"
        self.request("PUT", path, payload, 403, token=staff_token)
        approval = self.request("PUT", path, payload)
        self.assertEqual(approval["barcode"], "001234567890")
        self.assertEqual(self.request("PUT", f"/medicines/{second}/identity", payload, 409)["code"], "BARCODE_IN_USE")
        self.assertEqual(self.request("PUT", path, payload, 409)["code"], "IDENTITY_CHANGED")
        self.request("PUT", f"/medicines/{second}/identity", {**payload, "barcode": "OTHER-CODE",
                     "pack": {**payload["pack"], "quantity": 20}}, 422)
        self.request("PUT", f"/medicines/{second}/identity", {**payload, "barcode": "OTHER-CODE", "strength": "20 mg"})
        for catalogue in ("sales", "orders"):
            self.assertEqual(self.request("GET", f"/{catalogue}/catalogue?q=barcode%3Aunknown")["total"], 0)
            exact = self.request("GET", f"/{catalogue}/catalogue?q=001234567890", token=staff_token)
            self.assertEqual([(row["id"], row["strength"], row["packageQuantity"]) for row in exact["items"]],
                             [(first, "10 mg", 10)])
            matches = self.request("GET", f"/{catalogue}/catalogue?q=Same+fixture+name")
            self.assertEqual({row["strength"] for row in matches["items"]}, {"10 mg", "20 mg"})
        self.quality(self.batches(first)[0], "hold", "quality")
        self.assertEqual(self.request("GET", "/sales/catalogue?q=001234567890")["total"], 0)
        unavailable = self.request("GET", "/sales/catalogue?q=001234567890&includeUnavailable=true")
        self.assertEqual(unavailable["items"][0]["id"], first)
        self.assertTrue(unavailable["items"][0]["isOutOfStock"])

    def test_staged_payment_grants_reconcile_due_and_audit(self):
        broad, broad_token = self.staff("broad-staff", ["sales.view", "sales.create", "orders.view", "suppliers.manage"])
        delegate, delegate_token = self.staff("delegate", ["sales.view", "orders.view"])
        all_old, old_token = self.staff("legacy-staff", ["sales.view"])
        with closing(sqlite3.connect(self.database)) as conn, conn:
            conn.execute("UPDATE users SET permissions_json = NULL WHERE id = ?", (all_old["id"],))
        options = self.request("GET", "/users")["permissionOptions"]
        self.assertIn("payments.credit", options)
        self.request("PATCH", f"/users/{delegate['id']}", {
            "permissions": ["sales.view", "orders.view", "payments.credit", "payments.supplier"],
        })
        med = self.medicine(quantity=2)
        credit = {**self.sale(med), "paymentMethod": "Credit", "customerPhone": "555-0102"}
        invoice = self.request("POST", "/sales", self.quoted_sale(credit), 201, key=uuid4().hex)
        order = self.order(med)
        self.request("POST", f"/orders/{order['id']}/receive", {"items": [
            self.receipt_line(order, quantity=6, purchasePrice=75),
        ]}, key=uuid4().hex)
        unpaid = self.request("GET", "/reports/supplier-due")
        self.assertEqual(unpaid["total"], 0)
        approved = self.request("POST", f"/orders/{order['id']}/payable", {
            "basis": "receipts", "amount": 450, "previousApprovalId": None,
            "sourceReference": "Fictional supplier receipt 01",
        }, 201)
        self.assertEqual(approved["payableBalance"], 450)
        p = f"/sales/{invoice['id']}/settlement"
        order_payment = f"/orders/{order['id']}/payment"
        settlement = {"method": "UPI"}
        supplier_payment = {"method": "Card", "payableApprovalId": approved["payableApprovalId"]}
        self.request("POST", p, settlement, 403, token=delegate_token, key=uuid4().hex)
        self.app.config["PHASE5_PAYMENT_POLICY"] = "enforce"
        self.app.config["PHASE5_STORE_ID"] = "wrong-store-id"
        self.request("POST", p, settlement, 403, key=uuid4().hex)
        self.request("POST", p, settlement, 403, token=broad_token, key=uuid4().hex)
        self.app.config["PHASE5_STORE_ID"] = self.store_id
        for token in (broad_token, old_token):
            self.request("POST", p, settlement, 403, token=token, key=uuid4().hex)
            self.request("POST", order_payment, supplier_payment, 403, token=token, key=uuid4().hex)

        due = self.request("GET", "/sales?creditDue=true", token=delegate_token)
        self.assertEqual(due["items"][0]["amountDue"], 112)
        self.assertEqual(due["items"][0]["ageDays"], 0)
        self.assertEqual(self.request("GET", "/reports/credit")["items"][0]["amountDue"], 112)
        report = self.request("GET", "/reports/supplier-due")
        self.assertEqual((report["total"], report["items"][0]["amountDue"], report["summary"]["amountDue"]), (1, 450, 450))
        self.assertEqual(self.request("GET", "/reports/supplier-due/snapshot")["items"], report["items"])
        self.request("GET", "/reports/supplier-due", status=403, token=delegate_token)
        self.request("POST", "/sales", self.sale(med), 403, key=uuid4().hex, token=delegate_token)

        with ThreadPoolExecutor(max_workers=2) as pool:
            key = uuid4().hex
            first, second = [pool.submit(self.request, "POST", p, settlement, token=delegate_token, key=key) for _ in range(2)]
            self.assertEqual(first.result(timeout=10), second.result(timeout=10))
        supplier_result = self.request("POST", order_payment, supplier_payment, token=delegate_token, key=uuid4().hex)
        self.assertEqual(supplier_result["supplierPaymentAmount"], 450)
        self.request("POST", order_payment, supplier_payment, 409, token=delegate_token, key=uuid4().hex)
        self.assertEqual(self.request("GET", "/sales?creditDue=true", token=delegate_token)["total"], 0)
        self.assertEqual(self.request("GET", "/reports/credit")["total"], 0)
        self.assertEqual(self.request("GET", "/reports/supplier-due")["summary"]["amountDue"], 0)
        self.assertEqual(self.request("GET", f"/sales/{invoice['id']}")["issuedAmountPaid"], 0)
        audit = self.request("GET", "/settings/admin-audit")["items"]
        payments = [event for event in audit if event["action"].startswith("payment.")]
        self.assertEqual({event["action"] for event in payments}, {"payment.credit_settled", "payment.supplier_paid"})
        self.assertEqual(len(payments), 2)
        self.assertTrue(all(event["actorId"] == delegate["id"] for event in payments))
        self.assertNotIn("555-0102", json.dumps(payments))


class Phase5MigrationTests(unittest.TestCase):
    def test_v10_upgrade_preserves_posted_rows_and_grants(self):
        with TemporaryDirectory() as folder:
            database = Path(folder) / "existing.sqlite3"
            with closing(sqlite3.connect(database)) as conn, conn:
                conn.executescript(SCHEMA.read_text())
                for script in MIGRATIONS[:10]:
                    conn.executescript((DIRECTORY / script).read_text())
                conn.execute("PRAGMA user_version = 10")
                conn.execute("""
                    INSERT INTO users(id,full_name,email,password_hash,role,permissions_json)
                    VALUES (5,'Fixture','fixture@example.test','unused','staff','["sales.view"]')
                """)
                conn.execute("""
                    INSERT INTO sales(id,invoice_number,sale_date,payment_method,payment_status,
                                      subtotal,total_amount,amount_paid,created_by_user_id,issued_amount_paid)
                    VALUES (7,'ORIGINAL-7','2026-01-01','Credit','paid',120,120,120,5,0)
                """)
            migrate(database)
            migrate(database)
            self.assertEqual(verify_store(database)["schemaVersion"], VERSION)
            with closing(sqlite3.connect(database)) as conn:
                self.assertEqual(conn.execute("SELECT id,permissions_json FROM users").fetchone(), (5, '["sales.view"]'))
                self.assertEqual(conn.execute("SELECT id,invoice_number,total_amount,amount_paid,issued_amount_paid FROM sales").fetchone(),
                                 (7, "ORIGINAL-7", 120, 120, 0))
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM batch_quality_events").fetchone()[0], 0)
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM medicine_identities").fetchone()[0], 0)
