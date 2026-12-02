"""Shared SQLite connection helpers used by the database-function layer."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
from flask import current_app, g
from .initialize import BUNDLED_CATALOGUE, initialize
from .migrations import check_schema, open_existing


DATABASE_SETUP_MESSAGE = (
    "Check PHARMASENSE_DATABASE and read/write access. Run backend/manage.py migrate "
    "for an existing store or initialize for a new store."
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
            if config["AUTO_INITIALIZE_DATABASE"] and not path.exists():
                try:
                    initialize(path, BUNDLED_CATALOGUE)
                except FileExistsError:
                    # Another worker may have published the initialized store.
                    pass
            connection = open_existing(path)
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("PRAGMA busy_timeout = 5000")
            check_schema(connection)
            config["AUTO_INITIALIZE_DATABASE"] = False
        except (OSError, sqlite3.Error) as error:
            if connection is not None:
                connection.close()
            raise DatabaseUnavailable(DATABASE_SETUP_MESSAGE) from error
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
