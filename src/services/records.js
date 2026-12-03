import { ApiError, apiRequest } from "./api";

export function recordPath(collection, id) {
  return /^[1-9]\d*$/.test(String(id)) ? `/${collection}/${id}` : null;
}

export function localDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export function displayDate(
  value,
  options = { day: "numeric", month: "short", year: "numeric" },
) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", options).format(date);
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

export async function fetchAllPages(path, query = {}) {
  const pageSize = 200;
  const rows = [];
  for (let page = 1; ; page += 1) {
    const result = await apiRequest(path, {
      query: { ...query, page, pageSize },
    });
    if (!Array.isArray(result?.items) || !Number.isInteger(result.total)) {
      throw new ApiError(
        "INVALID_RESPONSE",
        "PharmaSense did not return a paginated result.",
      );
    }
    rows.push(...result.items);
    if (rows.length >= result.total) return rows;
    if (!result.items.length) {
      throw new ApiError(
        "INVALID_RESPONSE",
        "The report ended before all records were returned.",
      );
    }
  }
}
