"""Shared SQLite connection helpers used by the database-function layer."""
from contextlib import contextmanager
import sqlite3
from flask import current_app, g


def get_db_connection() -> sqlite3.Connection:
    """Return one request-scoped SQLite connection with foreign keys enabled."""
    if "pharmasense_db" not in g:
        connection = sqlite3.connect(current_app.config["DATABASE"])
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")
        g.pharmasense_db = connection
    return g.pharmasense_db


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


def row_to_dict(row):
    return dict(row) if row is not None else None
