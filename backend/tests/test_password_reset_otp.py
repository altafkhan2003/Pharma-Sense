"""Gmail password-reset OTP route tests using a temporary SQLite database."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3
import unittest
from unittest.mock import patch

from app import create_app
from functions.auth_functions import create_user, update_user
from manage import initialize
from werkzeug.security import generate_password_hash


class PasswordResetOtpTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.database = Path(self.temp.name) / "store.sqlite3"
        initialize(self.database, None)
        self.app = create_app({
            "TESTING": True,
            "SECRET_KEY": "otp-test-secret-key",
            "DATABASE": str(self.database),
        })
        self.client = self.app.test_client()
        with self.app.app_context():
            create_user(
                "OTP Test Owner",
                "owner@gmail.com",
                generate_password_hash("old-password-123"),
                None,
            )

    @patch("routes.auth.email_service.send_password_reset_otp")
    def test_code_is_sent_then_consumed_once_to_reset_password(self, send_email):
        session = self.client.post(
            "/api/auth/login", json={"email": "owner@gmail.com", "password": "old-password-123"}
        )
        self.assertEqual(session.status_code, 200)
        old_token = session.get_json()["data"]["accessToken"]
        requested = self.client.post(
            "/api/auth/password-reset/request",
            json={"email": "owner@gmail.com"},
        )
        self.assertEqual(requested.status_code, 200, requested.get_json())
        send_email.assert_called_once()
        recipient, otp = send_email.call_args.args
        self.assertEqual(recipient, "owner@gmail.com")
        self.assertRegex(otp, r"^\d{6}$")

        with closing(sqlite3.connect(self.database)) as connection:
            stored_hash = connection.execute(
                "SELECT otp_hash FROM password_reset_otps WHERE email = ?",
                (recipient,),
            ).fetchone()[0]
        self.assertNotEqual(stored_hash, otp)

        wrong_code = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"email": recipient, "otp": "000000" if otp != "000000" else "000001",
                  "newPassword": "new-password-456"},
        )
        self.assertEqual(wrong_code.status_code, 400)

        reset = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"email": recipient, "otp": otp, "newPassword": "new-password-456"},
        )
        self.assertEqual(reset.status_code, 200, reset.get_json())
        previous_session = self.client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {old_token}"}
        )
        self.assertEqual(previous_session.status_code, 401)

        replay = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"email": recipient, "otp": otp, "newPassword": "another-password-789"},
        )
        self.assertEqual(replay.status_code, 400)

        old_login = self.client.post(
            "/api/auth/login",
            json={"email": recipient, "password": "old-password-123"},
        )
        self.assertEqual(old_login.status_code, 401)
        new_login = self.client.post(
            "/api/auth/login",
            json={"email": recipient, "password": "new-password-456"},
        )
        self.assertEqual(new_login.status_code, 200, new_login.get_json())

    @patch("routes.auth.email_service.send_password_reset_otp")
    def test_admin_password_update_invalidates_pending_reset_code(self, send_email):
        self.client.post("/api/auth/password-reset/request", json={"email": "owner@gmail.com"})
        email, otp = send_email.call_args.args
        with self.app.app_context():
            update_user(1, {"password_hash": generate_password_hash("admin-changed-123")})

        reset = self.client.post(
            "/api/auth/password-reset/confirm",
            json={"email": email, "otp": otp, "newPassword": "replacement-123"},
        )
        self.assertEqual(reset.status_code, 400)

    @patch("routes.auth.email_service.send_password_reset_otp")
    def test_unknown_email_does_not_reveal_account_existence(self, send_email):
        known = self.client.post(
            "/api/auth/password-reset/request", json={"email": "owner@gmail.com"}
        )
        unknown = self.client.post(
            "/api/auth/password-reset/request", json={"email": "missing@gmail.com"}
        )
        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(known.get_json(), unknown.get_json())
        self.assertEqual(send_email.call_count, 1)


if __name__ == "__main__":
    unittest.main()
