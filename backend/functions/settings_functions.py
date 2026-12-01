"""Store-profile settings database-function contracts."""
from .errors import DataLayerNotImplemented


def get_store_settings():
    """Return the single store profile row; return safe defaults when the table is empty."""
    raise DataLayerNotImplemented("Implement get_store_settings() using store_settings.")


def update_store_settings(payload: dict):
    """Update or insert the single store profile row; return the saved DTO."""
    raise DataLayerNotImplemented("Implement update_store_settings() using store_settings.")
