"""Supplier database-function contracts."""
from .errors import DataLayerNotImplemented


def list_suppliers(filters: dict, page: int, page_size: int) -> dict:
    """Return supplier DTOs with derived order totals, last order and pending-order flag."""
    raise DataLayerNotImplemented("Implement list_suppliers() using suppliers and purchase_orders.")


def get_supplier(supplier_id: int):
    """Return one supplier DTO or None."""
    raise DataLayerNotImplemented("Implement get_supplier() using suppliers and purchase_orders.")


def create_supplier(payload: dict):
    """Insert supplier; generate a unique supplier_code; return DTO."""
    raise DataLayerNotImplemented("Implement create_supplier() using suppliers.")


def update_supplier(supplier_id: int, payload: dict):
    """Update supplier fields; return DTO or None."""
    raise DataLayerNotImplemented("Implement update_supplier() using suppliers.")
