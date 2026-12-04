# PharmaSense Phase 1 rollout

## Review slices

| Slice | Audit findings | Behavior |
| --- | --- | --- |
| Transactions | PS-A01, PS-A02, PS-A03 | Owner-approved lot prices and payables, reviewed sales, and transaction-safe archive checks |
| Purchase order replay | PS-A07 | Persistent API replay and browser recovery of an uncertain intended order |
| Access and store operations | PS-A05, PS-A06, PS-A10, PS-A16 | Persistent authentication budgets, explicit staff grants, server-managed sessions, and deliberate initialization with recovery tooling |

## Existing-store upgrade and restore

1. Confirm the running service’s absolute database path and service account. Schedule a write outage and stop the API. Keep the current signing key and backup manifest in protected storage. Back up the pre-upgrade API and frontend builds or record the corresponding release.
2. Run preflight and backup against the same database. The backup uses SQLite’s online backup interface and checks schema, integrity and foreign keys. Give the backup a new destination on a local filesystem that supports hard links, such as ext4 or NTFS.

   ```bash
   "$PHARMASENSE_PYTHON" backend/manage.py preflight \
     --database "$PHARMASENSE_DATABASE"
   "$PHARMASENSE_PYTHON" backend/manage.py backup \
     --source "$PHARMASENSE_DATABASE" --backup "$PHARMASENSE_DIR/pre-phase-1.sqlite3"
   ```

3. Inspect `archivedDependencies`, `staffGrants`, and `orderReconciliation`. Match order receipt costs, documented pack counts and payments with source records. Record the `sha256` and `storeId` returned by backup; a version 5 or earlier file has no store ID.
4. Restore the backup to a new path in a disposable rehearsal directory. Use the SHA-256 from the backup command and pass `--store-id` when a store ID is available.

   ```bash
   "$PHARMASENSE_PYTHON" backend/manage.py restore \
     --source "$PHARMASENSE_DIR/pre-phase-1.sqlite3" \
     --database "$PHARMASENSE_DIR/rehearsal.sqlite3" --sha256 "$PHARMASENSE_BACKUP_SHA256"
   "$PHARMASENSE_PYTHON" backend/manage.py migrate --database "$PHARMASENSE_DIR/rehearsal.sqlite3"
   "$PHARMASENSE_PYTHON" backend/manage.py preflight --database "$PHARMASENSE_DIR/rehearsal.sqlite3"
   ```

5. After approval, run `backend/manage.py migrate --database "$PHARMASENSE_DATABASE"` in the service environment. Run preflight again and pin the returned version 6 `storeId` with `PHARMASENSE_STORE_ID`. Schema versions 5 and 6 add finance records, session and throttle tables, and a store identity. The upgrade preserves posted invoices, order quotes, posted payments, numeric IDs and saved staff grants, including legacy implicit full access. Pending administrator and staff verification challenges must be requested again.
6. Update the frontend, API and API clients together. Start the service, check `/api/health`, sign in again, and verify the store and a known record. Reopen the counter after the owner has verified the lots to be sold and reconciled the received orders to be paid. In **Stock Management → Archived**, an owner can reactivate legacy archived stock or medicines with open lines under their original IDs.
7. For rollback, stop all workers and protect the current database as a separate snapshot, including post-upgrade records. Restore the verified preflight backup to a new path and use it with the matching release and configuration. Reconcile writes made after the backup before reopening. Restoring a backup clears transient credentials and login budgets so sessions and OTPs from the snapshot cannot be reused. Rehearse the actual operations and write access as the service account.

Normal serving requires the existing database and a persistent random signing key of at least 32 characters. The former automatic initialization option has no effect. The direct server binds to loopback. For hosted use, serve the frontend and API over the same HTTPS origin, use the WSGI factory, keep the API private behind the proxy, and restrict the first-owner setup route to local use. Prefer the terminal owner provision command for a hosted store. A proxy listed in `PHARMASENSE_TRUSTED_PROXIES` must overwrite `X-Forwarded-For` with one validated IP literal and be the only ingress to the service. Other peers are identified by their socket address. Keep CORS origins explicit.

## Counter, purchasing and access

