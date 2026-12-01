"""Medicine, batch, expiry and stock function contracts."""
from .errors import DataLayerNotImplemented


def list_medicines(filters: dict, page: int, page_size: int) -> dict:
    """Return {items: [medicine DTO], total: int}; active medicines only by default."""
    raise DataLayerNotImplemented("Implement list_medicines() using medicines and medicine_batches.")


def get_medicine(medicine_id: int):
    """Return one medicine DTO with aggregated stock and its preferred batch summary, or None."""
    raise DataLayerNotImplemented("Implement get_medicine() using medicines and medicine_batches.")


def create_medicine(payload: dict, performed_by_user_id: int):
    """Create a medicine and its opening batch/movement in one transaction; return DTO."""
    raise DataLayerNotImplemented("Implement create_medicine() using medicines, medicine_batches and stock_movements.")


def update_medicine(medicine_id: int, payload: dict, performed_by_user_id: int):
    """Update editable medicine catalogue fields; return updated DTO or None."""
    raise DataLayerNotImplemented("Implement update_medicine() using medicines.")


def deactivate_medicine(medicine_id: int, performed_by_user_id: int) -> bool:
    """Soft-deactivate via medicines.is_active=0; return False if not found."""
    raise DataLayerNotImplemented("Implement deactivate_medicine() using medicines.")


def list_medicine_batches(medicine_id: int) -> list[dict]:
    """Return all batch DTOs for one medicine, including expiry and stock quantities."""
    raise DataLayerNotImplemented("Implement list_medicine_batches() using medicine_batches.")


def create_medicine_batch(medicine_id: int, payload: dict, performed_by_user_id: int):
    """Add a batch and opening stock movement atomically; return batch DTO."""
    raise DataLayerNotImplemented("Implement create_medicine_batch() using medicine_batches and stock_movements.")


def list_expiry_alerts(filters: dict, page: int, page_size: int) -> dict:
    """Return paginated expiry DTOs plus counts for expired/week/month/safe."""
    raise DataLayerNotImplemented("Implement list_expiry_alerts() using medicine_batches and medicines.")


def create_stock_adjustment(payload: dict, performed_by_user_id: int):
    """Adjust one batch's stock and insert stock_movements row in one transaction."""
    raise DataLayerNotImplemented("Implement create_stock_adjustment() using medicine_batches and stock_movements.")


def list_stock_movements(filters: dict, page: int, page_size: int) -> dict:
    """Return movement history joined to medicine, batch and user information."""
    raise DataLayerNotImplemented("Implement list_stock_movements() using stock_movements.")
