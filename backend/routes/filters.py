"""Validated filters shared by operational lists and reports."""
from .common import query_bool, query_choice, query_dates, query_id, query_text

INVENTORY_STATUSES = ("all", "in_stock", "low_stock", "out_of_stock", "expiring_soon", "expired")
EXPIRY_STATUSES = ("all", "expired", "week", "month", "safe", "expiring_soon")
ORDER_STATUSES = ("all", "processing", "in_transit", "delayed", "received", "partially_received", "cancelled")
PAYMENT_STATUSES = ("all", "paid", "pending", "partial", "refunded", "cancelled")
PAYMENT_METHODS = ("Cash", "UPI", "Card", "Credit")


def inventory_filters():
    return {
        "q": query_text(), "category": query_text("category", 100) or None,
        "status": query_choice("status", INVENTORY_STATUSES, "all"),
        "includeInactive": query_bool("includeInactive", False),
    }


def order_filters():
    return {
        "q": query_text(), "supplierId": query_id("supplierId"),
        "status": query_choice("status", ORDER_STATUSES, "all"), **query_dates(),
    }


def sales_filters(status_key="paymentStatus"):
    return {
        "q": query_text(), "paymentStatus": query_choice(status_key, PAYMENT_STATUSES, "all"),
        "paymentMethod": query_choice("paymentMethod", PAYMENT_METHODS + tuple(x.lower() for x in PAYMENT_METHODS)),
        **query_dates(),
    }


def expiry_filters():
    from flask import request
    from .common import positive_int
    days = request.args.get("days")
    return {
        "q": query_text(), "status": query_choice("status", EXPIRY_STATUSES, "all"),
        "days": positive_int(days, "days", allow_zero=True, maximum=36_500) if days is not None else None,
    }
