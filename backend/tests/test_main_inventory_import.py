"""Import acceptance on disposable stores with deliberately fictional inventory."""
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from database.initialize import SCHEMA, initialize
from database.main_inventory_import import import_main_inventory
from database.store_operations import verify_store


def medicine(conn, sku, *, package="strip", size=10, base="tablet", unit="strip", description=None):
    return conn.execute("""
        INSERT INTO medicines(sku, name, package_unit, package_quantity, base_unit, unit, selling_price, description)
        VALUES (?, ?, ?, ?, ?, ?, 10, ?)
    """, (sku, sku, package, size, base, unit, description)).lastrowid


def batch(conn, medicine_id, number, packs, units, expiry="2026-12-31"):
    conn.execute("""
        INSERT INTO medicine_batches(medicine_id, batch_number, expiry_date, quantity_on_hand, stock_in_base_units)
        VALUES (?, ?, ?, ?, ?)
    """, (medicine_id, number, expiry, packs, units))


class MainInventoryImportTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / "source fixture.sqlite3"
        self.target = Path(temp.name) / "target fixture.sqlite3"
        initialize(self.target, None)
        with closing(sqlite3.connect(self.source)) as conn, conn:
            conn.executescript(SCHEMA.read_text())
            strip = medicine(conn, "STRIP")
            bottle = medicine(conn, "BOTTLE", package="bottle", size=60, base="ml", unit="ml")
            unverified = medicine(conn, "UNKNOWN", base=None)
            batch(conn, strip, "NORMAL", 2, 20)
            batch(conn, bottle, "SEALED", 3, 180)
            batch(conn, strip, "CONFLICT", 2, 20)
            batch(conn, unverified, "HELD", 2, 20)
        with closing(sqlite3.connect(self.target)) as conn, conn:
            self.strip = medicine(conn, "strip")
            self.bottle = medicine(conn, "BOTTLE", package="bottle", size=1, base="bottle", unit="bottle",
                                   description="60 ml per bottle")
            batch(conn, self.strip, "conflict", 1, 10, expiry="2026-11-30")
        self.source_bytes = self.source.read_bytes()

    def fixture_approval(self):
        return patch("database.main_inventory_import.SOURCE_SHA256", sha256(self.source_bytes).hexdigest())

    def test_wrong_hash_refuses_before_opening_target_for_writes(self):
        target_before = self.target.read_bytes()
        with self.assertRaisesRegex(ValueError, "pinned main-branch"):
            import_main_inventory(self.source, self.target, apply=True)
        self.assertEqual(self.target.read_bytes(), target_before)

    def test_dry_run_apply_conflicts_conversion_and_repeat(self):
        target_before = self.target.read_bytes()
        with self.fixture_approval():
            planned = import_main_inventory(self.source, self.target)
            self.assertEqual(self.target.read_bytes(), target_before)
            applied = import_main_inventory(self.source, self.target, apply=True)
            self.assertEqual(applied["importedBatches"], planned["importedBatches"])
            self.assertEqual(len(applied["batchConflicts"]), 1)
            self.assertEqual(len(applied["heldBatches"]), 1)
            self.assertEqual(applied["importedBaseUnitsByUnit"], {"tablet": 20, "bottle": 3})
            self.assertEqual([item["sealedBottleConversion"] for item in applied["importedBatches"]], [False, True])
            repeated = import_main_inventory(self.source, self.target, apply=True)
        self.assertEqual(repeated["matchingBatchesSkipped"], 2)
        self.assertFalse(repeated["importedBatches"])
        self.assertEqual(self.source.read_bytes(), self.source_bytes)
        verify_store(self.target)
        with closing(sqlite3.connect(self.target)) as conn:
            self.assertEqual(conn.execute("""
                SELECT b.medicine_id, b.batch_number, b.stock_in_base_units, s.quantity_change
                FROM medicine_batches b LEFT JOIN stock_movements s ON s.medicine_batch_id=b.id
                ORDER BY b.id
            """).fetchall(), [(self.strip, "conflict", 10, None), (self.strip, "NORMAL", 20, 20),
                               (self.bottle, "SEALED", 3, 3)])

    def test_failed_write_rolls_back_catalogue_batches_and_movements(self):
        with closing(sqlite3.connect(self.target)) as conn, conn:
            conn.executescript("""
                CREATE TRIGGER fixture_abort BEFORE INSERT ON medicine_batches WHEN NEW.batch_number = 'SEALED'
                BEGIN SELECT RAISE(ABORT,'simulated import failure'); END;
            """)
        target_before = self.target.read_bytes()
        with self.fixture_approval(), self.assertRaisesRegex(sqlite3.IntegrityError, "simulated import failure"):
            import_main_inventory(self.source, self.target, apply=True)
        self.assertEqual(self.target.read_bytes(), target_before)
        self.assertEqual(self.source.read_bytes(), self.source_bytes)
        verify_store(self.target)
