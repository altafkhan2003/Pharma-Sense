"""Runtime configuration for the PharmaSense API."""
from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent


class Config:
    SECRET_KEY = os.getenv("PHARMASENSE_SECRET_KEY", "dev-only-change-this-secret")
    DATABASE = os.getenv(
        "PHARMASENSE_DATABASE",
        str(BASE_DIR / "database" / "pharmasense_updated.db"),
    )
    AUTH_TOKEN_MAX_AGE_SECONDS = int(os.getenv("PHARMASENSE_TOKEN_TTL", "43200"))
    DATA_LAYER_READY = os.getenv("PHARMASENSE_DATA_LAYER_READY", "false").lower() == "true"
    CORS_ORIGINS = [
        value.strip()
        for value in os.getenv(
            "PHARMASENSE_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if value.strip()
    ]
    JSON_SORT_KEYS = False
