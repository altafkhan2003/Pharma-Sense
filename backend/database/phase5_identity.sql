CREATE TABLE medicine_identities (
    medicine_id INTEGER PRIMARY KEY REFERENCES medicines(id),
    strength TEXT,
    active_ingredient TEXT,
    barcode TEXT COLLATE NOCASE UNIQUE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    source_reference TEXT NOT NULL,
    reviewed_by INTEGER NOT NULL REFERENCES users(id),
    reviewed_at TEXT NOT NULL
);

CREATE TRIGGER medicine_barcode_pack_guard BEFORE UPDATE OF package_quantity, package_unit, base_unit ON medicines
WHEN (NEW.package_quantity IS NOT OLD.package_quantity OR NEW.package_unit IS NOT OLD.package_unit
    OR NEW.base_unit IS NOT OLD.base_unit) AND EXISTS (
        SELECT 1 FROM medicine_identities WHERE medicine_id = OLD.id AND barcode IS NOT NULL
    )
BEGIN
    SELECT RAISE(ABORT, 'Remove the reviewed barcode before changing its pack definition');
END;
