"""Runtime configuration for the PharmaSense API."""
from pathlib import Path
import os
import secrets

BASE_DIR = Path(__file__).resolve().parent


def default_database():
    legacy = BASE_DIR / "database" / "pharmasense.sqlite3"
    if legacy.exists():
        return legacy
    if os.name == "nt":
        data_home = Path(os.getenv("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return data_home / "PharmaSense" / "pharmasense.sqlite3"
    data_home = Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    return data_home / "pharmasense" / "pharmasense.sqlite3"


class Config:
    SECRET_KEY = os.getenv("PHARMASENSE_SECRET_KEY") or secrets.token_hex(32)
    DATABASE = os.getenv(
        "PHARMASENSE_DATABASE",
        str(default_database()),
    )
    AUTO_INITIALIZE_DATABASE = os.getenv("PHARMASENSE_AUTO_INITIALIZE_DATABASE", "true").lower() == "true"
    AUTH_TOKEN_MAX_AGE_SECONDS = int(os.getenv("PHARMASENSE_TOKEN_TTL", "43200"))
    CORS_ORIGINS = [
        value.strip()
        for value in os.getenv(
            "PHARMASENSE_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,"
            "http://localhost:5175,http://127.0.0.1:5175",
        ).split(",")
        if value.strip()
    ]
    GMAIL_USERNAME = os.getenv("PHARMASENSE_GMAIL_USERNAME", "").strip()
    GMAIL_APP_PASSWORD = os.getenv("PHARMASENSE_GMAIL_APP_PASSWORD", "").replace(" ", "")
    GMAIL_SENDER_NAME = os.getenv("PHARMASENSE_GMAIL_SENDER_NAME", "PharmaSense")
    JSON_SORT_KEYS = False
