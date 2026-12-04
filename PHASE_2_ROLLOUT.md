# PharmaSense Phase 2 rollout

## Upgrade an existing store

Use the service outage, preflight, backup, and isolated restore procedure in the [store upgrade runbook](PHASE_1_ROLLOUT.md). Run `backend/manage.py migrate --database <store path>` to reach schema v7, preserve the configured store ID and signing key, then release the API and frontend together. Schema v7 adds review and approval history, new invoice issue fields, short-close records and purchase-cost provenance. It leaves existing records and their IDs, amounts, grants and effective GST values intact. Existing sessions follow the Phase 1 session policy.

## Catalogue review

Open **Stock Management → Catalogue review** as owner. Review the reason counts and filter to matching medicines. The medicine link opens the existing remediation workflow for stock, lot price, pack setup or HSN. Paste up to 200 `SKU,GST rate` pairs, one per line, with a verified source reference and an effective date no later than today. Preview identifies conflicting or unmatched records, existing values and ready changes. Apply commits the current ready rows and records the previous rate, approved rate, reference, date and owner. Use the single-SKU replacement option for an explicitly reviewed change to an existing rate.

A missing rate continues to block checkout. An approved `0` is a known value and is usable in sales receipt mode once the other stock and price checks pass. The standard catalogue importer preserves unverified rates as missing unless a rate is already recorded by an authorized workflow.

## Invoice profile and PDF

In **Settings → Invoice profile**, approve the seller name, address and supporting reference. The default sales receipt stores the new line snapshots and can be posted before a seller profile is approved. It omits seller identity until an owner supplies the approved data. Local GST mode requires the applicable seller GSTIN, state or territory, SGST or UTGST component, a valid HSN on each line, and a taxable in-store consumer sale under ₹50,000. It stores component amounts to the paisa with the final components reconciled to the posted GST total. Approve the registration, applicable HSN length, number series, document types, and signature process before enabling this mode. Registered buyers, inter-state transactions, exempt supplies, electronic invoicing and other special tax cases need their own approved workflow. [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html)

The PDF prints saved seller and lot details, pack quantities, tax components, and payment at issue for newly posted documents. A later profile change or credit settlement leaves the issued PDF’s values intact. The invoice screen can separately show later posted payments. Historical reprints use recorded fields, with unavailable seller, expiry and tax components left blank.

## Interrupted sale recovery

The current tab keeps a cart and intent key under the signed-in store and account for up to 30 minutes. The browser keeps customer name and phone in memory only and asks for them again after reload. A pending intent retains only its key after the cart expires. Use **Check Interrupted Sale** to recover the original invoice or close the unused key under the same write lock used for posting. If the key was closed, review prices again before resubmitting. Confirmed logout discards saved drafts in the affected tabs. With tab storage unavailable, complete or resolve the current sale before closing the page. If a tab and its pending key are lost, check invoice history before re-entering the sale.

API clients keep the same `Idempotency-Key` for the original sale intent. `POST /api/sales/resolve-intent` with that key confirms a posted invoice for the same user or closes the key to prevent a delayed request from posting later. A recovered invoice response uses the existing Phase 1 write store.

## Receiving and procurement

- Add separate lot rows with their received quantities under each order line. One receipt has one supplier invoice reference. A duplicate lot, an invalid split or an overdelivery rolls back the receipt, quantity changes and stock movements together.
- An owner can close the remaining packs of a partially received order after verifying recorded receipts and entering a reason. The short close is final in this workflow. It preserves ordered and received quantities, records the unreceived remainder and removes it from open delivery follow-up and archive checks. The Phase 1 payable approval uses recorded quantities or a reviewed supplier invoice.
- Supplier-specific cost prefill prefers a comparable recorded receipt with explicit cost, then legacy recorded receipt, receipt using a quoted cost, and a comparable order quote. Compare the origin and adjust manually as needed. An opening batch or another supplier’s quote is excluded from prefill. The previous API lookup without a supplier remains available to older clients.
- An outstanding order is delayed from the first day after its expected delivery date in the store service’s local timezone. Delayed follow-up includes processing, in-transit and partially received orders and retains the operational workflow status.

## Verification

Run the backend suite, frontend suite, build and `npm run test:smoke` with a disposable database and a supported local Chrome or Chromium. The smoke test can write its synthetic downloaded invoice to a chosen path through `PHARMASENSE_SMOKE_PDF`.
