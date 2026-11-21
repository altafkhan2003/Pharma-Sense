"""Route-shell tests. These do not pretend the database functions are complete."""
import os
import tempfile
import unittest
from app import create_app


class PharmaSenseRouteShellTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.app = create_app({
            "TESTING": True,
            "SECRET_KEY": "test-only-secret",
            "DATABASE": os.path.join(self.tmp.name, "not-used-in-health.db"),
            "CORS_ORIGINS": ["http://localhost:5173"],
        })
        self.client = self.app.test_client()

    def tearDown(self):
        self.tmp.cleanup()

    def test_health_route_responds(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["success"])
        self.assertFalse(response.get_json()["data"]["databaseFilePresent"])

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
