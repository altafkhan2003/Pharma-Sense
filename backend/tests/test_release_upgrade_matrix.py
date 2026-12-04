"""Rehearse every prior schema through the supported backup/restore and upgrade path."""
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from database.initialize import SCHEMA
from database.migrations import DIRECTORY, MIGRATIONS, VERSION, migrate
from database.store_operations import digest, migration_preflight, transfer_store, verify_store


class ReleaseUpgradeTests(unittest.TestCase):
    def test_each_prior_schema_upgrades_from_a_verified_restore(self):
        with TemporaryDirectory(prefix="pharmasense release ") as folder:
            root = Path(folder)
            for version in range(VERSION):
                with self.subTest(version=version):
                    source = root / f"source-{version}.sqlite3"
                    self.seed(source, version)
                    original_digest = digest(source)
                    preflight = migration_preflight(source)
                    self.assertEqual(preflight["schemaVersion"], version)
                    self.assertTrue(all(item["count"] == 0 for item in preflight["integrity"]["blocking"].values()))
                    backup = root / f"backup-{version}.sqlite3"
                    restored = root / f"restore-{version}.sqlite3"
                    manifest = transfer_store(source, backup)
                    transfer_store(backup, restored, checksum=manifest["sha256"], expected_id=manifest["storeId"])
                    migrate(restored)
                    migrate(restored)
                    verified = verify_store(restored)
                    self.assertEqual(verified["schemaVersion"], VERSION)
                    if manifest["storeId"] is not None:
                        self.assertEqual(verified["storeId"], manifest["storeId"])
                    self.assertEqual(digest(source), original_digest)
                    self.assertEqual(verify_store(backup)["schemaVersion"], version)
                    self.check_posted(restored, version)

    @staticmethod
    def seed(path, version):
        with closing(sqlite3.connect(path)) as conn, conn:
            conn.executescript(SCHEMA.read_text(encoding="utf-8"))
            for migration in MIGRATIONS[:version]:
                conn.executescript((DIRECTORY / migration).read_text(encoding="utf-8"))
            conn.execute(f"PRAGMA user_version = {version}")
            conn.execute("""
                INSERT INTO users(id,full_name,email,password_hash,role)
                VALUES (5,'Fixture staff','staff@example.test','disposable-hash','staff')
            """)
            if version >= 1:
                conn.execute("""UPDATE users SET permissions_json='["sales.view"]' WHERE id=5""")
            conn.execute("""
                INSERT INTO sales(id,invoice_number,sale_date,payment_method,payment_status,subtotal,tax_amount,
                    total_amount,amount_paid,created_by_user_id,created_at)
                VALUES (7,'ORIGINAL-007','2025-05-30','Cash','paid',100,12,112,112,5,'2025-05-30 13:00:00')
            """)

    def check_posted(self, restored, version):
        with closing(sqlite3.connect(restored)) as conn:
            self.assertEqual(conn.execute("""
                SELECT id,invoice_number,subtotal,tax_amount,total_amount,amount_paid,created_at FROM sales
            """).fetchone(), (7, "ORIGINAL-007", 100, 12, 112, 112, "2025-05-30 13:00:00"))
            self.assertEqual(conn.execute("SELECT permissions_json FROM users WHERE id=5").fetchone(),
                             ('["sales.view"]' if version >= 1 else None,))
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM auth_sessions").fetchone(), (0,))
