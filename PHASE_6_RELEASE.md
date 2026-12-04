# Phase 6 release record · 4 December 2026

Candidate application commit `5b6c615` on `first-run`. Schema v12. Release verification used fictional transactions and disposable stores. The running store and API were left in service.

## Acceptance results

| Gate | Executed evidence |
| --- | --- |
| Fresh Linux install | Ubuntu 26.04.1 LTS with a clean source archive, npm lock install and a fresh Python virtual environment. Node 24.16.0, npm 11.13.0, Python 3.14.4 and SQLite 3.46.1. Dependency consistency, 63 backend tests, 27 frontend tests and the production build passed. |
| Owner and limited staff | Production Chromium passed legacy and pilot workflows. Covered OTP and session enforcement with captured mail, role changes, lot pricing and quantity rollback, archive guards, split receipts and payable approval, sales and settlement replay, held and recalled stock, barcode lookup, audit and CSV reconciliation. |
| Keyboard and responsive | Tested at 360, 390, 768 and 1,440 px, with zero document overflow in the tested views. Passed Tab, Escape, focus return, long names, touch, reduced motion, accessibility-tree states and browser zoom at 200%. The same three-line sale took 27 actions. |
| Invoice output | Rendered and inspected the one-page A4 GST invoice from the production smoke. The fixture showed two strips, ₹200 taxable subtotal, ₹12 CGST, ₹12 SGST and ₹224 total. |
| Stores and recovery | Rehearsed v0 through v11 upgrades on verified restored copies, reran migration, preserved posted invoice values and grants, and passed SQLite integrity and foreign-key checks. Existing session-revocation and restore checks passed. |
| Exact inventory source | Verified the approved SHA-256, byte-stable dry run, 296 new SKUs and 1,311 opening movements, 296 held lots, zero conflicts, and 1,311 skipped on repeat. Fresh extended-demo import and backup/restore passed. [Input handoff and rehearsal instructions](INVENTORY_IMPORT.md) |
| Real Gmail | The authorized inbox showed the delivered owner-registration code in Chrome. The disposable API returned 202 for send, 201 for confirmation and 200 for sign-in. The real-mail run covered owner registration. The automated suite covered recovery and staff verification with captured mail. |
| Windows | The Windows 11 guest is unlocked and has the staged release archive and a PowerShell QA launcher on a transient share. The launcher requires a manual start in the guest. Windows installation and workflow results are pending. |
| CI | The committed workflow defines Ubuntu and Windows jobs with pinned actions, clean installs, registry audits, unit tests, production build, captured-mail smoke in both modes, and keyboard checks. Local source and YAML checks passed. Hosted runs are pending. [.github/workflows/release-checks.yml](.github/workflows/release-checks.yml) |

## Advisory disposition

The npm registry audit went from eight affected package entries to zero in the full and production-only trees. The strict Python audit found zero known vulnerabilities across 13 pins, including the Windows-only packages.

| Area | Change and deployment disposition |
| --- | --- |
| Vite and editor integration | Vite 8.3.0 → 8.4.1. Patched dev-server and Windows editor advisories and bound Vite dev and preview to loopback by default. Serve the built client statically for a hosted rollout. [Vite advisory](https://github.com/advisories/GHSA-698v-4r3x-3vcv) |
| Vitest and parser tooling | Vitest and its mocker 5.0.0 → 5.1.2. The lock also updates `postcss-selector-parser` to 6.1.6 and `source-map-js` to 1.3.0. These paths support local development, build or test workflows. [Vitest advisory](https://github.com/advisories/GHSA-qxg6-89mg-rqv8), [source-map advisory](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| Client routing | React Router and React Router DOM 7.18.3 → 7.18.7. The tested build uses client routing over Flask JSON APIs. The audited server-rendering paths are outside that deployment. Direct routes and chunk-recovery behavior passed in Chromium. [React Router advisory](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) |
| HTTP client | npm Undici 8.10.2 → 8.14.0 in the jsdom test tree. Its npm audit disposition applies to the locked npm package. Runtime and browser patching remain part of host maintenance. [Undici advisory](https://github.com/advisories/GHSA-2m5v-pch6-74hx) |

The workstation's existing Vite and Flask listeners were observed on loopback. A hosted server, TLS, proxy configuration and production capacity remain outside this verification.

## Scale rerun

Small and grown fixtures retained all 34 paired v12 response fingerprints. The grown fixture has 11,607 medicines, 25,040 invoices and 5,012 purchase orders. Paired local medians in milliseconds were 27.49 → 31.68 for medicines, 32.74 → 33.32 for sale catalogue, 11.05 → 8.37 for filtered invoices, and 19.01 → 18.59 for filtered orders. Cold sign-in used 119,839 bytes of JavaScript. The failed Reports chunk recovered after reload.

## Release hold points

Follow-up hardening for hosted sessions includes evaluating HttpOnly cookie sessions with CSRF protection and introducing a Content Security Policy. Keep that work separate from the UI and source-package fixes.

Complete the fresh Windows and hosted CI checks before claiming cross-platform release acceptance. Returns, refunds, voids and the regulated-register acceptance cases remain subject to the approvals recorded in the [Phase 5 pilot guide](PHASE_5_ROLLOUT.md). Screen-reader behavior was checked through Chromium accessibility states. A dedicated assistive-technology walkthrough and physical print or scanner checks remain separate.
