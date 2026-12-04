"""Shared SQLite connection helpers used by the database-function layer."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
from flask import current_app, g
from .business_time import register_calendar
from .migrations import check_schema, open_existing


DATABASE_SETUP_MESSAGE = (
    "Check the configured store path, identity and access. For an existing store, locate or restore "
    "the correct database and run backend/manage.py migrate if needed. Initialize only a deliberate new store."
)

class DatabaseUnavailable(RuntimeError):
    """The configured file cannot serve the application schema."""


def get_db_connection() -> sqlite3.Connection:
    """Return one request-scoped SQLite connection with foreign keys enabled."""
    if "pharmasense_db" not in g:
        connection = None
        try:
            config = current_app.config
            path = Path(config["DATABASE"])
            connection = open_existing(path)
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("PRAGMA busy_timeout = 5000")
            register_calendar(connection)
            check_schema(connection)
            expected = config["EXPECTED_STORE_ID"]
            identity = store_identity(connection)
            if not identity or (expected and expected != identity):
                raise sqlite3.DatabaseError("Unexpected store identity.")
        except (OSError, sqlite3.Error) as error:
            if connection is not None:
                connection.close()
            raise DatabaseUnavailable(DATABASE_SETUP_MESSAGE) from error
        g.pharmasense_db = connection
    return g.pharmasense_db


def store_identity(connection):
    row = connection.execute("SELECT identity FROM store_identity WHERE singleton = 1").fetchone()
    return row[0] if row else None


def close_db_connection(_error=None) -> None:
    connection = g.pop("pharmasense_db", None)
    if connection is not None:
        connection.close()


@contextmanager
def transaction(connection: sqlite3.Connection | None = None):
    """Run a write operation atomically; roll back on every exception.

    The default connection is request-scoped. Do not close it here; Flask's
    teardown handler owns its lifecycle.
    """
    connection = connection or get_db_connection()
    connection.execute("BEGIN IMMEDIATE")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise


@contextmanager
def read_snapshot():
    """Keep all statements for one result on the same SQLite read view."""
    connection = get_db_connection()
    connection.execute("BEGIN")
    try:
        yield connection
    finally:
        connection.rollback()


def row_to_dict(row):
    return dict(row) if row is not None else None
