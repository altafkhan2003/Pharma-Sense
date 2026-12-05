"""Runtime configuration for the PharmaSense API."""
from pathlib import Path
import os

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
    SECRET_KEY = os.getenv("PHARMASENSE_SECRET_KEY")
    HOSTED_OWNER_SETUP_EMAIL = os.getenv("PHARMASENSE_HOSTED_OWNER_SETUP_EMAIL", "").strip().lower()
    HOSTED_OWNER_SETUP_CODE_HASH = os.getenv("PHARMASENSE_HOSTED_OWNER_SETUP_CODE_HASH", "").strip().lower()
    BUSINESS_TIMEZONE = os.getenv("PHARMASENSE_BUSINESS_TIMEZONE", "Asia/Kolkata")
    DATABASE = os.getenv("PHARMASENSE_DATABASE") or str(default_database())
    SHOP_REGISTRY = os.getenv("PHARMASENSE_SHOP_REGISTRY", "").strip()
    SHOP_DATABASE_DIR = os.getenv("PHARMASENSE_SHOP_DATABASE_DIR", "").strip()
    SHOP_SIGNUP_ENABLED = os.getenv("PHARMASENSE_SHOP_SIGNUP_ENABLED", "").lower() == "true"
    MAINTENANCE = os.getenv("PHARMASENSE_MAINTENANCE", "").lower() == "true"
    PHASE5_STORE_ID = os.getenv("PHARMASENSE_PHASE5_STORE_ID", "").strip()
    PHASE5_PAYMENT_POLICY = os.getenv("PHARMASENSE_PHASE5_PAYMENT_POLICY", "legacy").strip()
    EXPECTED_STORE_ID = os.getenv("PHARMASENSE_STORE_ID", "").strip()
    TRUSTED_PROXIES = tuple(filter(None, (value.strip() for value in os.getenv("PHARMASENSE_TRUSTED_PROXIES", "").split(","))))
    AUTH_TOKEN_MAX_AGE_SECONDS = int(os.getenv("PHARMASENSE_TOKEN_TTL", "43200"))
    AUTH_IDLE_SECONDS = int(os.getenv("PHARMASENSE_IDLE_TTL", "1800"))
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
    MAX_CONTENT_LENGTH = 512 * 1024
    JSON_SORT_KEYS = False
