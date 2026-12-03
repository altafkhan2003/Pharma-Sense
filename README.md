# PharmaSense

PharmaSense is a single-store pharmacy application. React and Vite provide the interface, Flask handles accounts and store operations, and SQLite stores the catalogue, batches, suppliers, purchase orders, receipts, and invoices.

## Install

Use Node.js 20.19+ on the 20.x line or Node.js 22.12+, npm, and Python 3.11+ with `venv` support. Run these commands from the repository root on the `first-run` branch.

```bash
npm ci

export PHARMASENSE_DIR="$HOME/.local/share/pharmasense"
mkdir -p -m 700 "$PHARMASENSE_DIR"
python3 -m venv "$PHARMASENSE_DIR/venv"
"$PHARMASENSE_DIR/venv/bin/python" -m pip install -r backend/requirements.txt

export PHARMASENSE_PYTHON="$PHARMASENSE_DIR/venv/bin/python"
export PHARMASENSE_DATABASE="$PHARMASENSE_DIR/pharmasense.sqlite3"
```

## First launch

Share the project with `backend/database/pharmasense_updated.db` included. Each recipient installs the dependencies and starts the API and frontend as described below. When the API first opens a new store, it imports the bundled medicine catalogue into a local SQLite file. The store starts with zero stock and no accounts or transactions.

Configure the mail sender using [GMAIL_OTP_SETUP.txt](GMAIL_OTP_SETUP.txt). On the computer running PharmaSense, choose **Register** from the landing page, enter a name, email and password of at least eight characters, and confirm the emailed code. Sign in with the verified account. Later launches open Login directly. In **Users**, the owner can add staff with a phone number and email verification. Enter the email in **Add staff**, choose **Verify email**, then confirm the code before creating the account. The **Users** table shows verified and unverified addresses.

The default store location is `%LOCALAPPDATA%\PharmaSense\pharmasense.sqlite3` on Windows and `$XDG_DATA_HOME/pharmasense/pharmasense.sqlite3` on Linux, with `~/.local/share` as the Linux data-directory fallback. An existing legacy store under `backend/database/` is used if no path is configured. Use `PHARMASENSE_DATABASE` for a different store. Share the bundled catalogue and keep the live store file private.

### Optional manual initialization

Use the initializer when preparing an empty or demo store. It refuses to overwrite an existing file.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py initialize \
  --database "$PHARMASENSE_DATABASE" \
  --catalogue backend/database/pharmasense_updated.db
```

The bundled catalogue imports medicines with a pack unit and sets opening stock to zero. It imports no accounts, batches, or transactions. To start with an empty catalogue, omit `--catalogue`. Review the imported pack sizes and selling prices before use. GST starts unverified. Set each verified rate in **Stock Management → Medicine Details → Edit catalogue entry**. A blank rate requires verification before a sale. Enter `0` for a verified zero rate.

### Optional demo stock

Use a separate database for demos. Run the stock seed after catalogue initialization and before provisioning accounts.

```bash
DEMO_DATABASE="$PHARMASENSE_DIR/pharmasense-demo.sqlite3"
"$PHARMASENSE_PYTHON" backend/manage.py initialize \
  --database "$DEMO_DATABASE" \
  --catalogue backend/database/pharmasense_updated.db
"$PHARMASENSE_PYTHON" backend/manage.py seed-demo-stock --database "$DEMO_DATABASE" --seed 42
```

Every active medicine gets one synthetic batch and an opening stock movement. The seed produces low and healthy pack quantities and dates across expired, expiring soon, and later batches. Running the seeder on the same date with the same seed reproduces the same stock. If the store already has batches, rerunning the command leaves them and their movement history intact. To use the demo in the app, start the API with `PHARMASENSE_DATABASE` set to that path and create the demo administrator on first launch.

## Upgrade an existing SQLite store

Stop the API and back up the configured store database with SQLite's backup command. Run the migration against that same store file, then restart the API.

```bash
"$PHARMASENSE_PYTHON" - "$PHARMASENSE_DATABASE" "$PHARMASENSE_DIR/pharmasense-before-upgrade.sqlite3" <<'PYTHON'
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

