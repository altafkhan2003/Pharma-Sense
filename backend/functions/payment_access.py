"""Pilot payment grants are explicit and checked under the settlement write lock."""
from .errors import PermissionDenied
from .permissions import effective_permissions
from .pilot import payment_policy


LEGACY_GRANTS = {
    "payments.credit": ("sales.view", "sales.create"),
    "payments.supplier": ("orders.view", "suppliers.manage"),
}


def require_payment_access(connection, actor, capability):
    policy = payment_policy()
    if policy == "unavailable":
        raise PermissionDenied("The configured pilot store does not match this store. Settlement is unavailable.")
    user = connection.execute("""
        SELECT role, permissions_json FROM users WHERE id = ? AND lower(status) = 'active'
    """, (actor,)).fetchone()
    if user:
        if user["role"] == "owner":
            return
        grants = effective_permissions(user)
        view, legacy = LEGACY_GRANTS[capability]
        required = capability if policy == "enforce" else legacy
        if view in grants and required in grants:
            return
    raise PermissionDenied("Your account does not have the required settlement permission.")
