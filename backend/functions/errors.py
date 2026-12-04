"""Shared exceptions raised by the database-function layer."""


class RecordNotFound(LookupError):
    pass


class ConflictError(ValueError):
    pass


class OwnerAlreadyExists(ConflictError):
    pass


class InvalidDataError(ValueError):
    pass


class InsufficientStockError(ValueError):
    pass


class DomainConflict(ConflictError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code



class PermissionDenied(Exception):
    pass
