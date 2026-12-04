"""Read-only migration preflight and verified SQLite backup/restore."""
from contextlib import closing
from hashlib import file_digest
from pathlib import Path
import shutil
import sqlite3
from tempfile import TemporaryDirectory

from .db import store_identity
from .integrity import integrity_preflight
from .migrations import VERSION, check_schema


def open_readonly(path):
    return sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)


def store_version(conn):
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if not 0 <= version <= VERSION:
        raise sqlite3.DatabaseError("Unsupported PharmaSense schema version.")
    check_schema(conn, version)
    return version


def verify_store(path):
    with closing(open_readonly(path)) as conn:
        version = store_version(conn)
        if conn.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise sqlite3.DatabaseError("SQLite integrity check failed.")
        if conn.execute("PRAGMA foreign_key_check").fetchone():
            raise sqlite3.DatabaseError("SQLite foreign key check failed.")
        identity = store_identity(conn) if version >= 6 else None
        if version >= 6 and not identity:
            raise sqlite3.DatabaseError("Store identity is missing.")
        return {"schemaVersion": version, "storeId": identity}


def digest(path):
    with path.open("rb") as source:
        return file_digest(source, "sha256").hexdigest()


def transfer_store(source, destination, *, checksum=None, expected_id=None):
    source, destination = Path(source).resolve(), Path(destination).resolve()
    if destination.exists():
        raise FileExistsError(f"Destination already exists: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with TemporaryDirectory(prefix=".pharmasense-transfer-", dir=destination.parent) as temp:
        staged = Path(temp) / "store.sqlite3"
        staged.touch(mode=0o600, exist_ok=False)
        if checksum is None:
            with closing(open_readonly(source)) as original, closing(sqlite3.connect(staged)) as copy:
                original.backup(copy)
        else:
            shutil.copyfile(source, staged)
            if digest(staged) != checksum.lower():
                raise ValueError("Backup SHA-256 does not match the expected checksum.")
        metadata = verify_store(staged)
        if expected_id is not None and expected_id != metadata["storeId"]:
            raise ValueError("Store identity does not match the expected store.")
        if checksum is not None:
            with closing(sqlite3.connect(staged)) as conn, conn:
                version = metadata["schemaVersion"]
                if version >= 1:
                    conn.execute("UPDATE users SET session_version = session_version + 1")
                if version >= 2:
                    conn.execute("DELETE FROM password_reset_otps")
                if version >= 3:
                    conn.execute("DELETE FROM account_verifications")
                if version >= 6:
                    conn.execute("DELETE FROM auth_sessions")
                    conn.execute("DELETE FROM auth_rate_limits")
            metadata = verify_store(staged)
        result = {**metadata, "sha256": digest(staged), "database": str(destination)}
        destination.hardlink_to(staged)
    return result


def migration_preflight(path):
    with closing(open_readonly(path)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")
        version = store_version(conn)
        archived = conn.execute("""
            SELECT m.id, m.sku,
                (SELECT COALESCE(SUM(MAX(b.stock_in_base_units, 0)), 0) FROM medicine_batches b
                 WHERE b.medicine_id = m.id) AS stock_base_units,
                (SELECT COUNT(*) FROM medicine_batches b WHERE b.medicine_id = m.id
                 AND (b.stock_in_base_units > 0 OR b.quantity_on_hand > 0)) AS stocked_batches,
                (SELECT COUNT(*) FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.purchase_order_id
                 WHERE i.medicine_id = m.id AND o.status NOT IN ('received', 'short_closed', 'cancelled')
                   AND i.quantity_received < i.quantity_ordered) AS open_order_lines
            FROM medicines m WHERE NOT m.is_active ORDER BY m.id
        """)
        grants = "permissions_json" if version >= 1 else "NULL"
        staff = conn.execute(f"SELECT id, status, {grants} AS permissions_json FROM users WHERE role = 'staff' ORDER BY id")
        receipt_total = """(SELECT ROUND(SUM(ROUND(line.quantity_received * line.purchase_price, 2)), 2)
            FROM purchase_receipts receipt JOIN purchase_receipt_items line ON line.receipt_id = receipt.id
            WHERE receipt.order_id = o.id)""" if version >= 1 else "NULL"
        receipt_qty = """(SELECT COALESCE(SUM(line.quantity_received), 0)
            FROM purchase_receipts receipt JOIN purchase_receipt_items line ON line.receipt_id = receipt.id
            WHERE receipt.order_id = o.id)""" if version >= 1 else "0"
        payment = "(SELECT amount FROM supplier_payments WHERE order_id = o.id)" if version >= 3 else "NULL"
        approval = "(SELECT amount FROM order_payable_approvals WHERE order_id = o.id ORDER BY id DESC LIMIT 1)" if version >= 5 else "NULL"
        orders = conn.execute(f"""
            SELECT o.id, o.order_number, o.status, o.total_amount AS quoted_amount,
                {receipt_total} AS received_amount, o.amount_paid, {payment} AS posted_payment,
                {approval} AS approved_amount,
                (SELECT COALESCE(SUM(quantity_received), 0) FROM purchase_order_items
                 WHERE purchase_order_id = o.id) AS received_packs, {receipt_qty} AS documented_packs
            FROM purchase_orders o WHERE o.status IN ('received', 'short_closed', 'partially_received') OR o.amount_paid <> 0
            ORDER BY o.id
        """)
        return {
            "schemaVersion": version, "storeId": store_identity(conn) if version >= 6 else None,
            "database": str(Path(path).resolve()),
            "integrity": integrity_preflight(conn, version),
            "archivedDependencies": [dict(row) for row in archived if row["stocked_batches"] or row["open_order_lines"]],
            "staffGrants": [{**dict(row), "grantMode": "legacy-full" if row["permissions_json"] is None else "explicit"}
                            for row in staff],
            "orderReconciliation": [dict(row) for row in orders],
        }
