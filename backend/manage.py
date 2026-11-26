"""Initialize a persistent catalogue database and provision accounts from the terminal."""
import argparse
from contextlib import closing
import getpass
from pathlib import Path
import re
import sqlite3

from werkzeug.security import generate_password_hash

from app import create_app
from functions.auth_functions import create_user
from functions.errors import ConflictError
from database.db import DatabaseUnavailable, transaction
from database.migrations import migrate, open_existing

SCHEMA = Path(__file__).resolve().parent / "database" / "schema.sql"


def initialize(destination, source):
    if source and not source.is_file():
        raise SystemExit("Catalogue source does not exist.")
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with destination.open("xb"):
        destination.chmod(0o600)
    try:
        with closing(open_existing(destination)) as conn, conn:
            conn.executescript(SCHEMA.read_text())
            if source:
                conn.execute("ATTACH DATABASE ? AS catalogue", (source.as_uri() + "?mode=ro",))
                conn.execute("""
                    INSERT INTO medicines (id, sku, name, brand, category, dosage_form, package_quantity,
                        package_unit, base_unit, unit, selling_price, minimum_stock, description,
                        hsn_code, is_active)
                    SELECT id, sku, name, brand, category, dosage_form,
                        CASE WHEN package_unit = 'bottle' THEN 1 ELSE package_quantity END,
                        package_unit,
                        CASE WHEN package_unit = 'bottle' THEN 'bottle' ELSE base_unit END,
                        COALESCE(package_unit, unit),
                        selling_price, minimum_stock,
                        CASE WHEN package_unit = 'bottle' AND package_quantity IS NOT NULL
                                 AND base_unit IS NOT NULL AND lower(base_unit) <> 'bottle'
                            THEN trim(COALESCE(description || ' ', '') || package_quantity || ' ' || base_unit || ' per bottle')
                            ELSE description END,
                        hsn_code, is_active
                    FROM catalogue.medicines
                    WHERE NULLIF(trim(package_unit), '') IS NOT NULL
                """)
        migrate(destination)
    except Exception:
        destination.unlink()
        raise



def seed_demo_users(database):
    application = create_app({"DATABASE": str(database)})
    with application.app_context():
        with transaction() as connection:
            count = 0
            for name in ("Altaf", "Nancy", "Meera", "Rohan"):
                email = f"{name.lower()}@example.test"
                if connection.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
                    continue
                connection.execute("""
                    INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'staff')
                """, (name, email, generate_password_hash("123456")))
                count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    seed = sub.add_parser("initialize")
    seed.add_argument("--database", type=Path, required=True)
    seed.add_argument("--catalogue", type=Path)
    account = sub.add_parser("provision")
    account.add_argument("--database", type=Path, required=True)
    account.add_argument("--name", required=True)
    account.add_argument("--email", required=True)
    account.add_argument("--role", choices=("owner", "staff"), default="staff")
    for command in ("migrate", "seed-demo-users"):
        sub.add_parser(command).add_argument("--database", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "initialize":
        initialize(args.database.resolve(), args.catalogue.resolve() if args.catalogue else None)
        print(f"Initialized {args.database}.")
        return
    if not args.database.is_file():
        parser.error("Initialize the database first.")
    if args.action == "migrate":
        try:
            migrate(args.database)
        except sqlite3.Error as error:
            parser.error(str(error))
        print(f"Database schema is current in {args.database}.")
        return
    if args.action == "seed-demo-users":
        try:
            count = seed_demo_users(args.database)
        except (DatabaseUnavailable, sqlite3.Error) as error:
            parser.error(str(error))
        print(f"Created {count} demo staff account(s). Existing accounts were preserved.")
        return
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args.email) or len(args.email) > 254:
        parser.error("Enter a valid email address.")
    if not 1 <= len(args.name.strip()) <= 120:
        parser.error("Enter a name of 1–120 characters.")
    password = getpass.getpass("Password: ")
    if not 12 <= len(password) <= 256:
        parser.error("Use a password of 12–256 characters.")
    if password != getpass.getpass("Confirm password: "):
        parser.error("Passwords do not match.")
    application = create_app({"DATABASE": str(args.database)})
    with application.app_context():
        try:
            user = create_user(args.name.strip(), args.email, generate_password_hash(password), None, args.role)
        except (ConflictError, DatabaseUnavailable, sqlite3.Error) as error:
            parser.error(str(error))
    print(f"Provisioned {user['email']} as {user['role']}.")


if __name__ == "__main__":
    main()
