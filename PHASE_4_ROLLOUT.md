# Phase 4 rollout and verification

Phase 4 addresses PS-A18, PS-A19, PS-A20, PS-A21, PS-A26, PS-A28 and PS-A29. Phase 4 introduced schema **v10**. See the [Phase 5 pilot guide](PHASE_5_ROLLOUT.md) when upgrading to v12. The implementation and rehearsals used disposable stores.

## Upgrade an existing store

1. Confirm the store's IANA timezone and set `PHARMASENSE_BUSINESS_TIMEZONE=Asia/Kolkata` on every API worker for the project store. `Asia/Kolkata` is the application default. The authenticated `GET /api/business-date` returns the resolved business date and timezone. Schedule a maintenance window and stop API workers and other writers before the upgrade.
2. Run preflight and record the store ID. Keep the output protected because it contains operational identifiers and staff grant data. Resolve entries under `integrity.blocking` through independently verified store records. Review `integrity.advisories`, archived dependencies, and order reconciliation with the owner.
3. Create a verified SQLite backup in a new file. Record the SHA-256 and store ID returned by the command.
4. Run the migration and repeat preflight. Confirm schema v10 and the same store ID. Set `PHARMASENSE_DATABASE` and `PHARMASENSE_STORE_ID` explicitly for the serving workers. Restart the API and verify sign-in, inventory, an invoice, a receipt, an export, and owner-only administrative history. Deploy the corresponding frontend build with the backend.

Run these commands from the repository root using the existing backend environment. Substitute absolute paths for the store and backup.

```bash
python backend/manage.py preflight --database "$STORE"
python backend/manage.py backup --source "$STORE" --backup "$BACKUP"
python backend/manage.py migrate --database "$STORE"
python backend/manage.py preflight --database "$STORE"
```

If a canonical SKU collision, canonical lot collision, invalid pack count, invalid receipt relationship, over-received quantity, or foreign-key error blocks migration, SQLite rolls the full upgrade back. Review the sample IDs and counts before authorizing corrections. The SKU and lot indexes canonicalize SQLite case and outer spaces. Lot identity is scoped to the medicine. Quantities retain base units as their source, with whole packs derived from the configured pack size. Movement-history variance and missing historical receipt detail appear as advisories. Historical grants, IDs, amounts, and timestamp strings carry through the migration.

For rollback, stop writers and restore the verified pre-upgrade backup to a **new path**. Repoint the previous compatible API release to that path and use the paired frontend. A restore revokes restored sessions, which requires a fresh sign-in. Preserve the upgraded file for reconciliation if it received new transactions after cutover.

```bash
python backend/manage.py restore --source "$BACKUP" --database "$RESTORED" \
  --sha256 "$BACKUP_SHA256" --store-id "$STORE_ID"
```

## Operational behavior

- Sales, expiry, expected delivery, delinquency, catalogue approval dates, and report date defaults use the store's calendar. Application writes use UTC ISO timestamps with a `Z` suffix for new events. Reports bucket explicit event instants in the business timezone and use the recorded calendar date for legacy timestamps with unknown offsets. History displays explicit event times in UTC.
- CSV export reads once from a transactionally consistent SQLite snapshot. The same report filters and grants apply. The endpoint returns up to 50,000 rows and 32 MiB of JSON, with a UTC snapshot timestamp and a business date. Narrow the report filters if either limit is reached. The browser retains the existing CSV headers, escaping and spreadsheet-formula protection. The SQLite read transaction ends before HTTP delivery.
- **Settings → Administrative history** is owner-only. It starts collecting events at rollout and shows actor and record IDs, UTC time, and selected before/after values. It covers account grants and status, password resets and completed recovery, catalogue changes and lot/GST approvals, supplier edits, order transitions and payable approvals, and store or invoice profile changes. Contact values, free-text notes and evidence references, credentials, OTPs, and tokens are excluded. SQLite blocks update, delete, and replacement of audit events through ordinary SQL writes.
- The current pricing and payable rules continue to use their existing approval flows. Rollout requires the store timezone and maintenance-window decisions. Any remediation of preflight findings requires store-owner approval of the specific corrections.

## Local performance

The audit commit `b0471b5` and the pre-Phase-4 commit `52ad76d` were measured with a synthetic small fixture of 1,607 medicines, 1,311 batches, 40 invoices with lines, and 12 purchase orders with lines. The grown fixture adds 10,000 medicines and batches, 25,000 invoices and lines, and 5,000 purchase orders and lines. Each small HTTP result uses 25 sequential loopback requests. The grown results use 15 warmed Flask in-process requests after one initial request. These are workstation measurements with reconstructed fixture data.

