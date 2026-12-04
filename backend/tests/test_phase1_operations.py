"""Disposable-store checks for auth limits, sessions, and recovery operations."""
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from itsdangerous import URLSafeTimedSerializer
from werkzeug.security import generate_password_hash

from app import create_app
from database.initialize import SCHEMA, initialize
from database.migrations import DIRECTORY, MIGRATIONS, VERSION, migrate
from database.store_operations import migration_preflight, transfer_store, verify_store
from functions.auth_functions import create_user
from functions.auth_limits import POLICIES


PASSWORD = "fixture-owner-password"
EMAIL = "owner@example.test"


class AccessTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "store.sqlite3"
        initialize(self.path, None)
        self.app = create_app({
            "TESTING": True, "DATABASE": str(self.path), "SECRET_KEY": "fixture-key",
            "AUTH_IDLE_SECONDS": 60, "AUTH_TOKEN_MAX_AGE_SECONDS": 180,
        })
        with self.app.app_context():
            create_user("Fixture owner", EMAIL, generate_password_hash(PASSWORD), None)

    def login(self, email=EMAIL, **options):
        return self.app.test_client().post("/api/auth/login", json={"email": email, "password": PASSWORD}, **options)

    def session(self):
        return {"Authorization": "Bearer " + self.login().get_json()["data"]["accessToken"]}

    def test_logout_revokes_shared_token_other_device_survives_restart_then_idle_expiry(self):
        with patch("time.time", return_value=1200):
            one, two = self.session(), self.session()
            self.assertNotEqual(one, two)
            self.assertEqual(self.app.test_client().post("/api/auth/logout", headers=one).status_code, 200)
        self.app = create_app(self.app.config)
        with patch("time.time", return_value=1240):
            self.assertEqual(self.app.test_client().get("/api/auth/me", headers=one).status_code, 401)
            self.assertEqual(self.app.test_client().get("/api/settings", headers=two).status_code, 200)
        with patch("time.time", return_value=1280):
            self.assertEqual(self.app.test_client().get("/api/auth/me", headers=two).status_code, 200)
        with patch("time.time", return_value=1300):
            self.assertEqual(self.app.test_client().get("/api/auth/me", headers=two).status_code, 401)

        with patch("time.time", return_value=1400):
            third = self.session()
            legacy = URLSafeTimedSerializer(self.app.secret_key, salt="pharmasense-access-v1").dumps(
                {"user_id": 1, "purpose": "access", "version": 0}
            )
            self.assertEqual(self.app.test_client().get(
                "/api/auth/me", headers={"Authorization": f"Bearer {legacy}"},
            ).get_json()["error"]["code"], "SESSION_REVOKED")
        for now in (1450, 1500, 1550):
            with patch("time.time", return_value=now):
                self.assertEqual(self.app.test_client().get("/api/settings", headers=third).status_code, 200)
        with patch("time.time", return_value=1580):
            self.assertEqual(self.app.test_client().get("/api/auth/me", headers=third).status_code, 401)

    def test_login_budgets_bound_source_account_store_and_validate_forwarding(self):
        policies = {"login": (60, 2, 3, 5)}
        with patch.dict(POLICIES, policies), patch("time.time", return_value=1201):
            self.app.config["TRUSTED_PROXIES"] = frozenset()
            for i in range(3):
                denied = self.login(f"unknown{i}@example.test", headers={"X-Forwarded-For": f"198.51.100.{i}"})
                self.assertEqual(denied.status_code, 401)
            denied = self.login(headers={"X-Forwarded-For": "203.0.113.20"})
            self.assertEqual((denied.status_code, denied.headers["Retry-After"]), (429, "59"))
            for source in ("192.0.2.1", "192.0.2.2"):
                self.assertEqual(self.login(environ_overrides={"REMOTE_ADDR": source}).status_code, 200)
            self.assertEqual(self.login(environ_overrides={"REMOTE_ADDR": "192.0.2.3"}).status_code, 429)
            with closing(sqlite3.connect(self.path)) as conn:
                self.assertLessEqual(conn.execute("SELECT COUNT(*) FROM auth_rate_limits").fetchone()[0], 11)
                self.assertNotIn(EMAIL, str(conn.execute("SELECT * FROM auth_rate_limits").fetchall()))
        self.app = create_app({**self.app.config, "TRUSTED_PROXIES": ("127.0.0.1",)})
        with patch.dict(POLICIES, {"login": (60, 2, 1, 10)}), patch("time.time", return_value=1260):
            self.assertEqual(self.login(headers={"X-Forwarded-For": "203.0.113.20"}).status_code, 200)
            self.assertEqual(self.login("absent@example.test", headers={"X-Forwarded-For": "203.0.113.20"}).status_code, 429)
            self.assertEqual(self.login(headers={"X-Forwarded-For": "203.0.113.21"}).status_code, 200)
            self.assertEqual(self.login("absent@example.test", headers={"X-Forwarded-For": "192.0.2.1, 192.0.2.2"}).status_code, 401)
            self.assertEqual(self.login("other@example.test", headers={"X-Forwarded-For": "bad"}).status_code, 429)
            self.assertEqual(self.app.test_client().get(
                "/api/auth/setup", headers={"X-Forwarded-For": "203.0.113.20"},
            ).get_json()["data"]["setupAvailable"], False)

    def test_oversized_login_is_rejected_before_using_auth_budgets(self):
        response = self.app.test_client().post("/api/auth/login", json={"email": EMAIL, "password": "x" * (512 * 1024)})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.get_json()["error"]["code"], "REQUEST_TOO_LARGE")
        with closing(sqlite3.connect(self.path)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM auth_rate_limits").fetchone()[0], 0)

    def test_recovery_budgets_survive_failed_delivery_expiry_and_consumption(self):
        send_url = "/api/auth/password-reset/request"
        confirm_url = "/api/auth/password-reset/confirm"
        with patch("email_service.send_password_reset_otp", side_effect=RuntimeError("private SMTP detail")) as mail:
            with patch("time.time", return_value=1259), self.assertLogs(self.app.logger, level="WARNING") as logged:
                issued = self.app.test_client().post(send_url, json={"email": EMAIL})
            self.assertNotIn("private SMTP detail", str(logged.output))
            self.app = create_app(self.app.config)
            with patch("time.time", return_value=1260):
                retry = self.app.test_client().post(send_url, json={"email": EMAIL})
            self.assertEqual(issued.get_json(), retry.get_json())
            self.assertEqual(mail.call_count, 1)
        with patch("email_service.send_password_reset_otp") as mail, patch("time.time", return_value=1319):
            self.app.test_client().post(send_url, json={"email": EMAIL})
            otp = mail.call_args.args[1]
            wrong = "000000" if otp != "000000" else "000001"
            with patch("functions.auth_functions.generate_password_hash", side_effect=AssertionError("hash before proof")):
                bad = self.app.test_client().post(confirm_url, json={"email": EMAIL, "otp": wrong, "newPassword": PASSWORD})
                self.assertEqual(bad.status_code, 400)
            self.assertEqual(self.app.test_client().post(confirm_url, json={
                "email": EMAIL, "otp": otp, "newPassword": "updated-fixture-pass",
            }).status_code, 200)
            self.app.test_client().post(send_url, json={"email": EMAIL})
            self.assertEqual(mail.call_count, 1)

        # Confirm and expire a second code, then exhaust the shared account budget
        # independently of the existence of a password_reset_otps row.
        with patch("email_service.send_password_reset_otp") as mail:
            with patch("time.time", return_value=1380):
                self.app.test_client().post(send_url, json={"email": EMAIL})
                expired_code = mail.call_args.args[1]
            with patch("time.time", return_value=1680):
                expired = self.app.test_client().post(confirm_url, json={
                    "email": EMAIL, "otp": expired_code, "newPassword": PASSWORD,
                })
                self.assertEqual(expired.get_json()["error"]["code"], "INVALID_OTP")
                self.app.test_client().post(send_url, json={"email": EMAIL})
                self.assertEqual(mail.call_count, 2)
            with patch("time.time", return_value=1740):
                self.app.test_client().post(send_url, json={"email": EMAIL})
                self.assertEqual(mail.call_count, 2)
            with patch("time.time", return_value=1800):
                self.app.test_client().post(send_url, json={"email": EMAIL})
                self.assertEqual(mail.call_count, 3)


class RecoveryTests(unittest.TestCase):
    def test_v4_preflight_backup_restore_and_upgrade_keep_posted_values_and_grants(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            source, backup, restored = (root / name for name in ("v4", "backup", "restored"))
            with closing(sqlite3.connect(source)) as conn, conn:
                conn.executescript(SCHEMA.read_text())
                for script in MIGRATIONS[:4]:
                    conn.executescript((DIRECTORY / script).read_text())
                conn.execute("PRAGMA user_version=4")
                password = generate_password_hash(PASSWORD)
                conn.execute("INSERT INTO users(id, full_name, email, password_hash, role) VALUES (3,'Legacy',?,?,'staff')",
                             (EMAIL, password))
                conn.execute("""INSERT INTO users(id, full_name, email, password_hash, role, permissions_json)
                             VALUES (4,'Explicit','a@example.test',?,'staff','["sales.view"]')""", (password,))
                conn.execute("INSERT INTO suppliers(id, supplier_code, name) VALUES (10,'FIX','Supplier')")
                conn.execute("""INSERT INTO purchase_orders (id, order_number, supplier_id, order_date,
                             status, total_amount, amount_paid) VALUES (12,'PO-HIST',10,'2026-01-01','received',180,180)""")
                conn.execute("INSERT INTO supplier_payments (order_id, amount, method, user_id) VALUES (12,180,'Cash',3)")
                conn.execute("""INSERT INTO medicines (id, sku, name, unit, selling_price, is_active)
                             VALUES (13,'SKU','Archived','strip',50,0)""")
                conn.execute("""INSERT INTO medicine_batches (medicine_id, batch_number, expiry_date, quantity_on_hand, stock_in_base_units)
                             VALUES (13,'OLD','2000-01-01',1,1)""")
            preflight = migration_preflight(source)
            self.assertEqual(preflight["archivedDependencies"][0]["id"], 13)
            self.assertEqual([row["grantMode"] for row in preflight["staffGrants"]], ["legacy-full", "explicit"])
            self.assertEqual(preflight["orderReconciliation"][0]["posted_payment"], 180)
            metadata = transfer_store(source, backup)
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                transfer_store(backup, restored, checksum="0" * 64)
            self.assertFalse(restored.exists())
            transfer_store(backup, restored, checksum=metadata["sha256"])
            migrate(restored)
            migrate(restored)
            self.assertEqual(verify_store(source)["schemaVersion"], 4)
            self.assertEqual(verify_store(backup)["schemaVersion"], 4)
            self.assertEqual(verify_store(restored)["schemaVersion"], VERSION)
            with closing(sqlite3.connect(restored)) as conn:
                self.assertEqual(conn.execute("SELECT id, permissions_json FROM users ORDER BY id").fetchall(),
                                 [(3, None), (4, '["sales.view"]')])
                self.assertEqual(conn.execute("""
                    SELECT id, order_number, total_amount, amount_paid FROM purchase_orders
                """).fetchone(), (12, "PO-HIST", 180, 180))
                self.assertEqual(conn.execute("SELECT order_id, amount FROM supplier_payments").fetchone(), (12, 180))
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM order_payable_approvals").fetchone()[0], 0)

    def test_current_store_backup_pins_identity_and_restored_tokens_cannot_return(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            source, backup, restored = (root / name for name in ("source", "backup", "restored"))
            initialize(source, None)
            config = {"TESTING": True, "SECRET_KEY": "fixture-key", "DATABASE": str(source)}
            app = create_app(config)
            with app.app_context():
                create_user("Fixture owner", EMAIL, generate_password_hash(PASSWORD), None)
            login = app.test_client().post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
            auth = {"Authorization": f"Bearer {login.get_json()['data']['accessToken']}"}
            with closing(sqlite3.connect(source)) as conn:
                conn.execute("PRAGMA journal_mode=WAL")
                with conn:
                    conn.execute("UPDATE users SET phone='5550100'")
                metadata = transfer_store(source, backup)
            with self.assertRaisesRegex(ValueError, "identity"):
                transfer_store(backup, restored, checksum=metadata["sha256"], expected_id="wrong-store")
            transfer_store(backup, restored, checksum=metadata["sha256"], expected_id=metadata["storeId"])
            with self.assertRaises(FileExistsError):
                transfer_store(backup, restored, checksum=metadata["sha256"], expected_id=metadata["storeId"])
            recovered = create_app({**config, "DATABASE": str(restored), "EXPECTED_STORE_ID": metadata["storeId"]}).test_client()
            self.assertEqual(recovered.get("/api/health").status_code, 200)
            self.assertEqual(recovered.get("/api/auth/me", headers=auth).status_code, 401)
            self.assertEqual(app.test_client().get("/api/auth/me", headers=auth).status_code, 200)
            again = recovered.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
            self.assertEqual(again.get_json()["data"]["user"]["phone"], "5550100")
            wrong = create_app({**config, "EXPECTED_STORE_ID": "wrong"}).test_client()
            self.assertEqual(wrong.get("/api/health").status_code, 503)
            no_key = create_app({**config, "TESTING": False, "SECRET_KEY": None}).test_client()
            self.assertEqual(no_key.get("/api/health").status_code, 503)
