"""Exercise hosted registration and tenant isolation through public API routes."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import sqlite3
import shutil
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
from unittest.mock import patch

from werkzeug.security import generate_password_hash

from app import create_app
from database.initialize import initialize
from database.shop_registry import adopt_shop, initialize_registry
from functions.auth_functions import create_user


PASSWORD = "demo-shops-test-only"
EXISTING = "altaf@example.test"
FIRST = "first@example.test"
SECOND = "second@example.test"


class ShopsTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.original = home / "existing.sqlite3"
        self.registry = home / "directory.sqlite3"
        self.shop_files = home / "shops"
        self.shop_files.mkdir()
        initialize(self.original, None)
        config = {"TESTING": True, "SECRET_KEY": "shop-fixture-only-signing-key", "DATABASE": str(self.original)}
        original_app = create_app(config)
        with original_app.app_context():
            create_user("Altaf", EXISTING, generate_password_hash(PASSWORD), None)
        self.legacy_token = original_app.test_client().post(
            "/api/auth/login", json={"email": EXISTING, "password": PASSWORD}
        ).get_json()["data"]["accessToken"]
        initialize_registry(self.registry)
        self.original_id = adopt_shop(self.registry, self.original)
        self.app = create_app({
            **config, "SHOP_REGISTRY": str(self.registry), "SHOP_DATABASE_DIR": str(self.shop_files),
            "SHOP_SIGNUP_ENABLED": True,
        })

    def request(self, method, path, status=200, *, data=None, token=None, headers=None):
        headers = {**(headers or {}), **({"Authorization": f"Bearer {token}"} if token else {})}
        with self.app.test_client() as client:
            response = client.open("/api" + path, method=method, json=data, headers=headers)
        self.assertEqual(response.status_code, status, response.get_json())
        return response.get_json()["data" if status < 400 else "error"]

    def login(self, email, password=PASSWORD, status=200):
        return self.request("POST", "/auth/login", status, data={"email": email, "password": password})

    def start_signup(self, email, name):
        with patch("email_service.send_otp") as delivery:
            challenge = self.request("POST", "/auth/register", 202,
                data={"email": email, "shopName": name, "fullName": name + " Owner", "password": PASSWORD})
            return {"challengeId": challenge["challengeId"], "otp": delivery.call_args.args[1]}

    def signup(self, email, name):
        proof = self.start_signup(email, name)
        self.request("POST", "/auth/register/confirm", 201, data=proof)
        self.request("POST", "/auth/register/confirm", data=proof)
        return self.login(email)

    def add_medicine(self, token, name, quantity):
        tomorrow = (date.today() + timedelta(days=10)).isoformat()
        return self.request("POST", "/medicines", 201, token=token, data={
            "name": name, "sku": "SAME-SKU", "unit": "strip", "packageUnit": "strip", "baseUnit": "tablet",
            "packageQuantity": 10, "sellingPrice": 15, "gstRate": 5, "minimumStock": 1,
            "initialBatch": {
                "batchNumber": "SAME-BATCH", "expiryDate": tomorrow,
                "quantityOnHand": quantity, "stockInBaseUnits": quantity * 10,
            },
        })["id"]

    def add_staff(self, token, email, name):
        with patch("email_service.send_otp") as delivery:
            challenge = self.request("POST", "/users", 202, token=token, data={
                "fullName": name, "email": email, "phone": "5550100", "password": PASSWORD,
                "permissions": ["inventory.view", "reports.view"],
            })
            proof = {"challengeId": challenge["challengeId"], "otp": delivery.call_args.args[1]}
        return self.request("POST", "/users/confirm", 201, token=token, data=proof)["id"]

    def test_shop_and_staff_isolation_with_overlapping_ids(self):
        self.request("GET", "/auth/me", 401, token=self.legacy_token)
        altaf = self.login(EXISTING)
        first = self.signup(FIRST, "First Pharmacy")
        second = self.signup(SECOND, "Second Pharmacy")
        self.assertEqual(altaf["user"]["storeId"], self.original_id)
        self.assertEqual(first["user"]["storeName"], "First Pharmacy")
        self.assertEqual({entry["user"]["id"] for entry in (altaf, first, second)}, {1})
        self.assertEqual(len({entry["user"]["storeId"] for entry in (altaf, first, second)}), 3)
        first_token, second_token = first["accessToken"], second["accessToken"]
        for token in (first_token, second_token):
            self.assertEqual(self.request("GET", "/medicines", token=token)["total"], 0)
        self.assertEqual(self.add_medicine(altaf["accessToken"], "Altaf only", 7), 1)
        first_id = self.add_medicine(first_token, "Lemon first", 3)
        second_id = self.add_medicine(second_token, "Mint second", 5)
        self.assertEqual(first_id, second_id)
        spoof = {"X-Shop-ID": second["user"]["storeId"]}
        own = self.request("GET", f"/medicines/{second_id}?shopId={second['user']['storeId']}",
                           token=first_token, headers=spoof)
        self.assertEqual(own["name"], "Lemon first")
        self.assertEqual(self.request("GET", "/search?q=Mint", token=first_token)["items"], [])
        batch = self.request("GET", f"/medicines/{first_id}/batches", token=first_token)["items"][0]
        self.assertEqual((batch["batchNumber"], batch["quantityOnHand"]), ("SAME-BATCH", 3))
        self.request("PUT", "/settings", token=first_token, headers=spoof, data={"storeName": "Renamed First"})
        self.assertEqual(self.request("GET", "/settings", token=second_token)["storeName"], "Second Pharmacy")
        export = self.request("GET", "/reports/inventory/snapshot", token=first_token)
        self.assertEqual([row["name"] for row in export["items"]], ["Lemon first"])

        first_staff = "staff-first@example.test"
        second_staff = "staff-second@example.test"
        first_staff_id = self.add_staff(first_token, first_staff, "First Clerk")
        second_staff_id = self.add_staff(second_token, second_staff, "Second Clerk")
        self.assertEqual(first_staff_id, second_staff_id)
        for login, name in ((first_staff, "Lemon first"), (second_staff, "Mint second")):
            token = self.login(login)["accessToken"]
            self.assertEqual(self.request("GET", "/medicines", token=token)["items"][0]["name"], name)
            self.request("GET", "/users", 403, token=token)
        self.request("PATCH", f"/users/{first_staff_id}", 409, token=first_token, data={"email": SECOND.upper()})
        self.assertEqual(self.login(first_staff)["user"]["id"], first_staff_id)
        new_email = "renamed-staff@example.test"
        self.request("PATCH", f"/users/{first_staff_id}", token=first_token, data={"email": new_email})
        self.login(first_staff, status=401)
        self.assertEqual(self.login(new_email)["user"]["storeId"], first["user"]["storeId"])
        self.assertEqual({row["email"] for row in self.request("GET", "/users", token=second_token)["items"]},
                         {SECOND, second_staff})

        body = {"items": [{"medicineId": first_id, "quantity": 1}]}
        quote = self.request("POST", "/sales/preview", token=first_token, data=body)
        invoice = self.request("POST", "/sales", 201, token=first_token, headers={"Idempotency-Key": "fixture-sale-first"},
                               data={**body, "quoteId": quote["quoteId"], "paymentMethod": "Cash"})
        self.request("GET", f"/sales/{invoice['id']}", 404, token=second_token)
        self.assertEqual(self.request("GET", f"/medicines/{second_id}/batches", token=second_token)["items"][0]
                         ["quantityOnHand"], 5)

    def test_signup_retry_duplicate_account_recovery_and_pausing(self):
        proof = self.start_signup(FIRST, "First Pharmacy")
        self.login(FIRST, status=401)
        wrong = "000001" if proof["otp"] == "000000" else "000000"
        self.request("POST", "/auth/register/confirm", 400, data={**proof, "otp": wrong})
        gate = Barrier(2)

        def finish():
            gate.wait()
            with self.app.test_client() as client:
                return client.post("/api/auth/register/confirm", json=proof).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            tasks = [pool.submit(finish) for _ in range(2)]
            self.assertEqual(sorted(task.result() for task in tasks), [200, 201])
        self.assertEqual(len(list(self.shop_files.glob("*.sqlite3"))), 1)
        with patch("email_service.send_otp") as delivery:
            self.request("POST", "/auth/register", 202, data={
                "shopName": "Duplicate", "fullName": "Duplicate", "email": EXISTING.upper(), "password": PASSWORD,
            })
            delivery.assert_not_called()

        with patch("email_service.send_password_reset_otp") as delivery:
            self.request("POST", "/auth/password-reset/request", data={"email": FIRST})
            self.assertEqual(delivery.call_args.args[0], FIRST)
            self.request("POST", "/auth/password-reset/confirm", data={
                "email": FIRST, "otp": delivery.call_args.args[1], "newPassword": "new-fixture-password",
            })
        self.login(FIRST, status=401)
        first = self.login(FIRST, password="new-fixture-password")
        self.login(EXISTING)
        self.app.config["SHOP_SIGNUP_ENABLED"] = False
        self.request("POST", "/auth/register", 403, data={})
        self.assertFalse(self.request("GET", "/auth/setup")["registrationAvailable"])
        self.assertEqual(self.request("GET", "/auth/me", token=first["accessToken"])["storeName"], "First Pharmacy")

    def test_wrong_database_and_missing_database_fail_closed(self):
        first = self.signup(FIRST, "First Pharmacy")
        shop_id = first["user"]["storeId"]
        with closing(sqlite3.connect(self.registry)) as registry, registry:
            registry.execute("UPDATE shops SET database_path = ? WHERE id = ?",
                             (str(self.original.with_name("missing.sqlite3")), shop_id))
        self.request("GET", "/medicines", 503, token=first["accessToken"])
        wrong_shop = self.original.with_name("wrong-shop.sqlite3")
        shutil.copyfile(self.original, wrong_shop)
        with closing(sqlite3.connect(self.registry)) as registry, registry:
            registry.execute("UPDATE shops SET database_path = ? WHERE id = ?", (str(wrong_shop), shop_id))
        self.request("GET", "/users", 503, token=first["accessToken"])
