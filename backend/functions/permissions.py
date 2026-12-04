"""Capabilities shared by the account API and protected endpoints."""
import json

PERMISSIONS = {
    "inventory.view": "View inventory and expiry",
    "inventory.change": "Change catalogue entries and add batches",
    "stock.adjust": "Adjust batch stock",
    "sales.view": "View sales and invoices",
    "sales.create": "Create sales",
    "orders.view": "View purchase orders",
    "orders.create": "Create purchase orders",
    "orders.receive": "Receive purchase orders",
    "suppliers.manage": "Manage suppliers",
    "reports.view": "View and export reports",
}


PAYMENT_PERMISSIONS = {
    "payments.credit": "Record full customer credit settlements",
    "payments.supplier": "Record full approved supplier payments",
}
ALL_PERMISSIONS = {**PERMISSIONS, **PAYMENT_PERMISSIONS}


def effective_permissions(user):
    if user["role"] == "owner" or user["permissions_json"] is None:
        return list(PERMISSIONS)
    return json.loads(user["permissions_json"])
