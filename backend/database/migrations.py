"""Additive schema upgrades for initialized PharmaSense databases."""
from functools import lru_cache
from pathlib import Path
import sqlite3

DIRECTORY = Path(__file__).resolve().parent
VERSION = 4


def open_existing(path):
    return sqlite3.connect(Path(path).resolve().as_uri() + '?mode=rw', uri=True)


def table_columns(connection, table):
    return {row[1] for row in connection.execute(f'PRAGMA table_info("{table}")')}


@lru_cache
def schema_columns(version):
    connection = sqlite3.connect(":memory:")
    try:
        connection.executescript((DIRECTORY / "schema.sql").read_text())
        if version >= 1:
            connection.executescript((DIRECTORY / "completion.sql").read_text())
        if version >= 2:
            connection.executescript((DIRECTORY / "otp.sql").read_text())
        if version >= 3:
            connection.executescript((DIRECTORY / "checklist.sql").read_text())
        if version >= 4:
            connection.executescript((DIRECTORY / "email_verification.sql").read_text())
        tables = connection.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        return {table: table_columns(connection, table) for (table,) in tables}
    finally:
        connection.close()


def check_schema(connection, version=VERSION):
    if connection.execute("PRAGMA user_version").fetchone()[0] != version:
        raise sqlite3.DatabaseError("The database schema version is unsupported. Run the migration command.")
    for table, fields in schema_columns(version).items():
        if not fields <= table_columns(connection, table):
            raise sqlite3.DatabaseError(f"The database schema is missing required fields in {table}.")


def migrate(path):
    connection = open_existing(path)
    try:
        connection.execute("BEGIN IMMEDIATE")
        version = connection.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            check_schema(connection, 0)
            for statement in (DIRECTORY / "completion.sql").read_text().split(";"):
                if statement.strip():
                    connection.execute(statement)
            version = 1
            connection.execute("PRAGMA user_version = 1")
        if version == 1:
            for statement in (DIRECTORY / "otp.sql").read_text().split(";"):
                if statement.strip():
                    connection.execute(statement)
            version = 2
            connection.execute("PRAGMA user_version = 2")
        if version == 2:
            for statement in (DIRECTORY / "checklist.sql").read_text().split(";"):
                if statement.strip():
                    connection.execute(statement)
            version = 3
            connection.execute("PRAGMA user_version = 3")
        if version == 3:
            for statement in (DIRECTORY / "email_verification.sql").read_text().split(";"):
                if statement.strip():
                    connection.execute(statement)
            connection.execute("PRAGMA user_version = 4")
        check_schema(connection)
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
