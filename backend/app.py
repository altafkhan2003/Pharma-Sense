"""PharmaSense API entry point.

Run from this folder with: python app.py
The React/Vite frontend remains a separate process.
"""
from pathlib import Path
import os
import sys
import sqlite3

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from flask import Flask, jsonify, request
from dotenv import load_dotenv
load_dotenv(BASE_DIR / ".env")

from config import Config
from database.db import DatabaseUnavailable, close_db_connection, get_db_connection
from database.migrations import VERSION
from routes import ALL_BLUEPRINTS


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    app.teardown_appcontext(close_db_connection)

    for blueprint in ALL_BLUEPRINTS:
        app.register_blueprint(blueprint)

    @app.get("/api/health")
    def health():
        db_path = Path(app.config["DATABASE"])
        try:
            connection = get_db_connection()
            connection.execute("BEGIN IMMEDIATE")
            try:
                # Even a read-only database can accept BEGIN IMMEDIATE. Test the
                # write path without committing a change to the verified version.
                connection.execute(f"PRAGMA user_version = {VERSION}")
            finally:
                connection.rollback()
        except (DatabaseUnavailable, sqlite3.Error):
            return jsonify({
                "success": False,
                "data": {"databaseFilePresent": db_path.is_file(), "dataLayer": "unavailable"},
                "error": {"code": "DATABASE_UNAVAILABLE", "message": "Check the configured store database and run migrations."},
            }), 503
        return jsonify({
            "success": True,
            "data": {"service": "PharmaSense API", "status": "running",
                     "databaseFilePresent": True, "databaseFile": db_path.name, "dataLayer": "ready"},
        }), 200

    @app.after_request
    def apply_cors(response):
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


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("PHARMASENSE_PORT", "7000"))
    debug = os.getenv("PHARMASENSE_DEBUG", "false").lower() == "true"
    app.run(host="127.0.0.1", port=port, debug=debug)
