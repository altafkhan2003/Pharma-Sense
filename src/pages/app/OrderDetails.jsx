import { useRef, useState } from "react";
import {
  ArrowLeft,
  ClipboardList,
  PackageCheck,
  PackagePlus,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import { DecimalField } from "../../components/DecimalField";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import {
  Layout,
  Table,
  money,
  RecordFacts,
  SectionHeading,
} from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";
import { useApiData, useBusinessDate } from "../../hooks/useApiData";
import { useOperation } from "../../hooks/useOperation";
import { useWrite } from "../../hooks/useWrite";
import { PaymentDialog } from "../../components/app/PaymentDialog";
import { apiRequest } from "../../services/api";
import { can, canSettlePayment } from "../../services/permissions";
import {
  displayDate,
  displayEventTimestamp,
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
  const [paying, setPaying] = useState(false);
  const [approving, setApproving] = useState(false);
  const [closingShort, setClosingShort] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const statusWrite = useWrite();
  const [receiving, setReceiving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const receiptComplete = ["received", "short_closed"].includes(status);
  const canReceive =
    can(user, "orders.receive") &&
    order &&
    !receiptComplete &&
    status !== "cancelled" &&
    order.lines.some((line) => line.quantityRemaining > 0);

  const canTransition =
    canReceive &&
    ["processing", "in_transit"].includes(status) &&
    !order.lines.some((line) => line.quantityReceived > 0);
  const due = order?.payableBalance;
  const canApprove =
    user?.role === "owner" &&
    receiptComplete &&
    !(order?.payableApprovalId && order?.supplierPaidAt);
  const canPay =
    canSettlePayment(user, "supplier") &&
    receiptComplete &&
    due > 0 &&
    !order.supplierPaidAt;

  function transition(nextStatus) {
    statusWrite.submit(
      () =>
        apiRequest(`${path}/status`, {
          method: "PATCH",
          body: { status: nextStatus },
        }),
      () => {
        setCancelling(false);
        setFeedback(
          nextStatus === "cancelled"
            ? "Purchase order cancelled."
            : "Purchase order marked In Transit.",
        );
        request.refresh();
      },
    );
  }

  return (
    <Layout>
      <PageHeading
        title={order?.orderNumber || "Purchase order details"}
        description={order?.supplierName}
        action={
          <>
            <Link className="btn-secondary" to="/orders">
              <ArrowLeft size={18} aria-hidden="true" /> Back to orders
            </Link>
            {canTransition && status === "processing" && (
              <button
                className="btn-secondary"
                disabled={statusWrite.saving}
                onClick={() => transition("in_transit")}
              >
                Mark In Transit
              </button>
            )}
            {canTransition && (
              <button
                className="btn-secondary"
                disabled={statusWrite.saving}
                onClick={() => setCancelling(true)}
              >
                Cancel order
              </button>
            )}
            {canApprove && (
              <button
                className="btn-secondary"
                onClick={() => setApproving(true)}
              >
                {order.payableApprovalId
                  ? "Revise payable approval"
                  : "Approve payable"}
              </button>
            )}
            {canPay && (
              <button className="btn-primary" onClick={() => setPaying(true)}>
                Record supplier payment
              </button>
            )}
            {user?.role === "owner" && status === "partially_received" && (
              <button
                className="btn-secondary"
                onClick={() => setClosingShort(true)}
              >
                Close remainder
              </button>
            )}
            {canReceive && (
              <button
                className="btn-primary"
                onClick={() => setReceiving(true)}
              >
                <PackageCheck size={18} aria-hidden="true" /> Receive Stock
              </button>
            )}
          </>
        }
      />
      {feedback && (
        <p role="status" className="mb-4 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      {statusWrite.error && !cancelling && (
        <p role="alert" className="api-error">
          {statusWrite.error}
        </p>
      )}
      {approving && canApprove && (
        <PayableDialog
          order={order}
          path={path}
          close={() => setApproving(false)}
          onSaved={() => {
            setApproving(false);
            setFeedback("Payable approval recorded.");
            request.refresh();
          }}
        />
      )}
      {paying && canPay && (
        <PaymentDialog
          title="Record supplier payment"
          path={`${path}/payment`}
          amount={due}
          payableApprovalId={order.payableApprovalId}
          close={() => setPaying(false)}
          onSaved={() => {
            setPaying(false);
            setFeedback("Supplier payment recorded.");
            request.refresh();
          }}
        />
      )}
      {cancelling && canTransition && (
        <Dialog
          title="Cancel purchase order?"
          close={() => setCancelling(false)}
          busy={statusWrite.saving}
        >
          {({ requestClose }) => (
            <section className="dialog-panel max-w-md">
              <DialogHeading
                title="Cancel purchase order?"
                onClose={requestClose}
                description={order.orderNumber}
              />
              {statusWrite.error && (
                <p role="alert" className="api-error m-4">
                  {statusWrite.error}
                </p>
              )}
              <div className="dialog-actions">
                <button
                  className="btn-secondary"
                  disabled={statusWrite.saving}
                  onClick={requestClose}
                >
                  Keep order
                </button>
                <button
                  className="btn-primary"
                  disabled={statusWrite.saving}
                  onClick={() => transition("cancelled")}
                >
                  Cancel order
                </button>
              </div>
            </section>
          )}
        </Dialog>
      )}
      {closingShort &&
        order &&
        user?.role === "owner" &&
        status === "partially_received" && (
          <ShortCloseDialog
            order={order}
            path={path}
            close={() => setClosingShort(false)}
            onSaved={() => {
              setClosingShort(false);
              setFeedback("Unreceived packs were short closed.");
              request.refresh();
            }}
          />
        )}
      {!path && (
        <p role="alert" className="api-error">
          Open a saved purchase order from the order list.
        </p>
      )}
      <ApiFeedback request={request} loadingText="Loading purchase order…" />
      {order && (
        <>
          <section className="card space-y-4 p-4 sm:p-5">
            <SectionHeading
              icon={PackagePlus}
              title="Purchase order"
              action={
                <div className="flex flex-wrap gap-1">
                  <span
                    className={`status ${status === "received" ? "bg-emerald-50 text-emerald-700" : "bg-brand-50 text-brand-700"}`}
                  >
                    {statusLabel(status)}
                  </span>
                  {order.displayStatus === "delayed" &&
                    status !== "delayed" && (
                      <span className="status bg-rose-50 text-rose-700">
                        Delayed
                      </span>
                    )}
                </div>
              }
            />
            <RecordFacts
              items={[
                ["Supplier", order.supplierName],
                ["Expected delivery", displayDate(order.expectedDeliveryDate)],
                ["Original quote", money(order.totalAmount)],
                ["Recorded receipt cost", money(order.receivedAmount)],
                ...(receiptComplete
                  ? [
                      [
                        "Approved payable",
                        order.payableAmount == null
                          ? "Approval required"
                          : money(order.payableAmount),
                      ],
                      ["Posted payments", money(order.amountPaid)],
                      ...(due == null
                        ? []
                        : [
                            [
                              due < 0 ? "Overpayment" : "Supplier balance due",
                              money(Math.abs(due)),
                            ],
                          ]),
                      ...(order.daysSinceApproval != null && due > 0
                        ? [
                            [
                              "Days since payable approval",
                              order.daysSinceApproval,
                            ],
                          ]
                        : []),
                      ...(order.payableSourceReference
                        ? [["Approval source", order.payableSourceReference]]
                        : []),
                    ]
                  : []),
                ...(order.supplierPaymentMethod
                  ? [
                      ["Payment method", order.supplierPaymentMethod],
                      [
                        "Payment recorded",
                        `${displayEventTimestamp(order.supplierPaidAt)} · ${order.supplierPaidBy || "—"}`,
                      ],
                    ]
                  : []),
                ...(order.shortClosure
                  ? [
                      ["Short-close reason", order.shortClosure.reason],
                      [
                        "Closed by",
                        `${order.shortClosure.closedByName} · ${displayEventTimestamp(order.shortClosure.closedAt)}`,
                      ],
                    ]
                  : []),
                [
                  "Remaining packs",
                  order.lines.reduce(
                    (total, line) => total + line.quantityRemaining,
                    0,
                  ),
                ],
              ]}
            />
          </section>
          <section className="card mt-4 overflow-hidden">
            <div className="panel-toolbar">
              <SectionHeading title="Order lines" />
            </div>
            <Table>
              <thead className="table-head">
                <tr>
                  {[
                    "Medicine",
                    "Ordered packs",
                    "Received packs",
                    order.shortClosure
                      ? "Packs closed short"
                      : "Remaining packs",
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
                    <td className="table-cell">
                      {order.shortClosure
                        ? line.quantityShortClosed
                        : line.quantityRemaining}
                    </td>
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
          <section className="card mt-4 break-words p-4 sm:p-5">
            <SectionHeading icon={ClipboardList} title="Receipt history" />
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
                  {displayEventTimestamp(receipt.createdAt)} ·{" "}
                  {receipt.performedBy || "—"}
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
                      {line.costSource === "order_quote" &&
                        " (from order quote)"}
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
                      {displayEventTimestamp(movement.createdAt)} ·{" "}
                      {movement.performedBy || "—"} · {movement.medicineName} ·
                      Batch {movement.batchNumber} · {movement.quantityChange}{" "}
                      {movement.unit}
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

function PayableDialog({ order, path, close, onSaved }) {
  const [basis, setBasis] = useState(
    order.receivedAmount == null ? "invoice" : "receipts",
  );
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const write = useWrite();

  return (
    <Dialog title="Approve payable" close={close} busy={write.saving}>
      {({ requestClose }) => (
        <form
          className="dialog-panel max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            write.submit(
              () =>
                apiRequest(`${path}/payable`, {
                  method: "POST",
                  body: {
                    basis,
                    amount:
                      basis === "receipts" ? order.receivedAmount : amount,
                    sourceReference: reference,
                    previousApprovalId: order.payableApprovalId ?? null,
                  },
                }),
              onSaved,
            );
          }}
        >
          <DialogHeading
            title="Approve payable"
            description={order.orderNumber}
            onClose={requestClose}
          />
          <fieldset disabled={write.saving} className="dialog-body space-y-3">
            <label className="block text-sm font-medium">
              Approval basis
              <select
                className="input mt-1"
                value={basis}
                onChange={(event) => setBasis(event.target.value)}
              >
                {order.receivedAmount != null && (
                  <option value="receipts">
                    Recorded receipts · {money(order.receivedAmount)}
                  </option>
                )}
                <option value="invoice">Supplier invoice</option>
              </select>
            </label>
            {basis === "invoice" && (
              <label className="block text-sm font-medium">
                Approved invoice amount
                <input
                  className="input mt-1"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
            )}
            <label className="block text-sm font-medium">
              Source reference
              <input
                className="input mt-1"
                required
                maxLength={500}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            </label>
            {write.error && (
              <p className="api-error" role="alert">
                {write.error}
              </p>
            )}
          </fieldset>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={requestClose}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              Approve payable
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function ShortCloseDialog({ order, path, close, onSaved }) {
  const [reason, setReason] = useState("");
  const write = useWrite();
  const send = useOperation();
  const received = order.lines.reduce(
    (total, line) => total + line.quantityReceived,
    0,
  );
  const remaining = order.lines.reduce(
    (total, line) => total + line.quantityRemaining,
    0,
  );
  return (
    <Dialog title="Close purchase remainder" close={close} busy={write.saving}>
      {({ requestClose }) => (
        <form
          className="dialog-panel max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            write.submit(
              () =>
                send(`${path}/short-close`, {
                  reason,
                  expectedReceivedPacks: received,
                }),
              onSaved,
            );
          }}
        >
          <DialogHeading
            title="Close purchase remainder"
            onClose={requestClose}
            description={order.orderNumber}
          />
          <div className="dialog-body space-y-3">
            <p>
              {received} packs were received. Close the outstanding {remaining}{" "}
              packs.
            </p>
            <label className="block text-sm font-medium">
              Short-close reason
              <textarea
                className="input mt-1"
                maxLength={500}
                required
                disabled={write.saving}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {write.error && (
              <p role="alert" className="api-error">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={requestClose}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              Close remainder
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function ReceiptDialog({ order, path, close, onSaved }) {
  const [draft, setDraft] = useState({});
  const nextLot = useRef(1);
  const [invoice, setInvoice] = useState("");
  const [notes, setNotes] = useState("");
  const write = useWrite();
  const send = useOperation();
  const lines = order.lines.filter((line) => line.quantityRemaining > 0);
  const today = useBusinessDate();
  const active = lines.flatMap((line) =>
    (draft[line.id] || [])
      .filter((entry) => Number(entry.quantityReceived) > 0)
      .map((entry) => ({ line, entry })),
  );

  function changeLots(line, update) {
    setDraft((previous) => ({
      ...previous,
      [line.id]: update(previous[line.id] ?? [{ id: 0 }]),
    }));
  }

  function update(line, lotId, key, value) {
    changeLots(line, (lots) =>
      lots.map((lot) => (lot.id === lotId ? { ...lot, [key]: value } : lot)),
    );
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
      items: active.map(({ line, entry }) => ({
        purchaseOrderItemId: line.id,
        quantityReceived: Number(entry.quantityReceived),
        batchNumber: entry.batchNumber,
        expiryDate: entry.expiryDate,
        purchasePrice: entry.purchasePrice ? Number(entry.purchasePrice) : null,
        mrp: entry.mrp ? Number(entry.mrp) : null,
      })),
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
                const lots = draft[line.id] ?? [{ id: 0 }];
                return (
                  <fieldset
                    className="space-y-3 rounded-lg border p-3"
                    key={line.id}
                  >
                    <legend className="px-1 text-sm font-semibold">
                      {line.medicineName} · {line.quantityRemaining} packs
                      remaining
                    </legend>
                    {lots.map((entry, index) => (
                      <fieldset
                        className="grid gap-3 rounded border p-2 sm:grid-cols-3"
                        key={entry.id}
                      >
                        <legend className="px-1 text-sm">
                          Lot {index + 1}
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
                            required: Number(entry.quantityReceived) > 0,
                            maxLength: 80,
                          },
                          {
                            key: "expiryDate",
                            label: "Expiry date",
                            type: "date",
                            required: Number(entry.quantityReceived) > 0,
                            min: today,
                          },
                          {
                            key: "purchasePrice",
                            label: "Cost per pack (₹)",
                            decimal: true,
                            placeholder: String(line.unitCost),
                          },
                          {
                            key: "mrp",
                            label: "MRP per pack (₹)",
                            decimal: true,
                          },
                        ].map(({ key, label, decimal, ...input }) =>
                          decimal ? (
                            <DecimalField
                              key={key}
                              label={label}
                              {...input}
                              value={entry[key] ?? ""}
                              onValueChange={(value) =>
                                update(line, entry.id, key, value)
                              }
                            />
                          ) : (
                            <label key={key} className="text-sm font-medium">
                              {label}
                              <input
                                className="input mt-1"
                                {...input}
                                value={entry[key] ?? ""}
                                onInput={
                                  input.type === "date"
                                    ? (event) =>
                                        update(
                                          line,
                                          entry.id,
                                          key,
                                          event.currentTarget.value,
                                        )
                                    : undefined
                                }
                                onChange={(event) =>
                                  update(
                                    line,
                                    entry.id,
                                    key,
                                    event.target.value,
                                  )
                                }
                              />
                            </label>
                          ),
                        )}
                        {lots.length > 1 && (
                          <button
                            className="text-sm font-semibold text-rose-700"
                            type="button"
                            onClick={() =>
                              changeLots(line, (rows) =>
                                rows.filter((lot) => lot.id !== entry.id),
                              )
                            }
                          >
                            Remove lot {index + 1}
                          </button>
                        )}
                      </fieldset>
                    ))}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          const id = nextLot.current++;
                          changeLots(line, (rows) => [...rows, { id }]);
                        }}
                      >
                        Add lot for {line.medicineName}
                      </button>
                      <p className="text-xs text-slate-500">
                        Leave cost blank to use the order quote.
                      </p>
                    </div>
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
              <p role="alert" className="api-error">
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
