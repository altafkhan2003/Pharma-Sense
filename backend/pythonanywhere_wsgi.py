"""Serve the PharmaSense demo from a PythonAnywhere WSGI web app."""
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, send_from_directory


BACKEND = Path(__file__).resolve().parent
DIST = BACKEND.parent / "dist"
load_dotenv(Path.home() / ".pharmasense" / "demo.env")

from app import create_serving_app


frontend = Flask(__name__, static_folder=None)
api = create_serving_app()


@frontend.get("/assets/<path:filename>")
def frontend_asset(filename):
    return send_from_directory(DIST / "assets", filename)


@frontend.get("/", defaults={"route": ""})
@frontend.get("/<path:route>")
def frontend_page(route):
    # Vite bundles assets under /assets. A route fallback should not mask a
    # failed asset request or serve anything from outside the build directory.
    return send_from_directory(DIST, "index.html", max_age=0)


def application(environ, start_response):
    path = environ.get("PATH_INFO", "")
    app = api if path == "/api" or path.startswith("/api/") else frontend
    return app(environ, start_response)
