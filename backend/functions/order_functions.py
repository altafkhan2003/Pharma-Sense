"""Purchase-order database-function contracts."""
from .errors import DataLayerNotImplemented


def list_purchase_orders(filters: dict, page: int, page_size: int) -> dict:
    """Return paginated order DTOs with supplier name and item count."""
    raise DataLayerNotImplemented("Implement list_purchase_orders() using purchase_orders, purchase_order_items and suppliers.")


def get_purchase_order(order_id: int):
    """Return order header, supplier and line DTOs, or None."""
    raise DataLayerNotImplemented("Implement get_purchase_order() using purchase_orders and purchase_order_items.")


def create_purchase_order(payload: dict, created_by_user_id: int):
    """Insert order header and lines in one transaction; do not increase stock until receipt."""
    raise DataLayerNotImplemented("Implement create_purchase_order() using purchase_orders and purchase_order_items.")


def receive_purchase_order(order_id: int, payload: dict, received_by_user_id: int):
    """Record full/partial receipt, create/update batches and stock movements atomically."""
    raise DataLayerNotImplemented("Implement receive_purchase_order() using purchase_orders, purchase_order_items, medicine_batches and stock_movements.")
