from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from database.migrations import open_existing
from functions.errors import InvalidDataError
from manage import SCHEMA, initialize, seed_demo_stock


class DemoStockTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.catalogue = SCHEMA.with_name("pharmasense_updated.db")

    def inventory(self, database):
        with closing(open_existing(database)) as connection:
            return connection.execute("SELECT * FROM medicine_batches ORDER BY id").fetchall(), connection.execute(
                "SELECT * FROM stock_movements ORDER BY id"
            ).fetchall()

    def test_standard_and_demo_initialization(self):
        database = self.directory / "demo.sqlite3"
        initialize(database, self.catalogue)
        with closing(open_existing(database)) as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*), SUM(is_active) FROM medicines").fetchone(), (1311, 1310))
        self.assertEqual(self.inventory(database), ([], []))

        self.assertEqual(seed_demo_stock(database, 42), 1310)
        today = date.today()
        ranges = set()
        quantity_types = set()
        with closing(open_existing(database)) as connection:
            self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM stock_movements").fetchone(), (1310,))
            for active, minimum, pack_size, batch_id, packs, units, expires, opened_at, movement, delta, moved_at in (
                connection.execute("""
                    SELECT m.is_active, m.minimum_stock, m.package_quantity, b.id, b.quantity_on_hand,
                           b.stock_in_base_units, b.expiry_date, b.created_at, s.movement_type,
                           s.quantity_change, s.created_at
                    FROM medicines AS m LEFT JOIN medicine_batches AS b ON b.medicine_id = m.id
                    LEFT JOIN stock_movements AS s ON s.medicine_batch_id = b.id
                """)
            ):
                if not active:
                    self.assertIsNone(batch_id)
                    continue
                self.assertGreater(packs, 0)
                self.assertEqual(units, packs * (pack_size or 1))
                self.assertEqual((movement, delta, moved_at), ("opening", units, opened_at))
                self.assertLessEqual(opened_at[:10], expires)
                if expires < today.isoformat():
                    ranges.add("expired")
                elif expires <= (today + timedelta(days=30)).isoformat():
                    ranges.add("expiring soon")
                    quantity_types.add(packs < minimum)
                else:
                    ranges.add("later")
        self.assertEqual(ranges, {"expired", "expiring soon", "later"})
        self.assertEqual(quantity_types, {True, False})

        original = self.inventory(database)
        self.assertEqual(seed_demo_stock(database, 123), 0)
        self.assertEqual(self.inventory(database), original)
        copy = self.directory / "same-seed.sqlite3"
        initialize(copy, self.catalogue)
        self.assertEqual(seed_demo_stock(copy, 42), 1310)
        self.assertEqual(self.inventory(copy), original)

    def test_invalid_pack_unit_rolls_back_demo_stock(self):
        database = self.directory / "invalid.sqlite3"
        initialize(database, None)
        with closing(open_existing(database)) as connection, connection:
            connection.executemany("""
                INSERT INTO medicines (sku, name, unit, package_unit, selling_price)
                VALUES (?, ?, 'strip', ?, 1)
            """, [("VALID", "Valid pack", "strip"), ("INVALID", "Missing pack", None)])
        with self.assertRaisesRegex(InvalidDataError, "package unit"):
            seed_demo_stock(database, 0)
        self.assertEqual(self.inventory(database), ([], []))

    def test_provisioned_store_is_rejected(self):
        database = self.directory / "existing.sqlite3"
        initialize(database, self.catalogue)
        with closing(open_existing(database)) as connection, connection:
            connection.execute("""
                INSERT INTO users (full_name, email, password_hash, role)
                VALUES ('Existing account', 'owner@example.test', 'unused-fixture', 'owner')
            """)
        with self.assertRaisesRegex(InvalidDataError, "before provisioning accounts"):
            seed_demo_stock(database, 42)
        self.assertEqual(self.inventory(database), ([], []))
