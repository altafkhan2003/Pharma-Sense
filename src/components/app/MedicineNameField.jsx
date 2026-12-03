import { useEffect, useId, useState } from "react";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "./ApiFeedback";

const PAGE_SIZE = 12;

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
  const [open, setOpen] = useState(false);
  const [settledQuery, setSettledQuery] = useState("");
  const [pages, setPages] = useState([]);
  const query = value.trim();
  const showResults = open && Boolean(query) && !disabled;

  useEffect(() => {
    if (!showResults || settledQuery === query) return;
    const timer = setTimeout(() => setSettledQuery(query), 200);
    return () => clearTimeout(timer);
  }, [showResults, query, settledQuery]);

  const page = pages.length + 1;
  const request = useApiData(
    showResults && settledQuery === query
      ? queryPath("/medicines/name-matches", {
          q: query,
          page,
          pageSize: PAGE_SIZE,
        })
      : null,
  );
  const items = pages.flat().concat(request.data?.items || []);

  function loadMore(event) {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    if (
      !request.data ||
      page * PAGE_SIZE >= request.data.total ||
      scrollHeight - clientHeight - scrollTop > 48
    )
      return;
    setPages((current) =>
      current === pages ? [...current, request.data.items] : current,
    );
  }

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && showResults) {
          event.stopPropagation();
          event.currentTarget.querySelector("input").focus();
          setOpen(false);
        }
      }}
    >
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
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-controls={showResults ? `${id}-results` : undefined}
        className="input mt-1"
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          if (event.target.value.trim() !== query) setPages([]);
          onChange(event.target.value);
          setOpen(true);
        }}
      />
      {error && (
        <span id={`${id}-error`} className="mt-1 block text-xs text-rose-700">
          {error}
        </span>
      )}
      {showResults && (
        <div
          id={`${id}-results`}
          role="region"
          aria-label="Matching medicines"
          className="absolute z-10 mt-1 max-h-56 w-full divide-y overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-lg"
          tabIndex={0}
          onScroll={loadMore}
          key={query}
        >
          {items.map((medicine) => (
            <button
              key={medicine.id}
              type="button"
              className="block w-full px-3 py-2 text-left text-sm hover:bg-brand-50 focus-visible:bg-brand-50"
              onClick={() => onSelect(medicine)}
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
          {(request.loading || request.error || settledQuery !== query) && (
            <div className="px-3 py-2">
              <ApiFeedback
                request={settledQuery === query ? request : { loading: true }}
                loadingText="Searching medicines…"
              />
            </div>
          )}
          {request.data && !items.length && (
            <p role="status" className="px-3 py-2 text-sm text-slate-600">
              No matching medicines.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
