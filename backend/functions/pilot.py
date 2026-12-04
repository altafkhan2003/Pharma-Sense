"""Opt in a single verified store without changing other stores' workflows."""
from flask import current_app

from database.db import get_db_connection, store_identity


def phase5_enabled():
    expected = current_app.config["PHASE5_STORE_ID"]
    return bool(expected and expected == store_identity(get_db_connection()))


def payment_policy():
    policy = current_app.config["PHASE5_PAYMENT_POLICY"]
    return policy if policy == "legacy" or phase5_enabled() else "unavailable"


def payment_pilot_active():
    return payment_policy() in ("prepare", "enforce")
