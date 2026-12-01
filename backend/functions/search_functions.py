"""Global search database-function contract."""
from .errors import DataLayerNotImplemented


def search_records(query: str, limit: int = 10) -> list[dict]:
    """Return mixed DTOs: {type, id, title, subtitle}; medicine and invoice only for current UI."""
    raise DataLayerNotImplemented("Implement search_records() using medicines and sales.")
