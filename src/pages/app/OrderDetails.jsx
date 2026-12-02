import { useState } from "react";
import { ArrowLeft, PackageCheck, PackagePlus } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { Layout, Table, money } from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";
import { useApiData } from "../../hooks/useApiData";
import { useOperation } from "../../hooks/useOperation";
import { useWrite } from "../../hooks/useWrite";
import { can } from "../../services/permissions";
import {
  displayDate,
  localDate,
  recordPath,
  statusLabel,
} from "../../services/records";

export function OrderDetails() {
  const { orderId } = useParams();
  const path = recordPath("orders", orderId);
  const request = useApiData(path);
  const order = request.data;
  const status = order?.workflowStatus ?? order?.status;
  const user = useCurrentUser();
  const [receiving, setReceiving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const canReceive =
    can(user, "orders.receive") &&
    order &&
    !["received", "cancelled"].includes(status) &&
    order.lines.some((line) => line.quantityRemaining > 0);

  return (
    <Layout>
      <PageHeading
        icon={PackagePlus}
        title={order?.orderNumber || "Purchase order details"}
        description={order?.supplierName}
        action={
          <Link className="btn-secondary" to="/orders">
            <ArrowLeft size={18} /> Back to orders
          </Link>
        }
      />
      {feedback && (
        <p role="status" className="mb-4 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      {!path && (
        <p role="alert" className="text-rose-700">
          Open a saved purchase order from the order list.
        </p>
      )}
      <ApiFeedback request={request} loadingText="Loading purchase order…" />
      {order && (
        <>
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b p-5">
              <div>
                <h2 className="font-bold">{statusLabel(status)}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Expected {displayDate(order.expectedDeliveryDate)} ·{" "}
                  {money(order.totalAmount)}
                  {order.displayStatus === "delayed" &&
                    status !== "delayed" &&
                    " · Delayed"}
                </p>
              </div>
              {canReceive && (
                <button
                  className="btn-primary"
                  onClick={() => setReceiving(true)}
                >
                  <PackageCheck size={18} /> Receive Stock
                </button>
              )}
            </div>
            <Table>
              <thead className="table-head">
                <tr>
                  {[
                    "Medicine",
                    "Ordered packs",
                    "Received packs",
                    "Remaining packs",
                    "Cost per pack",
                  ].map((label) => (
                    <th scope="col" className="px-4 py-3" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.lines.map((line) => (
                  <tr key={line.id}>
                    <td className="table-cell">
                      {line.medicineName}{" "}
                      <span className="block text-xs text-slate-500">
                        {line.sku}
                      </span>
                    </td>
                    <td className="table-cell">{line.quantityOrdered}</td>
                    <td className="table-cell">{line.quantityReceived}</td>
                    <td className="table-cell">{line.quantityRemaining}</td>
                    <td className="table-cell">{money(line.unitCost)}</td>
                  </tr>
                ))}
                {!order.lines.length && (
                  <tr>
                    <td className="table-cell text-slate-500" colSpan={5}>
                      No order lines recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </section>
          <section className="card mt-6 p-5">
            <h2 className="font-bold">Receipt history</h2>
            {!order.receipts.length && !order.legacyReceiptMovements.length && (
              <p className="mt-3 text-sm text-slate-500">
                {order.lines.some((line) => line.quantityReceived > 0)
                  ? "Received quantities are recorded on the order lines."
                  : "No stock has been received for this order."}
              </p>
            )}
            {order.receipts.map((receipt) => (
              <article key={receipt.id} className="mt-4 rounded-lg border p-4">
                <h3 className="text-sm font-semibold">Receipt #{receipt.id}</h3>
                <p className="text-sm text-slate-500">
                  {receipt.createdAt} · {receipt.performedBy || "—"}
                </p>
                {receipt.supplierInvoiceNumber && (
                  <p className="mt-1 text-sm">
                    Supplier invoice {receipt.supplierInvoiceNumber}
                  </p>
                )}
                {receipt.notes && (
                  <p className="mt-1 text-sm">{receipt.notes}</p>
                )}
                <ul className="mt-2 space-y-1 text-sm">
                  {receipt.lines.map((line) => (
                    <li key={line.id}>
                      {line.medicineName} · {line.quantityReceived} packs ·
                      Batch {line.batchNumber} · Expires{" "}
                      {displayDate(line.expiryDate)} · Cost{" "}
                      {money(line.purchasePrice)}
                      {line.mrp != null && ` · MRP ${money(line.mrp)}`}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            {order.legacyReceiptMovements.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold">
                  Earlier receipt movements
                </h3>
                <ul className="mt-2 space-y-1 text-sm">
                  {order.legacyReceiptMovements.map((movement) => (
                    <li key={movement.id}>
                      {movement.createdAt} · {movement.performedBy || "—"} ·{" "}
                      {movement.medicineName} · Batch {movement.batchNumber} ·{" "}
                      {movement.quantityChange} {movement.unit}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          {receiving && canReceive && (
            <ReceiptDialog
              order={order}
              path={path}
              close={() => setReceiving(false)}
              onSaved={(updated) => {
                setReceiving(false);
                setFeedback(
                  (updated.workflowStatus ?? updated.status) === "received"
                    ? "Stock received. The purchase order is complete."
                    : "Stock received. The purchase order is partially received.",
                );
                request.refresh();
              }}
            />
          )}
        </>
      )}
    </Layout>
  );
}

function ReceiptDialog({ order, path, close, onSaved }) {
  const [draft, setDraft] = useState({});
  const [invoice, setInvoice] = useState("");
  const [notes, setNotes] = useState("");
  const write = useWrite();
  const send = useOperation();
  const lines = order.lines.filter((line) => line.quantityRemaining > 0);
  const today = localDate();
  const active = lines.filter(
    (line) => Number(draft[line.id]?.quantityReceived) > 0,
  );

  function update(line, key, value) {
    setDraft((previous) => ({
      ...previous,
      [line.id]: { ...previous[line.id], [key]: value },
    }));
  }

  function submit(event) {
    event.preventDefault();
    if (!active.length) {
      write.setError(
        "Enter the number of packs received for at least one line.",
      );
      return;
    }
    const body = {
      items: active.map((line) => {
        const entry = draft[line.id];
        return {
          purchaseOrderItemId: line.id,
          quantityReceived: Number(entry.quantityReceived),
          batchNumber: entry.batchNumber,
          expiryDate: entry.expiryDate,
          purchasePrice: entry.purchasePrice
            ? Number(entry.purchasePrice)
            : null,
          mrp: entry.mrp ? Number(entry.mrp) : null,
        };
      }),
      supplierInvoiceNumber: invoice,
      notes,
    };
    write.submit(() => send(`${path}/receive`, body), onSaved);
  }

  return (
    <Dialog
      title="Receive Stock"
      close={close}
      busy={write.saving}
      dirty={Boolean(Object.keys(draft).length || invoice || notes)}
    >
      {({ requestClose }) => (
        <form className="dialog-panel max-w-3xl" onSubmit={submit}>
          <DialogHeading
            title="Receive Stock"
            description={`${order.orderNumber} · Leave quantity blank for lines you are not receiving.`}
            onClose={requestClose}
          />
          <div className="dialog-body">
            <fieldset disabled={write.saving} className="mt-4 space-y-4">
              {lines.map((line) => {
                const entry = draft[line.id] || {};
                const receivingLine = Number(entry.quantityReceived) > 0;
                return (
                  <fieldset
                    className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"
                    key={line.id}
                  >
                    <legend className="px-1 text-sm font-semibold">
                      {line.medicineName} · {line.quantityRemaining} packs
                      remaining
                    </legend>
                    {[
                      {
                        key: "quantityReceived",
                        label: "Packs received",
                        type: "number",
                        min: 0,
                        max: line.quantityRemaining,
                        step: 1,
                      },
                      {
                        key: "batchNumber",
                        label: "Batch number",
                        type: "text",
                        required: receivingLine,
                        maxLength: 80,
                      },
                      {
                        key: "expiryDate",
                        label: "Expiry date",
                        type: "date",
                        required: receivingLine,
                        min: today,
                      },
                      {
                        key: "purchasePrice",
                        label: "Cost per pack (₹)",
                        type: "number",
                        min: 0,
                        step: "0.01",
                        placeholder: String(line.unitCost),
                      },
                      {
                        key: "mrp",
                        label: "MRP per pack (₹)",
                        type: "number",
                        min: 0,
                        step: "0.01",
                      },
                    ].map(({ key, label, ...input }) => (
                      <label key={key} className="text-sm font-medium">
                        {label}
                        <input
                          className="input mt-1"
                          {...input}
                          value={entry[key] ?? ""}
                          onInput={
                            input.type === "date"
                              ? (event) =>
                                  update(line, key, event.currentTarget.value)
                              : undefined
                          }
                          onChange={(event) =>
                            update(line, key, event.target.value)
                          }
                        />
                      </label>
                    ))}
                    <p className="self-center text-xs text-slate-500">
                      Leave cost blank to use the purchase order price.
                    </p>
                  </fieldset>
                );
              })}
              <label className="block text-sm font-medium">
                Supplier invoice number (optional)
                <input
                  className="input mt-1"
                  maxLength={80}
                  value={invoice}
                  onChange={(event) => setInvoice(event.target.value)}
                />
              </label>
              <label className="block text-sm font-medium">
                Receipt notes (optional)
                <textarea
                  className="input mt-1"
                  maxLength={1000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </label>
            </fieldset>
            {write.error && (
              <p role="alert" className="mt-4 text-sm text-rose-700">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="btn-secondary"
              type="button"
              onClick={requestClose}
              disabled={write.saving}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              {write.saving ? "Recording…" : "Record receipt"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
