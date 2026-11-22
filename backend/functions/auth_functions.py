"""SQLite account provisioning and authentication lookups."""
import sqlite3

from database.db import get_db_connection, row_to_dict, transaction
from .errors import ConflictError

PUBLIC_COLUMNS = "id, full_name, email, phone, role"


def create_user(full_name: str, email: str, password_hash: str, phone: str | None, role: str = "owner"):
    with transaction() as connection:
        try:
            cursor = connection.execute(
                "INSERT INTO users (full_name, email, password_hash, phone, role) VALUES (?, ?, ?, ?, ?)",
                (full_name, email.lower(), password_hash, phone, role),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("An account already exists for this email.") from error
        return get_user_by_id(cursor.lastrowid)


def get_user_by_email(email: str):
    return row_to_dict(get_db_connection().execute(
        f"SELECT {PUBLIC_COLUMNS}, password_hash, status FROM users WHERE email = ?", (email.lower(),)
    ).fetchone())


def get_user_by_id(user_id: int):
    return row_to_dict(get_db_connection().execute(
        f"SELECT {PUBLIC_COLUMNS} FROM users WHERE id = ? AND lower(status) = 'active'", (user_id,)
    ).fetchone())


def set_last_login(user_id: int) -> None:
    with transaction() as connection:
        connection.execute("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", (user_id,))
