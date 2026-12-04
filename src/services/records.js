import { ApiError, apiRequest } from "./api";

export function recordPath(collection, id) {
  return /^[1-9]\d*$/.test(String(id)) ? `/${collection}/${id}` : null;
}

export function displayDate(
  value,
  options = { day: "numeric", month: "short", year: "numeric" },
) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(
        date,
      );
}

export function displayEventTimestamp(value) {
  if (!value) return "—";
  return value.endsWith("Z")
    ? `${value.slice(0, 19).replace("T", " ")} UTC`
    : value;
}

export function statusKey(status) {
  return (
    status
      ?.trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_") || ""
  );
}

export function statusLabel(status) {
  const key = statusKey(status);
  if (key === "out_of_stock") return "Out of Stock";
  return key
    ? key
        .replaceAll("_", " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
    : "—";
}

export function medicineView(medicine) {
  const labels = [statusKey(medicine.status)];
  if (medicine.isOutOfStock) labels.push("out_of_stock");
  if (medicine.isLowStock) labels.push("low_stock");
  if (medicine.isExpiringSoon) labels.push("expiring_soon");
  return {
    ...medicine,
    stockQty: medicine.quantityOnHand,
    price: medicine.catalogueOnly ? null : medicine.sellingPrice,
    statusLabel: statusLabel(medicine.status),
    statuses: [...new Set(labels.filter(Boolean))],
  };
}

export function medicinePack(record) {
  if (!record.packageUnit) return "";
  return record.packageQuantity && record.baseUnit
    ? `${record.packageUnit} · ${record.packageQuantity} × ${record.baseUnit}`
    : record.packageUnit;
}

export function medicineIdentity(record) {
  return [
    record.brand,
    record.sku,
    record.activeIngredient,
    record.strength,
    record.dosageForm,
    medicinePack(record),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function stockQuantity(record) {
  const packCount = record.quantityOnHand ?? record.stockQty;
  if (packCount == null) return "—";
  const packLabel =
    record.packageUnit || (packCount > 0 && record.unit) || "pack";
  const packs = `${packCount.toLocaleString("en-IN")} ${packLabel}${packCount === 1 || packLabel.endsWith("s") ? "" : "s"}`;
  const loose =
    record.looseQuantity ??
    (record.stockInBaseUnits != null
      ? record.stockInBaseUnits % (record.packageQuantity || 1)
      : 0);
  const unit = record.baseUnit || "unit";
  return loose
    ? `${packs} + ${loose.toLocaleString("en-IN")} ${unit}${loose === 1 || unit.endsWith("s") ? "" : "s"}`
    : packs;
}

export function expiryView(batch) {
  return {
    ...batch,
    id: batch.batchId ?? batch.id,
    name: batch.medicineName,
    brand: batch.brand,
    batch: batch.batchNumber,
    date: batch.expiryDate,
    days: batch.daysRemaining,
    state: statusKey(batch.status),
  };
}

export function supplierView(supplier) {
  return {
    ...supplier,
    status: statusLabel(supplier.status),
    followUp: supplier.followUpRequired,
  };
}

export function orderView(order) {
  return {
    ...order,
    status: statusLabel(order.workflowStatus ?? order.status),
    deliveryStatus: statusLabel(order.displayStatus),
    supplier: order.supplierName,
    items: order.itemCount,
    expected: displayDate(order.expectedDeliveryDate),
    amount: order.totalAmount,
  };
}

export function invoiceView(invoice) {
  const lines = invoice.lines || [];
  return {
    ...invoice,
    lines,
    customer: invoice.customerName,
    items:
      invoice.itemCount ??
      (lines.length
        ? lines.reduce((count, line) => count + line.quantity, 0)
        : undefined),
    payment: invoice.paymentMethod,
    total: invoice.totalAmount,
    tax: invoice.taxAmount,
    status: statusLabel(invoice.paymentStatus),
  };
}

export function saveApiSupplier(form) {
  const {
    id,
    name,
    contactPerson,
    phone,
    email,
    address,
    paymentTerms,
    categories,
    gstin,
  } = form;
  return apiRequest(id ? recordPath("suppliers", id) : "/suppliers", {
    method: id ? "PUT" : "POST",
    body: {
      name,
      contactPerson,
      phone,
      email,
      address,
      paymentTerms,
      categories,
      gstin,
      status: form.status.toLowerCase(),
      followUpRequired: Boolean(form.followUp),
    },
  });
}

export async function fetchReportSnapshot(path, query = {}) {
  const result = await apiRequest(`${path}/snapshot`, { query });
  if (!Array.isArray(result?.items) || result.total !== result.items.length) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "PharmaSense did not return the complete report snapshot.",
    );
  }
  return result.items;
}
