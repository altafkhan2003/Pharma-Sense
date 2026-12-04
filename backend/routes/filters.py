"""Validated filters shared by operational lists and reports."""
from flask import request
from functions.errors import InvalidDataError
from .common import positive_number, query_bool, query_choice, query_dates, query_id, query_text

INVENTORY_STATUSES = ("all", "in_stock", "low_stock", "out_of_stock", "expiring_soon", "expired", "archived")
EXPIRY_STATUSES = ("all", "expired", "week", "month", "safe", "expiring_soon", "held")
ORDER_STATUSES = ("all", "open", "processing", "in_transit", "delayed", "received", "partially_received", "cancelled", "short_closed", "unpaid_received")
PAYMENT_STATUSES = ("all", "paid", "pending", "partial", "refunded", "cancelled")
PAYMENT_METHODS = ("Cash", "UPI", "Card", "Credit")


def inventory_filters():
    return {
        "q": query_text(), "category": query_text("category", 100) or None,
        "status": query_choice("status", INVENTORY_STATUSES, "all"),
        "includeInactive": query_bool("includeInactive", False),
        "supplier": query_text("supplier", 120), "inStock": query_bool("inStock"),
    }


def order_filters():
    return {
        "q": query_text(), "supplierId": query_id("supplierId"),
        "status": query_choice("status", ORDER_STATUSES, "all"),
        "supplier": query_text("supplier", 120), **query_dates(),
    }


def sales_filters(status_key="paymentStatus"):
    amounts = {key: positive_number(request.args[key], key, allow_zero=True)
               for key in ("minAmount", "maxAmount") if key in request.args}
    if amounts.get("minAmount", 0) > amounts.get("maxAmount", float("inf")):
        raise InvalidDataError("Minimum amount must be on or below the maximum amount.")
    return {
        **amounts, "medicineId": query_id("medicineId"),
        "medicine": query_text("medicine", 180), "customer": query_text("customer", 160),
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
