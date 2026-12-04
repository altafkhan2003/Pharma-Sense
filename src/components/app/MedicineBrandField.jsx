import { useId, useRef, useState } from "react";
import { useCombobox } from "../../hooks/useCombobox";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "./ApiFeedback";

export function MedicineBrandField({ value, onChange }) {
  const [visited, setVisited] = useState(false);
  const input = useRef(null);
  const id = useId();
  const request = useApiData(
    visited ? queryPath("/medicines/brands", { q: value.trim() }) : null,
  );
  const brands = request.data ?? [];
  const combo = useCombobox({
    items: brands,
    onSelect(brand) {
      onChange(brand);
      input.current.focus();
    },
  });

  return (
    <div className="relative min-w-0" onBlur={combo.onBlur}>
      <label className="block text-sm font-medium" htmlFor={id}>
        Brand
      </label>
      <input
        id={id}
        ref={input}
        className="input mt-1"
        value={value}
        autoComplete="off"
        maxLength={120}
        {...combo.inputProps}
        onFocus={() => {
          setVisited(true);
          combo.inputProps.onFocus();
        }}
        onChange={(event) => {
          onChange(event.target.value);
          combo.searchChanged();
        }}
      />
      {combo.expanded && (
        <div className="card absolute z-10 mt-1 max-h-48 w-full overflow-y-auto overscroll-contain shadow-lg">
          <div id={combo.listId} role="listbox" aria-label="Brand suggestions">
            {brands.map((brand, index) => (
              <button
                key={brand}
                type="button"
                {...combo.optionProps(index)}
                className="block w-full px-3 py-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-brand-50 aria-selected:bg-brand-50"
              >
                {brand}
              </button>
            ))}
          </div>
          <ApiFeedback request={request} loadingText="Searching brands…" />
          {request.data && (
            <p
              role="status"
              className={
                brands.length ? "sr-only" : "px-3 py-2 text-sm text-slate-600"
              }
            >
              {brands.length
                ? `${brands.length} brand suggestions.`
                : "No brand suggestions."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