source, backup = (Path(arg).resolve() for arg in sys.argv[1:])
with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as original:
    with backup.open("xb"):
        backup.chmod(0o600)
    with closing(sqlite3.connect(backup)) as copy:
        original.backup(copy)
PYTHON
"$PHARMASENSE_PYTHON" backend/manage.py migrate --database "$PHARMASENSE_DATABASE"
```

The migration is repeatable and adds account permissions, session revisions, receipt history, a record of completed write operations, password-reset and provisioning challenge storage, settlement and supplier payment records, invoice line unit snapshots, and email verification status. Existing accounts, medicine and batch IDs, invoices, orders, and stock movements are preserved. Existing staff keep their default access until an owner changes it. Earlier receipts are shown through recorded stock movements where available. Fresh databases are initialized at the current schema version.

## Optional terminal setup for the first owner

For a hosted installation, initialize the store and provision its first owner from the server terminal before exposing the app.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py provision \
  --database "$PHARMASENSE_DATABASE" \
  --name "Pharmacy Owner" --email owner@example.com --role owner
```

The CLI prompts for an owner password of 8–256 characters. For staff terminal provisioning, use `--role staff --phone "PHONE"`. After signing in, use **Users** to add staff, review the default permissions before saving, edit accounts, reset passwords, or deactivate accounts. Resetting a password or deactivating a user revokes existing sessions. Deactivation preserves attribution on invoices, purchase orders, and stock movements. The last active owner cannot be deactivated.

Owners have full access and can edit the store profile. Reports and CSV downloads require the report permission and access to the corresponding area. Receiving requires purchase order viewing and receiving permissions. Catalogue changes and stock adjustments require inventory viewing and the corresponding action permission. Opening stock also requires stock adjustment permission. Staff who can create sales or orders can use the catalogue and supplier lookups needed for those operations.

### Gmail verification and recovery

To enable first-run registration, staff verification, and password reset codes, configure the API mail sender as described in [GMAIL_OTP_SETUP.txt](GMAIL_OTP_SETUP.txt). Store the mail credentials outside Git. The owner can still reset staff passwords in **Users**.

### Optional demo accounts

Run this only on a demo or test store where you want the four shared-password accounts.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py seed-demo-users --database "$PHARMASENSE_DATABASE"
```

Altaf, Nancy, Meera, and Rohan can sign in with `altaf@example.test`, `nancy@example.test`, `meera@example.test`, and `rohan@example.test` respectively. Each new demo account starts with password `123456`. Running the command again preserves existing accounts and passwords.

## Run the application

Generate the API signing key once and reuse it across workers and restarts. Replacing it invalidates existing sessions.

```bash
if [ ! -s "$PHARMASENSE_DIR/secret.key" ]; then
  (umask 077; "$PHARMASENSE_PYTHON" -c 'import secrets; print(secrets.token_hex(32))' > "$PHARMASENSE_DIR/secret.key")
fi
export PHARMASENSE_SECRET_KEY="$(cat "$PHARMASENSE_DIR/secret.key")"