| Path | Audit commit grown median (ms) | Small HTTP median before → after (ms) | Grown median before → after (ms) | Grown p95 before → after (ms) |
| --- | ---: | ---: | ---: | ---: |
| Medicines | 104.58 | 14.58 → 8.44 | 78.37 → 27.42 | 82.19 → 30.77 |
| Medicines by text | 70.40 | 11.21 → 8.17 | 57.18 → 24.56 | 62.10 → 25.52 |
| Sale catalogue by text | 55.39 | 6.36 → 5.70 | 49.29 → 26.94 | 53.06 → 27.65 |
| Global search | 63.65 | 4.88 → 3.81 | 48.54 → 42.07 | 49.96 → 42.83 |
| Dashboard, 90 days | 47.13 | 6.45 → 5.11 | 37.41 → 25.30 | 41.02 → 26.53 |
| Detailed inventory report | 24.43 | 5.26 → 5.29 | 19.81 → 19.68 | 20.47 → 22.22 |
| Expiry | 55.53 | 9.27 → 8.46 | 43.09 → 35.81 | 46.09 → 36.83 |
| Invoices | 76.87 | 4.25 → 4.12 | 63.72 → 10.12 | 67.75 → 12.32 |
| Filtered invoices | 78.15 | 3.33 → 3.10 | 79.42 → 9.09 | 83.59 → 11.29 |
| Sales line report | 33.49 | 4.38 → 3.93 | 30.84 → 11.88 | 31.58 → 13.34 |
| Purchase orders | 17.87 | 4.57 → 4.77 | 224.89 → 13.76 | 232.16 → 15.81 |
| Delayed orders, filtered | 15.64 | 3.76 → 4.36 | 443.47 → 15.56 | 461.04 → 16.48 |
| Purchase line report | 10.93 | 3.72 → 4.15 | 209.56 → 17.25 | 215.67 → 18.52 |

All 17 response comparisons matched in each fixture after excluding varying event creation timestamps. The comparisons cover ordered rows, counts and available summaries, including stock filters, wildcards, literal ranked search, payment and date filters. The measured plans moved four lookups onto indexes for sales dates, invoice lines, purchase-order lines and sellable batch ordering. The purchase-order regression between the audit and pre-Phase-4 commits reflects the newer correlated order projections on a missing order-line index.

The grown upgrade held its migration transaction for approximately 100 ms and added 1.46 MiB to the disposable database. The 15 alternating stock adjustments measured 2.64 → 2.13 ms median and 3.43 → 3.44 ms p95 on the grown fixture. The small fixture measured 2.21 → 2.42 ms median. Small HTTP order/report paths and detailed inventory p95 saw minor increases. Benchmark read indexes add storage and write maintenance, with no claim about sustained production workload.

## Cold production Chromium

Five fresh contexts per route on Chrome 158 and Node 24 used Vite's production preview over loopback. JavaScript transfer counts requests completed by the heading-ready measurement. The dashboard retains its eager module because the all-lazy trial pushed its median heading time to 890 ms. Other protected page modules load on demand. A deliberately failed Reports chunk displayed the recovery action and reloaded the authenticated route successfully.

| Metric | Audit commit | Before Phase 4 | Phase 4 |
| --- | ---: | ---: | ---: |
| JavaScript at sign-in heading | 143,302 B | 152,013 B | 119,318 B |
| Sign-in FCP / LCP | 100 / 140 ms | 108 / 148 ms | 96 / 128 ms |
| Sign-in heading ready | 131 ms | 146 ms | 129 ms |
| Dashboard heading ready | 171 ms | 173 ms | 150 ms |
| Dashboard JavaScript by heading | 143,302 B | 152,013 B | 119,318 B |

## Acceptance and reference trace

- Backend suite covers atomic v7 migration refusal, original timestamps and posted totals, canonical SKU/lot and receipt constraints, mixed historical/new event dates, midnight expiry and day 30, an interleaved writer during a WAL export, owner-only audit access and redaction, and append-only writes. Existing suites exercise simultaneous order intents, lost responses, failed split receipts, password recovery, session revocation, and backup/restore.
- Browser smoke runs every route with a new isolated store. It covers a 1,312-row inventory CSV in a single request, filtered sales and purchase CSVs, sale and receipt replay, invoice output, settings persistence across reload, owner history, and staff access. The owner browser runs in Pacific/Honolulu against an Asia/Kolkata API.
- Fresh bundled and extended demo imports passed. The pinned source from `5fc8908` imported 296 new SKUs and 1,311 batches into a separate store. A repeated apply skipped the 1,311 matching batches. The extended demo imported 2,060 medicines and 1,264 batches, with 296 held lots. The grown v7 fixture migrated twice and passed both SQLite checks. Ten operational tables were compared row for row. The verified v7 backup restored to a separate file with sessions revoked.
- The removed `scripts/auth.js`, `empty-state.js`, `expiry.js`, `inventory.js`, `sales.js`, and `sidebar.js` had no tracked entry-point, HTML, package, demo, or test references. `src/App.jsx` was the only consumer of the old page barrel. Live SKU generation, DTO adapters, request cancellation and draft protections remain in application modules. The older browser-local services had test references only and now live under `src/test/fixtures`, with the shared preference defaults in `src/services/preferences.js`.

The repeatable measurements run through [scripts/phase4-benchmark.py](scripts/phase4-benchmark.py) and [scripts/phase4-cold.mjs](scripts/phase4-cold.mjs). Use an empty directory for each fixture run. Point `--source` at an extracted `git archive` for baseline measurements and give that checkout access to the same npm dependencies for the production build. The cold harness accepts a source checkout and the corresponding `small.sqlite3` fixture. For full production smoke, run `PHARMASENSE_SMOKE_PRODUCTION=1 npm run test:smoke` with the normal test Python and Chromium environment.

Production hardware, sustained concurrent staff load, and deployment were outside this local rehearsal.
