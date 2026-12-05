# PharmaSense

PharmaSense is a pharmacy application with a standalone mode and a hosted mode for separate shop workspaces. React and Vite provide the interface, Flask handles accounts and store operations, and SQLite stores the catalogue, batches, suppliers, purchase orders, receipts, and invoices. See the [hosted shop runbook](HOSTED_SHOPS.md) for self-service registration and backups.

## Install

Use Node.js 24.16 or a later 24.x patch release, npm, and Python 3.14.4 with `venv` support for the release setup. Run these commands from the repository root on the `first-run` branch.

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

Keep the bundled catalogue at `backend/database/pharmasense_updated.db`. For a deliberate new store, create its SQLite file once before starting the API.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py initialize \
  --database "$PHARMASENSE_DATABASE" \
  --catalogue backend/database/pharmasense_updated.db
```

The initializer refuses an existing destination. It imports medicines with a pack unit and creates a store with zero stock and no accounts or transactions. Omit `--catalogue` for an empty catalogue. Before selling, review the pack definitions and catalogue prices in **Stock Management → Medicine Details**, enter verified GST rates, and approve the prices of lots you intend to sell. Enter `0` for verified zero GST.

Configure the sender using [GMAIL_OTP_SETUP.txt](GMAIL_OTP_SETUP.txt). From the computer running PharmaSense, choose **Register**, enter a name, email and password of at least eight characters, and confirm the emailed code. Later launches go to sign-in. An owner adds staff in **Users** by verifying the email and selecting the staff account’s permissions.

Set an absolute `PHARMASENSE_DATABASE` for the store your service should open. Without it, the application looks for a legacy store under `backend/database/`, then the platform data path. The default data path is `%LOCALAPPDATA%\PharmaSense\pharmasense.sqlite3` on Windows and `$XDG_DATA_HOME/pharmasense/pharmasense.sqlite3` on Linux, with `~/.local/share` as the Linux fallback.

### Approved inventory handoff

Use the [inventory import runbook](INVENTORY_IMPORT.md) to extract or receive the exact approved main-branch source, verify its checksum, and rehearse a preview and replay on a copy.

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

Schedule a maintenance window and run the [Phase 1 migration and restore runbook](PHASE_1_ROLLOUT.md). Schema v6 preserves posted amounts, record IDs, and the values of existing staff grants. The Phase 1 upgrade requires a fresh sign-in. For historical v7 changes, see the [Phase 2 rollout guide](PHASE_2_ROLLOUT.md). Use the [Phase 4 rollout guide](PHASE_4_ROLLOUT.md) for integrity preflight, business timezone, backup and restore. See the [Phase 6 release record](PHASE_6_RELEASE.md) for the current verification and deployment gates. The current schema is v12. See the [Phase 5 pilot guide](PHASE_5_ROLLOUT.md) for store-specific lot controls, identity review and staged payment grants.

## Optional terminal setup for the first owner

For a hosted installation, initialize the store and provision its first owner from the server terminal before exposing the app.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py provision \
  --database "$PHARMASENSE_DATABASE" \
  --name "Pharmacy Owner" --email owner@example.com --role owner
```

The CLI prompts for an owner password of 8–256 characters. For staff terminal provisioning, use `--role staff --phone "PHONE"` and repeat `--grant` for each chosen capability, or specify `--no-grants`. After signing in, use **Users** to add staff, choose the account’s permissions before saving, edit accounts, reset passwords, or deactivate accounts. Resetting a password or deactivating a user revokes existing sessions. Deactivation preserves attribution on invoices, purchase orders, and stock movements. The last active owner cannot be deactivated.

Owners have full access and can edit the store profile. Reports and CSV downloads require the report permission and access to the corresponding area. Receiving requires purchase order viewing and receiving permissions. Catalogue changes and stock adjustments require inventory viewing and the corresponding action permission. Opening stock also requires stock adjustment permission. Staff who can create sales or orders can use the catalogue and supplier lookups needed for those operations.

### Gmail verification and recovery

To enable first-run registration, staff verification, and password reset codes, configure the API mail sender as described in [GMAIL_OTP_SETUP.txt](GMAIL_OTP_SETUP.txt). Store the mail credentials outside Git. The owner can still reset staff passwords in **Users**.

### Optional demo accounts

Run this only on a demo or test store where you want the four shared-password accounts.

```bash
"$PHARMASENSE_PYTHON" backend/manage.py seed-demo-users --database "$PHARMASENSE_DATABASE"
```

Altaf, Nancy, Meera, and Rohan can sign in with `altaf@example.test`, `nancy@example.test`, `meera@example.test`, and `rohan@example.test` respectively. Each new demo account starts with password `123456` and an empty grant list. Running the command again preserves existing accounts and passwords.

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

