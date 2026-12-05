"""PharmaSense API entry point.

Run from this folder with: python app.py
The React/Vite frontend remains a separate process.
"""
from ipaddress import ip_address
from pathlib import Path
import os
import sys
import sqlite3

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from flask import Flask, current_app, jsonify, request
from dotenv import load_dotenv
load_dotenv(BASE_DIR / ".env")

from config import Config
from database.business_time import configure_business_timezone
from database.db import DATABASE_SETUP_MESSAGE, DatabaseUnavailable, close_db_connection, get_db_connection
from database.migrations import VERSION
from database import shop_registry
from routes import ALL_BLUEPRINTS


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    if app.config["PHASE5_PAYMENT_POLICY"] not in ("legacy", "prepare", "enforce"):
        raise ValueError("PHARMASENSE_PHASE5_PAYMENT_POLICY must be legacy, prepare, or enforce.")
    app.config["BUSINESS_ZONE"] = configure_business_timezone(app.config["BUSINESS_TIMEZONE"])
    app.config["TRUSTED_PROXIES"] = frozenset(ip_address(value) for value in app.config["TRUSTED_PROXIES"])
    app.teardown_appcontext(close_db_connection)

    for blueprint in ALL_BLUEPRINTS:
        app.register_blueprint(blueprint)

    @app.get("/api/health")
    def health():
        if app.config["SHOP_REGISTRY"]:
            try:
                validate_signing_config(app)
                check_shop_registry()
            except (OSError, shop_registry.RegistryUnavailable, sqlite3.Error, ValueError):
                return jsonify({"success": False, "error": {"code": "DATABASE_UNAVAILABLE",
                    "message": "The shop directory is unavailable."}}), 503
            return jsonify({"success": True, "data": {"service": "PharmaSense API",
                "status": "running", "dataLayer": "ready"}}), 200
        db_path = Path(app.config["DATABASE"])
        try:
            validate_signing_config(app)
            check_database_write()
        except (DatabaseUnavailable, sqlite3.Error, ValueError) as error:
            return jsonify({
                "success": False,
                "data": {"databaseFilePresent": db_path.is_file(), "dataLayer": "unavailable"},
                "error": {"code": "DATABASE_UNAVAILABLE", "message": str(error) if isinstance(error, ValueError) else DATABASE_SETUP_MESSAGE},
            }), 503
        return jsonify({
            "success": True,
            "data": {"service": "PharmaSense API", "status": "running",
                     "databaseFilePresent": True, "databaseFile": db_path.name, "dataLayer": "ready"},
        }), 200

    @app.before_request
    def require_runtime_configuration():
        if request.endpoint != "health":
            if app.config["MAINTENANCE"] and request.method != "OPTIONS":
                return jsonify({"success": False, "error": {"code": "MAINTENANCE",
                    "message": "PharmaSense is temporarily offline for maintenance."}}), 503
            try:
                validate_signing_config(app)
            except ValueError as error:
                return jsonify({"success": False, "error": {
                    "code": "CONFIGURATION_REQUIRED", "message": str(error),
                }}), 503

    @app.after_request
    def apply_cors(response):
        if app.config["SHOP_REGISTRY"]:
            response.headers["Cache-Control"] = "private, no-store"
        origin = request.headers.get("Origin")
        allowed = app.config.get("CORS_ORIGINS", [])
        if origin and origin in allowed:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, Idempotency-Key"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        return response

    @app.errorhandler(404)
    def not_found(_error):
        return jsonify({"success": False, "error": {"code": "NOT_FOUND", "message": "The requested API endpoint was not found."}}), 404

    @app.errorhandler(405)
    def method_not_allowed(_error):
        return jsonify({"success": False, "error": {"code": "METHOD_NOT_ALLOWED", "message": "This HTTP method is not supported for the endpoint."}}), 405

    @app.errorhandler(500)
    def internal_error(_error):
        app.logger.exception("Unhandled Flask error")
        return jsonify({"success": False, "error": {"code": "INTERNAL_ERROR", "message": "An unexpected server error occurred."}}), 500

    return app


def validate_signing_config(application):
    secret = application.secret_key
    if not application.testing and (not isinstance(secret, str) or len(secret.strip()) < 32):
        raise ValueError("Set a persistent, randomly generated PHARMASENSE_SECRET_KEY of at least 32 characters.")
    if not 0 < application.config["AUTH_IDLE_SECONDS"] <= application.config["AUTH_TOKEN_MAX_AGE_SECONDS"]:
        raise ValueError("Session idle timeout must be positive and no longer than the absolute timeout.")


def check_database_write():
    connection = get_db_connection()
    connection.execute("BEGIN IMMEDIATE")
    try:
        # BEGIN IMMEDIATE can succeed on a read-only database.
        connection.execute(f"PRAGMA user_version = {VERSION}")
    finally:
        connection.rollback()


def check_shop_registry():
    config = current_app.config
    if config["SHOP_SIGNUP_ENABLED"]:
        directory = Path(config["SHOP_DATABASE_DIR"])
        if not directory.is_absolute() or not directory.is_dir():
            raise ValueError("Configure an existing private absolute shop database directory.")
        if directory.stat().st_dev != Path(config["SHOP_REGISTRY"]).stat().st_dev:
            raise ValueError("Keep the shop registry and databases on the same filesystem.")
    with shop_registry.connect(write=True) as registry:
        registry.execute("SELECT id, database_path FROM shops LIMIT 1").fetchone()
        registry.execute("SELECT email FROM accounts LIMIT 1").fetchone()


def create_serving_app():
    application = create_app()
    validate_signing_config(application)
    try:
        with application.app_context():
            if application.config["SHOP_REGISTRY"]:
                check_shop_registry()
            else:
                check_database_write()
    except sqlite3.Error as error:
        raise DatabaseUnavailable(DATABASE_SETUP_MESSAGE) from error
    return application


app = create_app()

if __name__ == "__main__":
    try:
        app = create_serving_app()
    except (ValueError, DatabaseUnavailable, shop_registry.RegistryUnavailable) as error:
        sys.exit(str(error))
    port = int(os.getenv("PHARMASENSE_PORT", "7000"))
    debug = os.getenv("PHARMASENSE_DEBUG", "false").lower() == "true"
    app.run(host="127.0.0.1", port=port, debug=debug)
