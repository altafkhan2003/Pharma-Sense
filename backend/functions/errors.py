"""Shared exceptions raised by the database-function layer."""


class RecordNotFound(LookupError):
    pass


class ConflictError(ValueError):
    pass


class InvalidDataError(ValueError):
    pass


class InsufficientStockError(ValueError):
    pass
