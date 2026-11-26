"""Route-shell tests. These do not pretend the database functions are complete."""
import os
from pathlib import Path
import tempfile
import unittest
from app import create_app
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
