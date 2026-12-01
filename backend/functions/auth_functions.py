"""Authentication database-function contracts. Do not put Flask request logic here."""
from .errors import DataLayerNotImplemented


def create_user(full_name: str, email: str, password_hash: str, phone: str | None, role: str = "owner"):
    """Insert a user and return a public user dict (never return password_hash)."""
    raise DataLayerNotImplemented("Implement create_user() using the users table.")


def get_user_by_email(email: str):
    """Return a user row including password_hash for login verification, or None."""
    raise DataLayerNotImplemented("Implement get_user_by_email() using the users table.")


def get_user_by_id(user_id: int):
    """Return an active public user dict, or None."""
    raise DataLayerNotImplemented("Implement get_user_by_id() using the users table.")


def set_last_login(user_id: int) -> None:
    """Update users.last_login_at for the supplied user."""
    raise DataLayerNotImplemented("Implement set_last_login() using the users table.")
