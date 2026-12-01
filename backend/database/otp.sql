-- Password-reset OTP storage. OTP values are stored only as keyed hashes.
CREATE TABLE IF NOT EXISTS password_reset_otps (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    otp_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
