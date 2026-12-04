"""Replay the original response for writes committed with the same operation key."""
import hashlib
import json

from .errors import DomainConflict


def replayable_write(connection, user_id, operation_key, operation_type, payload, write):
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    request_hash = hashlib.sha256(encoded.encode()).hexdigest()
    previous = connection.execute("""
        SELECT operation_type, request_hash, result_json FROM write_operations
        WHERE user_id = ? AND operation_key = ?
    """, (user_id, operation_key)).fetchone()
    if previous:
        if previous["operation_type"] != operation_type or previous["request_hash"] != request_hash:
            raise DomainConflict("OPERATION_KEY_CONFLICT", "This operation key belongs to a different request. Review the original operation before retrying.")
        return json.loads(previous["result_json"])
    result = write()
    connection.execute("""
        INSERT INTO write_operations (user_id, operation_key, operation_type, request_hash, result_json)
        VALUES (?, ?, ?, ?, ?)
    """, (user_id, operation_key, operation_type, request_hash, json.dumps(result)))
    return result
