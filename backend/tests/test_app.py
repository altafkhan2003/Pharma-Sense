"""Route-shell tests. These do not pretend the database functions are complete."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import hashlib
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch
from app import create_app
from database.initialize import BUNDLED_CATALOGUE
from manage import initialize


class PharmaSenseRouteShellTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.app = create_app({
            "TESTING": True,
            "SECRET_KEY": "test-only-secret",
            "DATABASE": str(Path(self.tmp.name) / "store.sqlite3"),
            "CORS_ORIGINS": ["http://localhost:5173"],
        })
        self.client = self.app.test_client()

    def tearDown(self):
        self.tmp.cleanup()

    def test_health_validates_path_and_schema_without_creating_files(self):
        path = Path(self.app.config["DATABASE"])
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 503)
        self.assertFalse(response.get_json()["data"]["databaseFilePresent"])
        response = self.client.post("/api/auth/login", json={"email": "owner@example.test", "password": "password"})
        self.assertEqual(response.status_code, 503)
        self.assertFalse(path.exists())
        invalid = path.with_name("invalid.sqlite3")
        invalid.write_text("invalid")
        self.app.config["DATABASE"] = str(invalid)
        self.assertEqual(self.client.get("/api/health").status_code, 503)
        self.app.config["DATABASE"] = str(path)
        initialize(path, None)
        ready = self.client.get("/api/health")
        self.assertEqual(ready.status_code, 200)
        self.assertEqual(ready.get_json()["data"]["dataLayer"], "ready")
        original = path.read_bytes()
        path.chmod(0o400)
        try:
            if not os.access(path, os.W_OK):
                self.assertEqual(self.client.get("/api/health").status_code, 503)
        finally:
            path.chmod(0o600)
        self.assertEqual(path.read_bytes(), original)

    def test_fresh_store_imports_catalogue_and_accepts_exactly_one_owner(self):
        path = Path(self.app.config["DATABASE"])
        self.app.config["AUTO_INITIALIZE_DATABASE"] = True
        self.assertEqual(self.client.get("/api/auth/setup").status_code, 503)
        self.assertFalse(path.exists())
        initialize(path, BUNDLED_CATALOGUE)
        status = self.client.get("/api/auth/setup")
        self.assertTrue(status.get_json()["data"]["setupRequired"])
        self.assertIn("no-store", status.headers["Cache-Control"])
        with closing(sqlite3.connect(path)) as connection:
            self.assertEqual(connection.execute("SELECT count(*) FROM medicines").fetchone()[0], 1311)
            for table in ("medicine_batches", "users", "stock_movements", "sales"):
                self.assertEqual(connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0)

        owner = {"fullName": "Pharmacy Admin", "email": "first@example.test", "password": "setup-only-password"}
        self.assertEqual(self.client.post("/api/auth/setup", json={**owner, "password": "123"}).status_code, 422)
        for headers in ({"Origin": "https://example.test"}, {"Host": "example.test"}):
            self.assertEqual(self.client.post("/api/auth/setup", json=owner, headers=headers).status_code, 403)
        remote = self.client.post("/api/auth/setup", json=owner, environ_base={"REMOTE_ADDR": "192.0.2.10"})
        self.assertEqual(remote.status_code, 403)
        with patch("email_service.send_otp") as deliver:
            response = self.client.post("/api/auth/setup", json=owner)
        self.assertEqual(response.status_code, 202)
        self.assertTrue(self.client.get("/api/auth/setup").get_json()["data"]["setupRequired"])
        confirmation = {"challengeId": response.get_json()["data"]["challengeId"], "otp": deliver.call_args.args[1]}
        self.assertEqual(self.client.post("/api/auth/setup/confirm", json=confirmation).status_code, 201)
        self.assertEqual(self.client.post("/api/auth/setup/confirm", json=confirmation).status_code, 409)
        self.assertFalse(self.client.get("/api/auth/setup").get_json()["data"]["setupRequired"])

        reopened = create_app(self.app.config).test_client()
        second = reopened.post("/api/auth/setup", json={**owner, "email": "second@example.test"})
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.get_json()["error"]["code"], "SETUP_COMPLETE")
        login = reopened.post("/api/auth/login", json={"email": owner["email"], "password": owner["password"]})
        self.assertEqual(login.get_json()["data"]["user"]["role"], "owner")
        with closing(sqlite3.connect(path)) as connection:
            self.assertEqual(connection.execute("SELECT count(*) FROM users").fetchone()[0], 1)
            self.assertEqual(connection.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_hosted_owner_setup_requires_the_configured_email(self):
        initialize(Path(self.app.config["DATABASE"]), None)
        profile = {"fullName": "Owner", "email": "owner@example.test", "password": "test-only-password"}
        with patch("email_service.send_otp") as deliver:
            local = self.client.post("/api/auth/setup", json={**profile, "email": "other@example.test"})
            local_code = deliver.call_args.args[1]
            self.app.config["HOSTED_OWNER_SETUP_EMAIL"] = profile["email"]
            public_client = self.app.test_client()
            access = {"base_url": "https://pharmasense.example.test", "environ_base": {"REMOTE_ADDR": "192.0.2.10"}}
            self.assertTrue(public_client.get("/api/auth/setup", **access).json["data"]["setupAvailable"])
            blocked = public_client.post("/api/auth/setup", json={**profile, "email": "other@example.test"}, **access)
            self.assertEqual(blocked.status_code, 403)
            wrong = {"challengeId": local.json["data"]["challengeId"], "otp": local_code}
            self.assertEqual(public_client.post("/api/auth/setup/confirm", json=wrong, **access).status_code, 400)
            deliver.assert_called_once()
            allowed = public_client.post("/api/auth/setup", json=profile, **access)
            self.assertEqual(allowed.status_code, 202)
            self.assertEqual(deliver.call_args.args[0], profile["email"])
            proof = {"challengeId": allowed.json["data"]["challengeId"], "otp": deliver.call_args.args[1]}
        self.assertEqual(public_client.post("/api/auth/setup/confirm", json=proof, **access).status_code, 201)
        self.assertFalse(public_client.get("/api/auth/setup", **access).json["data"]["setupRequired"])

    def test_hosted_setup_code_protects_both_steps_and_works_once(self):
        initialize(Path(self.app.config["DATABASE"]), None)
        code = "example-only-setup-code"
        self.app.config["HOSTED_OWNER_SETUP_CODE_HASH"] = hashlib.sha256(code.encode()).hexdigest()
        access = {"base_url": "https://pharmasense.example.test", "environ_base": {"REMOTE_ADDR": "192.0.2.10"}}
        profile = {"fullName": "Owner", "email": "any-owner@example.test", "password": "test-only-password"}
        status = self.client.get("/api/auth/setup", **access).json["data"]
        self.assertTrue(status["setupAvailable"] and status["setupCodeRequired"])
        with patch("email_service.send_otp") as deliver:
            denied = self.client.post("/api/auth/setup", json={**profile, "setupCode": "wrong"}, **access)
            self.assertEqual(denied.status_code, 403)
            deliver.assert_not_called()
            issued = self.client.post("/api/auth/setup", json={**profile, "setupCode": code}, **access)
            self.assertEqual(issued.status_code, 202)
            self.assertEqual(deliver.call_args.args[0], profile["email"])
            proof = {"challengeId": issued.json["data"]["challengeId"], "otp": deliver.call_args.args[1]}
        self.assertEqual(self.client.post("/api/auth/setup/confirm", json=proof, **access).status_code, 403)
        proof["setupCode"] = code
        self.assertEqual(self.client.post("/api/auth/setup/confirm", json=proof, **access).status_code, 201)
        self.assertEqual(self.client.post("/api/auth/setup/confirm", json=proof, **access).status_code, 409)
        self.assertEqual(self.client.post("/api/auth/setup", json={**profile, "setupCode": code}, **access).status_code, 409)

    def test_concurrent_first_run_requests_create_one_owner(self):
        initialize(Path(self.app.config["DATABASE"]), None)
        barrier = Barrier(2)
        confirmations = []
        for number in (1, 2):
            with patch("email_service.send_otp") as deliver:
                response = self.client.post("/api/auth/setup", json={
                    "fullName": f"Admin {number}", "email": f"admin{number}@example.test",
                    "password": "setup-only-password",
                })
            self.assertEqual(response.status_code, 202)
            confirmations.append({"challengeId": response.get_json()["data"]["challengeId"], "otp": deliver.call_args.args[1]})

        def submit(confirmation):
            with self.app.test_client() as client:
                barrier.wait(timeout=5)
                return client.post("/api/auth/setup/confirm", json=confirmation).status_code

        with ThreadPoolExecutor(max_workers=2) as executor:
            self.assertEqual(sorted(executor.map(submit, confirmations)), [201, 409])

    def test_verification_delivery_failure_cooldown_expiry_and_attempt_limit(self):
        initialize(Path(self.app.config["DATABASE"]), None)
        owner = {"fullName": "Owner", "email": "owner@example.test", "password": "setup-only-password"}
        with patch("routes.verification.time.time", return_value=1000):
            with patch("email_service.send_otp", side_effect=RuntimeError("SMTP unavailable")):
                failed = self.client.post("/api/auth/setup", json=owner)
            self.assertEqual(failed.status_code, 503)
            self.assertNotIn("challengeId", failed.get_json())
            self.assertEqual(self.client.post("/api/auth/setup", json=owner).status_code, 429)
        with patch("routes.verification.time.time", return_value=1060), patch("email_service.send_otp") as send:
            result = self.client.post("/api/auth/setup", json=owner)
        self.assertEqual(result.status_code, 202)
        confirmation = {"challengeId": result.get_json()["data"]["challengeId"], "otp": send.call_args.args[1]}
        with patch("routes.verification.time.time", return_value=1360):
            expired = self.client.post("/api/auth/setup/confirm", json=confirmation)
            self.assertEqual(expired.get_json()["error"]["code"], "OTP_EXPIRED")
        with patch("routes.verification.time.time", return_value=1400), patch("email_service.send_otp") as send:
            result = self.client.post("/api/auth/setup", json=owner)
            correct = send.call_args.args[1]
            body = {"challengeId": result.get_json()["data"]["challengeId"], "otp": "000000" if correct != "000000" else "999999"}
            for _ in range(4):
                self.assertEqual(self.client.post("/api/auth/setup/confirm", json=body).status_code, 400)
            self.assertEqual(self.client.post("/api/auth/setup/confirm", json=body).status_code, 429)
            self.assertEqual(self.client.post("/api/auth/setup/confirm", json={**body, "otp": correct}).status_code, 429)
        self.assertTrue(self.client.get("/api/auth/setup").get_json()["data"]["setupRequired"])

    def test_unknown_route_has_json_error(self):
        response = self.client.get("/api/does-not-exist")
        self.assertEqual(response.status_code, 404)
        self.assertFalse(response.get_json()["success"])

    def test_protected_route_requires_token(self):
        response = self.client.get("/api/medicines")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.get_json()["error"]["code"], "AUTH_REQUIRED")

    def test_login_validates_json(self):
        response = self.client.post("/api/auth/login", json={"email": "", "password": ""})
        self.assertEqual(response.status_code, 422)
        self.assertFalse(response.get_json()["success"])


if __name__ == "__main__":
    unittest.main()
