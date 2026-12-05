"""Bounded, store-wide authentication budgets independent of OTP challenges."""
import hashlib
import hmac
from ipaddress import ip_address, ip_network
import time

from flask import current_app, request

from database.db import transaction
from database import shop_registry

# Window length and maximum accepted attempts by account, source and store.
POLICIES = {
    "login": (300, 10, 30, 300),
    "recovery-send": (900, 4, 15, 150),
    "recovery-resend": (60, 1, None, 150),
    "recovery-confirm": (900, 12, 40, 300),
    "shop-send": (900, 4, 15, 100),
    "shop-resend": (60, 1, None, 100),
    "shop-confirm": (900, 12, 40, 200),
}


def source_address():
    try:
        peer = ip_address(request.remote_addr or "")
    except ValueError:
        return "unknown"

    if peer in current_app.config["TRUSTED_PROXIES"]:
        forwarded = request.headers.get("X-Forwarded-For", "")
        try:
            # Accept one literal client address, as set by the final trusted proxy.
            client = ip_address(forwarded.strip())
            if client.version != 6 or client.scope_id is None:
                peer = client
        except ValueError:
            pass
    if peer.version == 6 and peer.ipv4_mapped:
        peer = peer.ipv4_mapped
    return str(ip_network((peer, 64), strict=False)) if peer.version == 6 else str(peer)


def _bucket(kind, value):
    secret = current_app.secret_key
    if isinstance(secret, str):
        secret = secret.encode()
    return hmac.new(secret, f"auth-limit:{kind}:{value}".encode(), hashlib.sha256).hexdigest()


def admit_attempt(*policies, account, now=None):
    now = int(time.time()) if now is None else now
    source = source_address()
    budgets = []
    for policy in policies:
        span, account_limit, source_limit, global_limit = POLICIES[policy]
        budgets.extend(((policy, "store", span, global_limit),
                        (policy, _bucket("account", account), span, account_limit)))
        if source_limit is not None:
            budgets.append((policy, _bucket("source", source), span, source_limit))

    with (shop_registry.connect(write=True) if shop_registry.enabled() else transaction()) as conn:
        conn.execute("DELETE FROM auth_rate_limits WHERE expires_at <= ?", (now,))
        # Use one clock window for the store, source and account buckets in each
        # policy. The store limit also bounds the number of distinct bucket rows.
        for policy, bucket, span, limit in budgets:
            row = conn.execute(
                "SELECT attempts, expires_at FROM auth_rate_limits WHERE policy = ? AND bucket = ?", (policy, bucket)
            ).fetchone()
            if row and row[0] >= limit:
                return False, row[1] - now
        for policy, bucket, span, _ in budgets:
            expires_at = now + span if policy in ("recovery-resend", "shop-resend") and bucket != "store" else now - now % span + span
            conn.execute("""
                INSERT INTO auth_rate_limits (policy, bucket, expires_at, attempts) VALUES (?, ?, ?, 1)
                ON CONFLICT(policy, bucket) DO UPDATE SET attempts = attempts + 1
            """, (policy, bucket, expires_at))
    return True, 0