"$PHARMASENSE_PYTHON" backend/app.py
```

In a second terminal, start Vite.

```bash
npm run dev -- --host 127.0.0.1 --port 5175 --strictPort
```

Open [PharmaSense](http://127.0.0.1:5175) to create the administrator for a new store or sign in to an existing store. The [API readiness endpoint](http://127.0.0.1:7000/api/health) returns HTTP 200 when the SQLite store has the required schema and is available for writes. An unusable file or outdated schema returns HTTP 503. Set `PHARMASENSE_AUTO_INITIALIZE_DATABASE=false` if your deployment requires a pre-existing store file.

### Run on Windows

From PowerShell in the project directory, install the dependencies and start the API.

```powershell
npm ci
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe backend\app.py
```

In a second PowerShell window in the project directory, run `npm run dev -- --host 127.0.0.1 --port 5175 --strictPort` and open [PharmaSense](http://127.0.0.1:5175).

### Extended Windows demo

Use the separate fictional source `outputs\pharma_sense_extended.sqlite3` (or provide its path with `--source`). From PowerShell in a fresh checkout, with Node.js and Python installed:

```powershell
npm ci
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
```

Fill in the Gmail and signing key values before starting Flask.

```powershell
$env:PHARMASENSE_DATABASE = Join-Path $env:LOCALAPPDATA "PharmaSense\extended-demo.sqlite3"
.\.venv\Scripts\python.exe backend\manage.py import-extended-demo --database "$env:PHARMASENSE_DATABASE" --source "outputs\pharma_sense_extended.sqlite3"
.\.venv\Scripts\python.exe backend\app.py
```

The importer takes a new destination. It reports 2,060 medicines, 1,264 imported opening batches, 296 held batch SKUs, and the missing source GST, cost, and supplier fields. Source quantities are treated as pack counts for batches with known pack types. The 500 unpriced medicines are catalogue-only. Source data and the normal store remain separate from the demo. To use an already generated demo file, copy it to the path in `PHARMASENSE_DATABASE` and skip the import command. The import report names the fictional 10-tablet fixture and the app shows **Demo Supplier (Fictional)**. The fixture prices and GST rate are only for rehearsal.

In another PowerShell window run `npm run dev -- --host 127.0.0.1 --port 5175 --strictPort`. Open [PharmaSense](http://127.0.0.1:5175) and verify the first administrator using a real inbox. Sell two loose tablets from the reported fixture and show eight remaining in Stock. Use one tablet each for three Credit invoices with a customer name and phone, then clear them by Cash, UPI and Card. When ordering that fixture, confirm the ₹60 per-pack purchase cost fills in. Create a verified staff account with only inventory viewing and confirm that Add Medicine is unavailable.

### Frontend and API configuration

The frontend defaults to `http://127.0.0.1:7000`. Set `VITE_API_BASE_URL` before starting Vite or building to use a different API origin. Configure `PHARMASENSE_CORS_ORIGINS` on the API as a comma-separated list of allowed frontend origins. For a production build, serve `dist/` with an `index.html` fallback for application routes. Run Flask with a WSGI server and supply the same database path and signing key.

## Store workflows

Create a supplier and purchase order in **Suppliers** or **Order Management**. Open the order and select **Receive Stock**. Enter whole packs and batch details for the lines being received. Use multiple receipts when a line arrives in separate batches. The order shows outstanding packs, receipt history, and whether receiving is partial or complete. Creating an order leaves stock unchanged.

In **Medicine Details**, use **Adjust stock** on a batch to add or remove whole packs with a reason. The movement history includes base-unit changes, the user, timestamp, and available references. Sales allocate whole packs or configured loose units from the earliest unexpired stock first. Credit sales require the customer’s name and phone. Open the invoice and use **Clear Credit** to record its full outstanding balance. Orders can be marked **In Transit** or cancelled before receiving stock. After final receipt, authorized staff can record the full supplier payment on the order. The saved invoice shows the server-calculated subtotal, GST, and total.

Low Stock means sellable stock with the complete-pack count below the configured minimum. Out of Stock means zero sellable packs or loose units and includes medicines with expired stock only. Expiring Soon covers batches with positive stock due today through 30 days from today, inclusive. A medicine can appear in both Low Stock and Expiring Soon. Stock, Dashboard, and Reports count affected medicines, while the Expiry table lists individual batches. Expiry also shows the affected medicine count.

When **Confirm discard** is enabled, New Sale and in-app navigation away from an unfinished sale offer **Keep editing** or **Discard sale**. When disabled, those actions discard the draft immediately. Drafts are kept in memory until the sale is saved, discarded, the page reloads, or the user logs out.

API clients must send a unique `Idempotency-Key` header for each intended sale, receipt, or adjustment. Retry the same request with the same key after a lost response to recover the original result. Use a fresh key for each separate transaction, even when the values are identical.

## Verify

```bash
npm test
npm run build
(cd backend && "$PHARMASENSE_PYTHON" -m unittest discover -s tests -v)

npx playwright install chromium
npm run test:smoke
```

The Flask tests and browser smoke test use temporary SQLite databases and capture verification emails with a test sender. The smoke test starts Flask and Vite on local ports and exercises the real API with the bundled catalogue. It verifies staff access changes, partial and final receipts, retry after a lost response, stock adjustment, a saved sale, dashboard totals, and filtered and multi-page CSV downloads. Set `PHARMASENSE_CHROMIUM_EXECUTABLE` to an installed Chrome or Chromium executable to run the smoke test with that browser.
