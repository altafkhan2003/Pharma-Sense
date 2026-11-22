# PharmaSense

PharmaSense is a single-store pharmacy app. React and Vite provide the interface, Flask handles authentication and business operations, and SQLite stores the catalogue, batches, suppliers, purchase orders, and invoices.

## Get the code

For a fresh checkout, clone the branch that contains the Flask integration and SQLite implementation.

```bash
git clone --branch codex/pharmasense-sqlite https://github.com/altafkhan2003/Pharma-Sense.git
cd Pharma-Sense
```

If you already have the repository, fetch and switch to the branch from your existing checkout.

```bash
git fetch origin
git switch codex/pharmasense-sqlite
git pull --ff-only
```

## Requirements

- Node.js 20.19+ on the 20.x line, or Node.js 22.12 or newer
- Python 3.11 or newer with `venv` support
- npm

The commands below use Bash and start from the repository root.

## Set up SQLite and create the first owner

Install the frontend dependencies and create a private data directory outside the checkout.

```bash
npm ci

export PHARMASENSE_DIR="$HOME/.local/share/pharmasense"
mkdir -p -m 700 "$PHARMASENSE_DIR"
python3 -m venv "$PHARMASENSE_DIR/venv"
"$PHARMASENSE_DIR/venv/bin/python" -m pip install -r backend/requirements.txt
```

For a new store, create an empty database.

```bash
"$PHARMASENSE_DIR/venv/bin/python" backend/manage.py initialize \
  --database "$PHARMASENSE_DIR/pharmasense.sqlite3"
```

To start with the bundled catalogue, run the following command **instead**. The initializer refuses to overwrite an existing database. Pulling a newer version of the app preserves any database you previously initialized.

```bash
"$PHARMASENSE_DIR/venv/bin/python" backend/manage.py initialize \
  --database "$PHARMASENSE_DIR/pharmasense.sqlite3" \
  --catalogue backend/database/pharmasense_updated.db
```

The bundled seed contains 1,311 medicine records, including 1,310 active records. It contains no accounts, batches, opening stock, or transactions. The importer skips entries without a pack unit and leaves GST unset for verification. Review pack sizes, selling prices, and GST rates in **Stock → Medicine Details → Edit catalogue entry**, then use **Add batch** to enter verified stock. Keep the live SQLite file outside Git and back it up using SQLite's backup mechanism.

Provision the first owner. The command prompts for a password of at least 12 characters. To provision a staff account, use `--role staff`.

```bash
"$PHARMASENSE_DIR/venv/bin/python" backend/manage.py provision \
  --database "$PHARMASENSE_DIR/pharmasense.sqlite3" \
  --name "Pharmacy Owner" --email owner@example.com --role owner
```

Accounts are provisioned from the terminal. Owners can edit the store profile, and staff can view it.

## Run the application

In the API terminal, generate a signing key once and reuse it across restarts. Changing the key invalidates existing sessions.

```bash
export PHARMASENSE_DIR="$HOME/.local/share/pharmasense"
if [ ! -s "$PHARMASENSE_DIR/secret.key" ]; then
  (umask 077; "$PHARMASENSE_DIR/venv/bin/python" -c 'import secrets; print(secrets.token_hex(32))' > "$PHARMASENSE_DIR/secret.key")
fi
export PHARMASENSE_SECRET_KEY="$(cat "$PHARMASENSE_DIR/secret.key")"
export PHARMASENSE_DATABASE="$PHARMASENSE_DIR/pharmasense.sqlite3"
export PHARMASENSE_DATA_LAYER_READY=true

"$PHARMASENSE_DIR/venv/bin/python" backend/app.py
```

In a second terminal, start Vite.

```bash
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open [PharmaSense](http://127.0.0.1:5173/login) and sign in with the owner account. Check [Flask health](http://127.0.0.1:7000/api/health) if the frontend cannot connect.

The frontend defaults to `http://127.0.0.1:7000`. Set `VITE_API_BASE_URL` before starting Vite or building if Flask uses a different base URL. If the frontend uses a different origin, set `PHARMASENSE_CORS_ORIGINS` in the API terminal to the allowed frontend origin or a comma-separated list.

### Serve a build locally

Run `npm run build` and serve `dist/` with a static server that falls back to `index.html` for React Router paths such as `/stock/1`. For a persistent local API service, use a WSGI server and supply the same database path and signing key. The Waitress example below uses the API environment variables above. Stop the Flask development server before starting it on the same port.

```bash
"$PHARMASENSE_DIR/venv/bin/python" -m pip install 'waitress>=3.0.2,<4'
(cd backend && "$PHARMASENSE_DIR/venv/bin/waitress-serve" --listen=127.0.0.1:7000 app:app)
```

## Run checks

```bash
npm test
npm run build
(cd backend && "$PHARMASENSE_DIR/venv/bin/python" -m unittest discover -s tests -v)
```

The Flask tests create their own temporary SQLite databases. They cover controlled account provisioning, supplier and order creation, receiving, invoice retrieval, first-expiry-first-out sales, and insufficient-stock rejection. The purchase receipt endpoint is available to authenticated API callers at `POST /api/orders/{id}/receive`. The React Orders screen supports creation and review.
