"""Initialize a persistent catalogue database and provision accounts from the terminal."""
import argparse
from datetime import timedelta
import getpass
import json
from pathlib import Path
from random import Random
import re
import sqlite3

from werkzeug.security import generate_password_hash

from app import create_app
from functions.auth_functions import create_user
from functions.errors import ConflictError, InvalidDataError
from functions.inventory_functions import insert_batch, pack_size
from functions.permissions import ALL_PERMISSIONS
from database.business_time import business_date
from database.db import DatabaseUnavailable, transaction
from database.demo_import import import_extended_demo
from database.initialize import SCHEMA, initialize
from database.main_inventory_import import import_main_inventory
from database.migrations import migrate
from database.store_operations import migration_preflight, transfer_store
from database.shop_registry import RegistryUnavailable, adopt_shop, backup_shop_set, initialize_registry


def seed_demo_stock(database, seed):
    application = create_app({"DATABASE": str(database)})
    random = Random(seed)
    today = business_date()
    opened_on = today - timedelta(days=120)
    expiry_ranges = ((-90, -1), (0, 30), (31, 365))
    with application.app_context(), transaction() as connection:
        if connection.execute("SELECT 1 FROM medicine_batches LIMIT 1").fetchone():
            return 0
        if connection.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            raise InvalidDataError("Seed demo stock on a new demo store before provisioning accounts.")
        medicines = connection.execute("SELECT * FROM medicines WHERE is_active = 1 ORDER BY id").fetchall()
        if not medicines:
            raise InvalidDataError("Initialize the demo store with a catalogue first.")
        random.shuffle(medicines)
        for index, medicine in enumerate(medicines):
            minimum = medicine["minimum_stock"]
            if index % 2 == 0 and minimum > 1:
                quantity = random.randint(1, minimum - 1)
            else:
                healthy = max(1, minimum)
                quantity = random.randint(healthy, healthy + 24)
            days_to_expiry = random.randint(*expiry_ranges[index % len(expiry_ranges)])
            insert_batch(connection, medicine, {
                "batchNumber": f"DEMO-{medicine['id']}",
                "expiryDate": (today + timedelta(days=days_to_expiry)).isoformat(),
                "quantityOnHand": quantity,
                "stockInBaseUnits": quantity * pack_size(medicine),
            }, None, opened_on=opened_on)
    return len(medicines)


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
                    INSERT INTO users (full_name, email, password_hash, role, permissions_json, created_at)
                    VALUES (?, ?, ?, 'staff', '[]', utc_now())
                """, (name, email, generate_password_hash("123456")))
                count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    registry = sub.add_parser("initialize-shop-registry")
    registry.add_argument("--registry", type=Path, required=True)
    adoption = sub.add_parser("adopt-shop")
    adoption.add_argument("--registry", type=Path, required=True)
    adoption.add_argument("--database", type=Path, required=True)
    shop_backup = sub.add_parser("backup-shops")
    shop_backup.add_argument("--registry", type=Path, required=True)
    shop_backup.add_argument("--backup", type=Path, required=True)
    seed = sub.add_parser("initialize")
    seed.add_argument("--database", type=Path, required=True)
    seed.add_argument("--catalogue", type=Path)
    extended = sub.add_parser("import-extended-demo", help="Create a separate store from the fictional extended catalogue.")
    extended.add_argument("--database", type=Path, required=True)
    extended.add_argument("--source", type=Path, required=True)
    inventory = sub.add_parser("import-main-inventory", help="Dry-run the main branch inventory merge by default.")
    inventory.add_argument("--source", type=Path, required=True)
    inventory.add_argument("--database", type=Path, required=True)
    inventory.add_argument("--apply", action="store_true", help="Commit the inventory merge to the specified database.")
    account = sub.add_parser("provision")
    account.add_argument("--database", type=Path, required=True)
    account.add_argument("--name", required=True)
    account.add_argument("--email", required=True)
    account.add_argument("--phone")
    account.add_argument("--role", choices=("owner", "staff"), default="staff")
    account.add_argument("--grant", action="append", choices=ALL_PERMISSIONS, default=None,
                         help="Repeat to grant staff capabilities.")
    account.add_argument("--no-grants", action="store_true", help="Explicitly create staff without capabilities.")
    for command, path_option in (("backup", "--backup"), ("restore", "--database")):
        transfer = sub.add_parser(command)
        transfer.add_argument("--source", type=Path, required=True)
        transfer.add_argument(path_option, type=Path, required=True, dest="destination")
        if command == "restore":
            transfer.add_argument("--sha256", required=True)
            transfer.add_argument("--store-id")
    demo_stock = sub.add_parser("seed-demo-stock", help="Add synthetic opening stock to a fresh demo store.")
    demo_stock.add_argument("--database", type=Path, required=True)
    demo_stock.add_argument("--seed", type=int, default=42)
    for command in ("migrate", "seed-demo-users", "preflight"):
        sub.add_parser(command).add_argument("--database", type=Path, required=True)
    args = parser.parse_args()
    if args.action in ("initialize-shop-registry", "adopt-shop", "backup-shops"):
        try:
            if args.action == "initialize-shop-registry":
                initialize_registry(args.registry)
                print("Shop registry initialized.")
            elif args.action == "adopt-shop":
                print(json.dumps({"shopId": adopt_shop(args.registry, args.database)}))
            else:
                print(json.dumps(backup_shop_set(args.registry, args.backup)))
        except (OSError, ValueError, sqlite3.Error, RegistryUnavailable) as error:
            parser.exit(1, f"{error}\n")
        return
    if args.action in ("backup", "restore", "preflight"):
        try:
            if args.action == "preflight":
                report = migration_preflight(args.database)
            else:
                report = transfer_store(args.source, args.destination, checksum=getattr(args, "sha256", None),
                                        expected_id=getattr(args, "store_id", None))
        except (OSError, ValueError, sqlite3.Error) as error:
            parser.error(str(error))
        print(json.dumps(report, indent=2))
        return
    if args.action == "initialize":
        try:
            initialize(args.database.resolve(), args.catalogue.resolve() if args.catalogue else None)
        except (OSError, sqlite3.Error) as error:
            parser.error(str(error))
        print(f"Initialized {args.database}.")
        return
    if args.action == "import-extended-demo":
        try:
            report = import_extended_demo(args.database.resolve(), args.source.resolve())
        except (OSError, sqlite3.Error, ValueError, InvalidDataError, ConflictError) as error:
            parser.error(str(error))
        print(json.dumps(report, indent=2))
        return
    if args.action == "import-main-inventory":
        try:
            report = import_main_inventory(args.source, args.database, apply=args.apply)
        except (OSError, sqlite3.Error, ValueError, InvalidDataError, ConflictError) as error:
            parser.error(str(error))
        print(json.dumps(report, indent=2))
        return
    if not args.database.is_file():
        parser.error("Store database is missing. Locate or restore the existing store, or explicitly initialize a new one.")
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
    if args.action == "seed-demo-stock":
        try:
            count = seed_demo_stock(args.database, args.seed)
        except (ConflictError, DatabaseUnavailable, InvalidDataError, sqlite3.Error) as error:
            parser.error(str(error))
        print(f"Created {count} demo batches and opening movements." if count else "Stock batches already exist. Inventory was unchanged.")
        return
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args.email) or len(args.email) > 254:
        parser.error("Enter a valid email address.")
    if not 1 <= len(args.name.strip()) <= 120:
        parser.error("Enter a name of 1–120 characters.")
    phone = args.phone.strip() if args.phone else None
    if args.role == "staff" and (not phone or len(phone) > 30):
        parser.error("Provide a staff phone number of 1–30 characters using --phone.")
    if args.role == "staff" and bool(args.grant) == args.no_grants:
        parser.error("Provide one or more --grant options or explicitly choose --no-grants.")
    if args.role == "owner" and (args.grant or args.no_grants):
        parser.error("Owner access is built in. Staff grant options apply to staff only.")
    grants = list(dict.fromkeys(args.grant or [])) if args.role == "staff" else None
    minimum = 8 if args.role == "owner" else 6
    password = getpass.getpass("Password: ")
    if not minimum <= len(password) <= 256:
        parser.error(f"Use a password of {minimum}–256 characters.")
    if password != getpass.getpass("Confirm password: "):
        parser.error("Passwords do not match.")
    application = create_app({"DATABASE": str(args.database)})
    with application.app_context():
        try:
            user = create_user(args.name.strip(), args.email, generate_password_hash(password), phone, args.role, grants)
        except (ConflictError, DatabaseUnavailable, sqlite3.Error) as error:
            parser.error(str(error))
    print(f"Provisioned {user['email']} as {user['role']}.")


if __name__ == "__main__":
    main()
