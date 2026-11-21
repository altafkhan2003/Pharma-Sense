"""Dashboard and reports database-function contracts."""
from .errors import DataLayerNotImplemented


def get_dashboard_summary(filters: dict) -> dict:
    """Return dashboard KPI values, weekly sales series, low-stock and expiry summaries."""
    raise DataLayerNotImplemented("Implement get_dashboard_summary() using medicines, batches, sales and orders.")


def get_report(report_type: str, filters: dict, page: int, page_size: int) -> dict:
    """Return {items,total,summary} for inventory, sales or orders report."""
    raise DataLayerNotImplemented("Implement get_report() using the relevant project tables.")
