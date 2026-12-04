"""Build a new store from the schema and an optional medicine catalogue."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from .migrations import migrate, open_existing

DIRECTORY = Path(__file__).resolve().parent
SCHEMA = DIRECTORY / "schema.sql"
BUNDLED_CATALOGUE = DIRECTORY / "pharmasense_updated.db"


def initialize(destination, source):
    if source and not source.is_file():
        raise FileNotFoundError(f"Catalogue source does not exist: {source}")
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Publish the database only after the schema and import are complete.
    # A competing initializer or an existing store always keeps its file.
    with TemporaryDirectory(prefix=".pharmasense-init-", dir=destination.parent) as temporary:
        staged = Path(temporary) / "store.sqlite3"
        staged.touch(mode=0o600, exist_ok=False)
        with closing(open_existing(staged)) as conn, conn:
            conn.executescript(SCHEMA.read_text(encoding="utf-8"))
            if source:
                conn.execute("ATTACH DATABASE ? AS catalogue", (source.as_uri() + "?mode=ro",))
                conn.execute("""
                    INSERT INTO medicines (id, sku, name, brand, category, dosage_form, package_quantity,
                        package_unit, base_unit, unit, selling_price, minimum_stock, description,
                        hsn_code, is_active, created_at)
                    SELECT id, sku, name, brand, category, dosage_form,
                        CASE WHEN package_unit = 'bottle' THEN 1 ELSE package_quantity END,
                        package_unit,
                        CASE WHEN package_unit = 'bottle' THEN 'bottle' ELSE base_unit END,
                        COALESCE(package_unit, unit),
                        selling_price, minimum_stock,
                        CASE WHEN package_unit = 'bottle' AND package_quantity IS NOT NULL
                                 AND base_unit IS NOT NULL AND lower(base_unit) <> 'bottle'
                            THEN trim(COALESCE(description || ' ', '') || package_quantity || ' ' || base_unit || ' per bottle')
                            ELSE description END,
                        hsn_code, is_active, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                    FROM catalogue.medicines
                    WHERE NULLIF(trim(package_unit), '') IS NOT NULL
                """)
        migrate(staged)
        destination.hardlink_to(staged)
