ALTER TABLE users ADD COLUMN email_verified_at INTEGER;
ALTER TABLE account_verifications ADD COLUMN verified_at INTEGER;
