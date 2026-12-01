"""Sales and invoicing database-function contracts."""
from .errors import DataLayerNotImplemented


def list_sales(filters: dict, page: int, page_size: int) -> dict:
    """Return paginated invoice summary DTOs."""
    raise DataLayerNotImplemented("Implement list_sales() using sales and sale_items.")


def get_sale(sale_id: int):
    """Return invoice header and line DTOs, or None."""
    raise DataLayerNotImplemented("Implement get_sale() using sales and sale_items.")


def create_sale(payload: dict, created_by_user_id: int):
    """Create invoice, consume stock FEFO, add stock movements; all in one transaction."""
    raise DataLayerNotImplemented("Implement create_sale() using sales, sale_items, medicine_batches and stock_movements.")