- **Lot approvals.** In Medicine Details, enter a lot’s verified printed pack MRP, actual pack size and units, and the label reference. Include the current pack price limit and its reference where applicable. A recorded MRP conflict requires explicit owner correction. Unapproved or incompatible lots block the sale. The charge uses the lowest of the catalogue selling price, approved printed MRP and approved current pack limit when present. Loose limits are divided by the approved pack size and rounded down to a paisa per unit. Prices include GST. Historical sale lines are preserved.
- **Payable approvals.** Fully receive the order before approval. The owner approves the documented receipt total or enters a supplier-invoice total and supporting reference. Receipt-basis approval requires complete linked receipt quantities. A reported receipt cost can be partial before an order is fully received. The recorded settlement uses the approved payable less previously posted amounts. Negative balances surface as overpayments. Legacy orders with a posted payment can receive a first reconciliation, but further payment and financial corrections need an approved process.
- **Order recovery.** The browser saves a single unresolved order intent per store and account in tab session storage. Reopen Order Management in the same tab and choose **Retry saved order**. The server can return the original result after API restart. If the tab or its storage is lost, inspect saved orders with an authorized account before submitting again. Use a fresh key for a deliberate second order.
- **Sessions.** An older bearer token without a session record requires sign-in. New sessions end after 30 minutes of inactivity or 12 hours absolute by default. Background identity checks and logout do not renew idle time. Activity on other authenticated endpoints renews the idle window. Logout revokes the current token across tabs using it. A separately signed-in browser or device keeps its session until its own logout, expiry, or account-wide revocation. A failed logout shows an error and can be retried. Account disablement and password changes revoke all active sessions for that account.
- **Recovery and sign-in.** The store persists account, source and store budgets across processes and reboots. A source is an IPv4 address or IPv6 /64. Defaults allow 10 login requests per account, 30 per source and 300 store-wide per five-minute window. Recovery requests allow four per account, 15 per source and 150 store-wide per 15-minute window, with a rolling 60-second resend floor. Recovery confirmation allows 12 per account, 40 per source and 300 store-wide per 15 minutes, with five guesses per code. New staff start with zero grants. The optional Counter preset selects sales view and creation. Stock viewer selects inventory view.

## API client handoff

- Call `POST /api/sales/preview` with sale items. Display the returned lot lines and totals, then send the returned `quoteId` with the same items to `POST /api/sales`. A missing quote yields `SALE_QUOTE_REQUIRED`. On `STALE_PRICE`, `STOCK_CHANGED`, `INSUFFICIENT_STOCK` or `LOT_PRICE_UNAPPROVED`, refresh the preview and review any actionable price or stock issue before posting.
- Create an order with `POST /api/orders` and `Idempotency-Key`. Persist the key and exact request before sending. A replay returns the original result, while `OPERATION_KEY_CONFLICT` means the key is attached to another request. For an uncertain response, retry the original request with its original key. Existing keyed sales, receipts and settlements can still replay their original payloads after upgrade.
- Call `POST /api/orders/<id>/payable` as owner with `basis`, `amount`, `sourceReference` and the last `previousApprovalId` or null. Send the current `payableApprovalId` with the payment method and idempotency key when settling. Use `status=unpaid_received` for received orders with a positive approved balance. Clients can read both quoted and actual figures from the order DTO.
- Use `POST /api/medicines/<id>/batches/<batchId>/price-approval` as owner to record verified label data. Use `GET /api/medicines/<id>/archive-check` for dependency counts and `POST /api/medicines/<id>/reactivate` as owner to recover an archived entry.
- Send an explicit `permissions` list, including an empty list for no access, when creating staff. Send `POST /api/auth/logout` with the bearer token to end a session.

## Decisions before production cutover

- **Pricing.** The pharmacy owner must approve eligible formulation sources, who checks current price lists and how often, pack equivalences, the fallback for missing price evidence, and the per-unit rounding and tax treatment. The implementation blocks unverified lots and treats the current price limit as an additional owner-entered source. Establish the seller’s tax invoice and regulated medicine scope before using the system for those transactions.
- **Payables.** Confirm when receipt costs may be used, when an invoice is authoritative, and how invoice-level tax, discounts, credits or discrepancies should be handled. Decide how to resolve legacy underpayments, overpayments, and incomplete receipts. Settle only against verified records.
- **Deployment.** Confirm loopback or hosted HTTPS, store and key custody, proxy and session settings, existing grant review, and backup ownership and retention. Rehearse Windows and real email delivery on the selected deployment before cutover.
