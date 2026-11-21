"""Shared exceptions raised by the database-function layer."""


class DataLayerNotImplemented(RuntimeError):
    """Raised while a route is ready but its database function is not filled."""


class RecordNotFound(LookupError):
    pass


class ConflictError(ValueError):
    pass


class InvalidDataError(ValueError):
    pass


class InsufficientStockError(ValueError):
    pass
