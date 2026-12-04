"""Additive schema upgrades for initialized PharmaSense databases."""
from functools import lru_cache
from pathlib import Path
import sqlite3

DIRECTORY = Path(__file__).resolve().parent
MIGRATIONS = ("completion.sql", "otp.sql", "checklist.sql", "email_verification.sql", "phase1_finance.sql", "phase1_access.sql", "phase2.sql", "phase4_indexes.sql")
VERSION = len(MIGRATIONS)


def open_existing(path):
    return sqlite3.connect(Path(path).resolve().as_uri() + '?mode=rw', uri=True)


def table_columns(connection, table):
    return {row[1] for row in connection.execute(f'PRAGMA table_info("{table}")')}


@lru_cache
def schema_columns(version):
    connection = sqlite3.connect(":memory:")
    try:
        connection.executescript((DIRECTORY / "schema.sql").read_text())
        for script in MIGRATIONS[:version]:
            connection.executescript((DIRECTORY / script).read_text(encoding="utf-8"))
        tables = connection.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'")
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
        if not 0 <= version <= VERSION:
            raise sqlite3.DatabaseError("The database schema version is unsupported.")
        check_schema(connection, version)
        for target, script in enumerate(MIGRATIONS[version:], version + 1):
            for statement in (DIRECTORY / script).read_text(encoding="utf-8").split(";"):
                if statement.strip():
                    connection.execute(statement)
            connection.execute(f"PRAGMA user_version = {target}")
        check_schema(connection)
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
