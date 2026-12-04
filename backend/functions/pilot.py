"""Opt in a single verified store without changing other stores' workflows."""
from flask import current_app

from database.db import get_db_connection, store_identity


def phase5_enabled():
    expected = current_app.config["PHASE5_STORE_ID"]
    return bool(expected and expected == store_identity(get_db_connection()))


def payment_policy():
    return current_app.config["PHASE5_PAYMENT_POLICY"] if phase5_enabled() else "legacy"
