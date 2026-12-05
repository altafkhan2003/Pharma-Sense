"""Private directory of shops and their sign-in accounts."""
from contextlib import closing, contextmanager
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

from flask import current_app

from .migrations import check_schema, open_existing


SCHEMA = """
CREATE TABLE shops (
    id TEXT PRIMARY KEY,
    database_path TEXT NOT NULL UNIQUE
);
CREATE TABLE accounts (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    shop_id TEXT NOT NULL REFERENCES shops(id),
    user_id INTEGER NOT NULL,
    UNIQUE (shop_id, user_id)
);
CREATE TABLE shop_signups (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    shop_name TEXT NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    code_digest TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    delivered INTEGER NOT NULL DEFAULT 0,
    completed_shop TEXT REFERENCES shops(id)
);
CREATE TABLE auth_rate_limits (
    policy TEXT NOT NULL,
    bucket TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (policy, bucket)
);
PRAGMA user_version = 1;
"""


class RegistryUnavailable(RuntimeError):
    """The configured shared registry cannot safely serve requests."""


def enabled():
    return bool(current_app.config["SHOP_REGISTRY"])


def signup_enabled():
    return enabled() and current_app.config["SHOP_SIGNUP_ENABLED"]


def require_rollback_journal(connection, schema="main"):
    if connection.execute(f"PRAGMA {schema}.journal_mode").fetchone()[0].lower() != "delete":
        raise RegistryUnavailable("Shop account writes require SQLite DELETE journaling.")


@contextmanager
def connect(*, write=False):
    try:
        with closing(open_existing(current_app.config["SHOP_REGISTRY"])) as connection:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            require_rollback_journal(connection)
            if connection.execute("PRAGMA user_version").fetchone()[0] != 1:
                raise RegistryUnavailable("Unsupported shop registry schema.")
            with connection:
                if write:
                    connection.execute("BEGIN IMMEDIATE")
                yield connection
    except OSError as error:
        raise RegistryUnavailable("The shop registry is unavailable.") from error


def find_shop(shop_id):
    with connect() as connection:
        return connection.execute("SELECT * FROM shops WHERE id = ?", (shop_id,)).fetchone()


def find_account(email):
    with connect() as connection:
        return connection.execute("SELECT * FROM accounts WHERE email = ?", (email.lower(),)).fetchone()


def attach(connection):
    require_rollback_journal(connection)
    uri = Path(current_app.config["SHOP_REGISTRY"]).resolve().as_uri() + "?mode=rw"
    connection.execute("ATTACH DATABASE ? AS registry", (uri,))
    try:
        require_rollback_journal(connection, "registry")
        if connection.execute("PRAGMA registry.user_version").fetchone()[0] != 1:
            raise RegistryUnavailable("Unsupported shop registry schema.")
    except Exception:
        connection.execute("DETACH DATABASE registry")
        raise


def initialize_registry(path):
    path = path.resolve()
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".shop-registry-", dir=path.parent) as directory:
        staged = Path(directory) / "registry.sqlite3"
        staged.touch(mode=0o600, exist_ok=False)
        with closing(open_existing(staged)) as connection:
            connection.executescript("BEGIN IMMEDIATE;\n" + SCHEMA + "\nCOMMIT;")
        path.hardlink_to(staged)


def adopt_shop(registry, database):
    """Index existing accounts in a complete store without altering the store."""
    database = database.resolve(strict=True)
    if database.stat().st_dev != registry.stat().st_dev:
        raise ValueError("Keep the shop registry and databases on the same filesystem.")
    with closing(open_existing(database)) as shop:
        require_rollback_journal(shop)
        check_schema(shop)
        if [row[0] for row in shop.execute("PRAGMA integrity_check")] != ["ok"] or shop.execute("PRAGMA foreign_key_check").fetchone():
            raise sqlite3.DatabaseError("The shop database did not pass integrity checks.")
        identity = shop.execute("SELECT identity FROM store_identity WHERE singleton = 1").fetchone()
        if not identity or not identity[0] or not shop.execute(
            "SELECT 1 FROM users WHERE role = 'owner' AND lower(status) = 'active'"
        ).fetchone():
            raise ValueError("The shop needs an identity and an active owner.")
        users = shop.execute("SELECT lower(trim(email)), id FROM users").fetchall()
    with closing(open_existing(registry)) as connection, connection:
        connection.execute("PRAGMA foreign_keys = ON")
        require_rollback_journal(connection)
        if connection.execute("PRAGMA user_version").fetchone()[0] != 1:
            raise RegistryUnavailable("Unsupported shop registry schema.")
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("INSERT INTO shops (id, database_path) VALUES (?, ?)", (identity[0], str(database)))
        connection.executemany(
            "INSERT INTO accounts (email, shop_id, user_id) VALUES (?, ?, ?)",
            [(email, identity[0], user_id) for email, user_id in users],
        )
    return identity[0]


def backup_shop_set(registry, destination):
    """Snapshot the directory and every shop while the deployment is paused."""
    from .store_operations import digest, open_readonly, transfer_store

    destination = destination.resolve()
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    incomplete = destination / ".incomplete"
    incomplete.touch(mode=0o600)
    registry_copy = destination / "registry.sqlite3"
    registry_copy.touch(mode=0o600)
    with closing(open_readonly(registry)) as source, closing(open_existing(registry_copy)) as copy:
        source.backup(copy)
        if copy.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or copy.execute("PRAGMA foreign_key_check").fetchone():
            raise sqlite3.DatabaseError("The registry backup did not pass integrity checks.")
        shops = copy.execute("SELECT id, database_path FROM shops ORDER BY id").fetchall()
        manifest = {"registrySha256": digest(registry_copy), "shops": []}
        for index, (shop_id, original) in enumerate(shops, 1):
            backup = destination / f"shop-{index:04d}.sqlite3"
            manifest["shops"].append(transfer_store(original, backup, expected_id=shop_id))
            registered = set(copy.execute("SELECT email, user_id FROM accounts WHERE shop_id = ?", (shop_id,)))
            with closing(open_readonly(backup)) as saved:
                accounts = set(saved.execute("SELECT lower(trim(email)), id FROM users"))
            if registered != accounts:
                raise sqlite3.DatabaseError("The backed-up shop accounts do not match the registry.")
    manifest_path = destination / "manifest.json"
    manifest_path.touch(mode=0o600)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    incomplete.unlink()
    return {"directory": str(destination), "shops": len(shops)}
