import { DecimalField } from "../DecimalField";

export function InvoiceFilters({
  values,
  onChange,
  statusKey = "paymentStatus",
  creditOnly = false,
  paymentLabel = "Payment method",
}) {
  return (
    <>
      {[
        ["customer", "Customer", "text"],
        ["medicine", "Medicine name or SKU", "text"],
        ["from", "From date", "date"],
        ["to", "To date", "date"],
      ]
        .filter(([key]) => !creditOnly || key !== "medicine")
        .map(([key, label, type]) => (
          <label className="text-sm font-medium" key={key}>
            {label}
            <input
              className="input mt-1"
              type={type}
              placeholder={key === "customer" ? "Name or phone" : undefined}
              maxLength={type === "text" ? 160 : undefined}
              value={values[key] || ""}
              onChange={(event) => onChange(key, event.target.value)}
            />
          </label>
        ))}
      {!creditOnly && (
        <>
          {[
            ["minAmount", "Minimum amount"],
            ["maxAmount", "Maximum amount"],
          ].map(([key, label]) => (
            <DecimalField
              key={key}
              label={label}
              min={0}
              value={values[key] || ""}
              onValueChange={(value) => onChange(key, value)}
            />
          ))}
          <label className="text-sm font-medium">
            {paymentLabel}
            <select
              className="input mt-1"
              aria-label={paymentLabel}
              value={values.paymentMethod || ""}
              onChange={(event) =>
                onChange("paymentMethod", event.target.value)
              }
            >
              <option value="">All</option>
              {["Cash", "UPI", "Card", "Credit"].map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Payment status
            <select
              className="input mt-1"
              value={values[statusKey] || "all"}
              onChange={(event) => onChange(statusKey, event.target.value)}
            >
              <option value="all">All</option>
              {["Paid", "Pending", "Partial", "Refunded", "Cancelled"].map(
                (option) => (
                  <option key={option} value={option.toLowerCase()}>
                    {option}
                  </option>
                ),
              )}
            </select>
          </label>
        </>
      )}
    </>
  );
}