Open [PharmaSense](http://127.0.0.1:5175) to create the administrator for a new store or sign in to an existing store. The API opens an existing database only. If startup fails, check the configured path and signing key, or follow the restore instructions. The [API readiness endpoint](http://127.0.0.1:7000/api/health) checks the schema and write path. Set `PHARMASENSE_STORE_ID` from the preflight report to pin the service to the expected store.

### Run on Windows

From PowerShell in the project directory, install the dependencies and configure the absolute database path and persistent signing key.

```powershell
npm ci
py -3.14 -m venv .venv
$PharmaPython = ".\.venv\Scripts\python.exe"
& $PharmaPython -m pip install -r backend\requirements.txt
$PharmaData = Join-Path $env:LOCALAPPDATA "PharmaSense"
New-Item -ItemType Directory -Force $PharmaData | Out-Null
$env:PHARMASENSE_DATABASE = Join-Path $PharmaData "pharmasense.sqlite3"
$PharmaKey = Join-Path $PharmaData "secret.key"
if (!(Test-Path $PharmaKey)) {
    & $PharmaPython -c "import secrets; print(secrets.token_hex(32))" | Set-Content -Encoding Ascii $PharmaKey
}
$env:PHARMASENSE_SECRET_KEY = (Get-Content -Raw $PharmaKey).Trim()
```

For a deliberate new store, run `& $PharmaPython backend\manage.py initialize --database "$env:PHARMASENSE_DATABASE" --catalogue backend\database\pharmasense_updated.db` once. For an existing store, point the variable at the actual store file and run the upgrade instructions if required. Keep the database and signing key private to the service account on a local NTFS volume. Start the existing store with `& $PharmaPython backend\app.py`.

In a second PowerShell window in the project directory, run `npm run dev -- --host 127.0.0.1 --port 5175 --strictPort` and open [PharmaSense](http://127.0.0.1:5175).

### Extended Windows demo

Use the separate fictional source `outputs\pharma_sense_extended.sqlite3` (or provide its path with `--source`). From PowerShell in a fresh checkout, with Node.js and Python installed:

```powershell
npm ci
py -3.14 -m venv .venv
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

In another PowerShell window run `npm run dev -- --host 127.0.0.1 --port 5175 --strictPort`. Open [PharmaSense](http://127.0.0.1:5175) and verify the first administrator using a real inbox. Approve the lot price against the fictional fixture details, sell two loose tablets from the reported fixture and show eight remaining in Stock. Use one tablet each for three Credit invoices with a customer name and phone, then clear them by Cash, UPI and Card. When ordering that fixture, confirm the ₹60 per-pack purchase cost fills in. Create a verified staff account with only inventory viewing and confirm that Add Medicine is unavailable.

### Frontend and API configuration

The frontend defaults to `http://127.0.0.1:7000`. Set `VITE_API_BASE_URL` before starting Vite or building to use a different API origin. Configure `PHARMASENSE_CORS_ORIGINS` on the API as a comma-separated list of allowed frontend origins. For a hosted build, serve `dist/` with an `index.html` fallback and proxy `/api/` under the same HTTPS origin. Build with `VITE_API_BASE_URL=/`. Run the WSGI server with the `app:create_serving_app()` factory from `backend/` and use the same database path, store ID and signing key for all workers.

## Store workflows

Create a supplier and purchase order in **Suppliers** or **Order Management**. Open the order and select **Receive Stock**. Enter whole packs and batch details for the lines being received. Add split lots for a line on the same receipt when they arrive together. An owner can close an outstanding remainder on a partially received order with a reason. The order shows outstanding packs, receipt history, and whether receiving is partial or complete. Creating an order leaves stock unchanged.

In **Medicine Details**, use **Adjust stock** on a batch to add or remove whole packs with a reason. The movement history includes base-unit changes, the user, timestamp, and available references. Sales allocate whole packs or configured loose units from the earliest unexpired stock first. Credit sales require the customer’s name and phone. Open the invoice and use **Clear Credit** to record its full outstanding balance. Orders can be marked **In Transit** or cancelled before receiving stock. After final receipt, the owner approves the amount from verified receipts or a supplier invoice. Authorized staff can then settle the approved positive balance. Use **Unpaid received** in Order Management to find approved balances. The order preserves the original quote alongside receipt cost, approved payable and payments. At checkout, choose **Review Prices** to see the allocated lots and totals before completing the sale. The saved invoice shows the server-calculated subtotal, GST and total.

Low Stock means sellable stock with the complete-pack count below the configured minimum. Out of Stock means zero sellable packs or loose units and includes medicines with expired stock only. Expiring Soon covers batches with positive stock due today through 30 days from today, inclusive. A medicine can appear in both Low Stock and Expiring Soon. Stock, Dashboard, and Reports count affected medicines, while the Expiry table lists individual batches. Expiry also shows the affected medicine count.

When **Confirm discard** is enabled, New Sale and in-app navigation away from an unfinished sale offer **Keep editing** or **Discard sale**. When disabled, those actions discard the draft immediately. The current tab recovers the same account’s cart for up to 30 minutes and can resolve an interrupted posting using its original intent key. Customer contact fields stay in memory and are cleared on reload or confirmed logout.

API clients must send a unique `Idempotency-Key` header for each intended purchase order, sale, receipt, stock adjustment, or settlement. Retry the same request with the same key after a lost response to recover the original result. Use a fresh key for each separate transaction, even when the values are identical.

## Package a source handoff

Package the verified Git commit with `python scripts/package-source.py /path/to/PharmaSense-source.zip`. The archive check requires the dependency manifests, tests, and starter catalogue and rejects runtime environment files and generated directories. Keep Gmail credentials and the store signing key in the private runtime configuration.

## Verify

```bash
npm test
npm run build
(cd backend && "$PHARMASENSE_PYTHON" -m unittest discover -s tests -v)

npx playwright install chromium
npm run test:smoke
```

The Flask tests and browser smoke test use temporary SQLite databases and capture verification emails with a test sender. The smoke test starts Flask and Vite on local ports and exercises the real API with the bundled catalogue. It verifies staff access changes, partial and final receipts, retry after a lost response, stock adjustment, a saved sale, dashboard totals, and filtered and multi-page CSV downloads. Set `PHARMASENSE_CHROMIUM_EXECUTABLE` to an installed Chrome or Chromium executable to run the smoke test with that browser.
