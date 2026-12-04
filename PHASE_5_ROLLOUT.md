# Phase 5 pilot rollout

The pilot covers owner-led lot hold and disposal, reviewed medicine and pack identity, and delegated full settlements under the existing accounting rules. Schema v12 adds lot quality evidence and reviewed catalogue identity. This release introduces no new patient or prescriber data fields.

## Migrate and stage a single store

1. Schedule downtime for writers. Run `backend/manage.py preflight` and `backup` against the intended store. Record the store ID and backup checksum, then run `migrate` and repeat preflight. Follow the [Phase 4 migration and restore instructions](PHASE_4_ROLLOUT.md) for the commands. Deploy the paired frontend and backend.
2. Set `PHARMASENSE_PHASE5_STORE_ID` to the verified store ID. Use the same value on every API worker. Leave `PHARMASENSE_PHASE5_PAYMENT_POLICY=legacy` while the owner rehearses lot handling and reviews the first set of frequently dispensed packs. Existing held and disposed lots stay blocked if the pilot flag is cleared.
3. Set payment policy to `prepare`. In **Users**, grant **Record full customer credit settlements** with **View sales and invoices**, or **Record full approved supplier payments** with **View purchase orders**, to the approved staff. The prepare stage displays due views and accepts grants while settlement still uses the earlier permissions.
4. Set payment policy to `enforce` when the pilot staff grants have been reviewed. Exercise one allowed and one blocked account. Owners retain settlement access. Counter, receiving, supplier-management and legacy full-access staff need the corresponding explicit payment grant. A worker configured for prepare or enforce with a missing or mismatched pilot store ID refuses settlement.

The pilot stages leave the stored values of legacy staff grants intact. Restore from a verified copy if a migration fails. If the upgraded store has accepted lot holds, disposals or settlements, preserve its records and reconcile those changes with the owner before restoring an earlier copy.

## Lot and identity workflow

- From a medicine's **Batches** section, an owner selects **Batch quality** and enters the evidence reference for a quality, recall or expired hold. Use a traceable reference such as a recall notice or a witnessed disposal record. **Expiry Alerts → Held batches** links to the specific held lot, including empty held lots. Held physical units appear in detailed stock reports with the lot status and are excluded from sellable stock, receiving and ordinary adjustments.
- A documented quality hold can be released while unexpired. Recall and expired holds stay blocked. An owner can dispose of all remaining units in a held lot. The transaction links the permanent disposal state, physical stock movement, quality evidence and owner audit event. Disposed lot identities stay closed to receiving. Declared customer returns cannot add stock through adjustments.
- **Review medicine identity** records verified ingredient, strength and an optional pack barcode. The owner reviews the current pack and saves a source reference. Codes are case-insensitive and retain leading zeros. A known code selects one reviewed active pack, including when its stock is unavailable for sale. Enter `barcode:CODE` for an exact-only lookup. Existing product names, IDs, rates, prices and posted invoice snapshots carry through the migration.

## Settlement and approval boundaries

Customer settlement clears the positive outstanding Credit balance using the recorded invoice amount and posted payments. Supplier settlement clears a positive approved balance on a completed order using the recorded payable approval ID. Both use the existing full-settlement write store and attach audit events during the pilot. The Sales credit queue shows days since invoice. Supplier dues use one row per approved order and show days since approval. These ages use the store business date.

Customer returns, refunds and voids require an approved policy covering original-line attribution, eligible quantities, monetary and tax treatment, disposition, and actor authority. Any approved future operations should link compensating records to the posted invoice and each affected line. A regulated register requires confirmation of the pilot's pharmacy scope and an approved decision on fields, access, retention and retrieval cases. These decisions were absent from the repository's audit and rollout records at implementation time.

## Verification

The disposable pilot tests cover an alternate lot after recall, stale quotes, a concurrent sale and hold, receipt rollback on a recalled lot, idempotent disposal, quantity and ledger reconciliation, declared return restock refusal, exact and unknown barcode search, duplicate barcodes, staged payment grants, a store ID mismatch, simultaneous settlement replay, paid-history preservation, and report and audit agreement. A v10 fixture migrated twice to v12 and passed SQLite integrity and foreign-key checks. The production Chromium smoke runs the pilot controls and full counter workflows with fictional records and local OTP delivery.

Run the pilot smoke with the test Python and Chromium configured for the workspace.

```bash
PHARMASENSE_SMOKE_PHASE5=1 PHARMASENSE_SMOKE_PRODUCTION=1 npm run test:smoke
```
