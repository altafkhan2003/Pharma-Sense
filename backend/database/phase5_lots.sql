ALTER TABLE medicine_batches ADD COLUMN quality_status TEXT NOT NULL DEFAULT 'available'
    CHECK (quality_status IN ('available', 'held', 'disposed'));

CREATE TABLE batch_quality_events (
    id INTEGER PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('hold', 'release', 'dispose', 'recall')),
    hold_kind TEXT NOT NULL CHECK (hold_kind IN ('quality', 'recall', 'expired')),
    source_reference TEXT NOT NULL,
    units_before INTEGER NOT NULL CHECK (units_before >= 0),
    units_after INTEGER NOT NULL CHECK (units_after >= 0),
    recorded_at TEXT NOT NULL
);

CREATE INDEX batch_quality_events_batch ON batch_quality_events(batch_id, id);
CREATE INDEX batch_quality_held ON medicine_batches(expiry_date, id) WHERE quality_status = 'held';

CREATE TRIGGER batch_quality_event_no_update BEFORE UPDATE ON batch_quality_events
BEGIN
    SELECT RAISE(ABORT, 'Batch quality evidence is append-only');
END;

CREATE TRIGGER batch_quality_event_no_delete BEFORE DELETE ON batch_quality_events
BEGIN
    SELECT RAISE(ABORT, 'Batch quality evidence is append-only');
END;

CREATE TRIGGER batch_quality_event_no_replace BEFORE INSERT ON batch_quality_events
WHEN EXISTS (SELECT 1 FROM batch_quality_events WHERE id = NEW.id)
BEGIN
    SELECT RAISE(ABORT, 'Batch quality evidence is append-only');
END;

CREATE TRIGGER batch_quality_stock_guard BEFORE UPDATE OF quality_status, quantity_on_hand, stock_in_base_units ON medicine_batches
WHEN (OLD.quality_status = 'disposed' AND (NEW.quality_status <> 'disposed' OR NEW.stock_in_base_units <> 0))
    OR (OLD.quality_status = 'held' AND NEW.quality_status <> 'disposed'
        AND NEW.stock_in_base_units <> OLD.stock_in_base_units)
    OR (NEW.quality_status = 'disposed' AND (OLD.quality_status = 'available' OR NEW.stock_in_base_units <> 0))
    OR (OLD.quality_status = 'available' AND NEW.quality_status = 'held'
        AND NEW.stock_in_base_units <> OLD.stock_in_base_units)
BEGIN
    SELECT RAISE(ABORT, 'Held and disposed stock require a batch quality operation');
END;

CREATE TRIGGER batch_quality_no_reidentify BEFORE UPDATE OF medicine_id, batch_number, expiry_date ON medicine_batches
WHEN OLD.quality_status <> 'available'
    AND (NEW.medicine_id <> OLD.medicine_id OR NEW.batch_number <> OLD.batch_number OR NEW.expiry_date <> OLD.expiry_date)
BEGIN
    SELECT RAISE(ABORT, 'A held or disposed batch cannot change identity');
END;

CREATE TRIGGER batch_quality_insert_guard BEFORE INSERT ON medicine_batches
WHEN NEW.quality_status <> 'available'
BEGIN
    SELECT RAISE(ABORT, 'Record batch quality through a batch quality operation');
END;

CREATE TRIGGER batch_quality_no_sale BEFORE INSERT ON sale_items
WHEN EXISTS (
    SELECT 1 FROM medicine_batches WHERE id = NEW.medicine_batch_id AND quality_status <> 'available'
)
BEGIN
    SELECT RAISE(ABORT, 'Held and disposed batches are unavailable for sale');
END;

CREATE TRIGGER batch_quality_no_receipt BEFORE INSERT ON purchase_receipt_items
WHEN EXISTS (
    SELECT 1 FROM medicine_batches WHERE id = NEW.batch_id AND quality_status <> 'available'
)
BEGIN
    SELECT RAISE(ABORT, 'Held and disposed batches cannot receive stock');
END;
