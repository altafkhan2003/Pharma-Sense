import { useEffect, useId, useState } from "react";
import { useCombobox } from "../../hooks/useCombobox";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "./ApiFeedback";

const pageSize = 12;

function packSize(medicine) {
  const { packageQuantity, packageUnit, baseUnit, description } = medicine;
  if (packageUnit && packageUnit !== baseUnit && packageQuantity && baseUnit)
    return `${packageQuantity} ${baseUnit}${packageQuantity === 1 ? "" : "s"} per ${packageUnit}`;
  return description?.match(/^\d+ mL per (bottle|vial)$/i)?.[0] || packageUnit;
}

export function MedicineNameField({
  value,
  onChange,
  onSelect,
  error,
  disabled,
}) {
  const id = useId();
  const [settledQuery, setSettledQuery] = useState("");
  const [pages, setPages] = useState({ query: "", previous: [] });
  const query = value.trim();
  const previous = pages.query === query ? pages.previous : [];
  const settled = settledQuery === query;
  const page = previous.length / pageSize + 1;

  useEffect(() => {
    if (disabled || settled) return;
    const timer = setTimeout(() => setSettledQuery(query), 200);
    return () => clearTimeout(timer);
  }, [query, disabled, settled]);

  const request = useApiData(
    !disabled && query && settled
      ? queryPath("/medicines/name-matches", { q: query, page, pageSize })
      : null,
  );
  const items = previous.concat(request.data?.items ?? []);
  const hasMore = Boolean(request.data && page * pageSize < request.data.total);
  function loadMore() {
    if (hasMore)
      setPages({ query, previous: previous.concat(request.data.items) });
  }

  const combo = useCombobox({
    items,
    onSelect,
    enabled: Boolean(query) && !disabled,
    hasMore,
    onMore: loadMore,
  });
  return (
    <div className="relative min-w-0" onBlur={combo.onBlur}>
      <label className="block text-sm font-medium" htmlFor={id}>
        Medicine Name
      </label>
      <input
        id={id}
        required
        disabled={disabled}
        maxLength={180}
        autoComplete="off"
        value={value}
        {...combo.inputProps}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className="input mt-1"
        onChange={(event) => {
          if (event.target.value.trim() !== query)
            setPages({ query: event.target.value.trim(), previous: [] });
          onChange(event.target.value);
          combo.searchChanged();
        }}
      />
      {error && (
        <span id={`${id}-error`} className="mt-1 block text-xs text-rose-700">
          {error}
        </span>
      )}
      {combo.expanded && (
        <div
          className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-lg"
          onScroll={(event) => {
            const { scrollTop, scrollHeight, clientHeight } =
              event.currentTarget;
            if (scrollHeight - clientHeight - scrollTop <= 48) loadMore();
          }}
          key={query}
        >
          <div
            id={combo.listId}
            role="listbox"
            aria-label="Matching medicines"
            className="divide-y"
          >
            {items.map((medicine, index) => (
              <button
                key={medicine.id}
                type="button"
                {...combo.optionProps(index)}
                className="block w-full px-3 py-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-brand-50 aria-selected:bg-brand-50"
              >
                <strong>{medicine.name}</strong>
                {!medicine.isActive && (
                  <span className="ml-2 text-xs font-medium text-slate-600">
                    Inactive
                  </span>
                )}
                <span className="block text-xs text-slate-600">
                  {[medicine.brand, medicine.sku, packSize(medicine)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            ))}
          </div>
          {(!settled || request.loading || request.error) && (
            <div className="px-3 py-2">
              <ApiFeedback
                request={settled ? request : { loading: true }}
                loadingText="Searching medicines…"
              />
            </div>
          )}
          {settled && request.data && (
            <p
              role="status"
              className={
                items.length ? "sr-only" : "px-3 py-2 text-sm text-slate-600"
              }
            >
              {items.length
                ? `${items.length} of ${request.data.total} matching medicines.`
                : "No matching medicines."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
