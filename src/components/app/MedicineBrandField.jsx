import { useId, useRef, useState } from "react";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "./ApiFeedback";

export function MedicineBrandField({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const input = useRef(null);
  const id = useId();
  const request = useApiData(
    open ? queryPath("/medicines/brands", { q: value.trim() }) : null,
  );
  const brands = request.data || [];
  const show = open && (brands.length > 0 || request.loading || request.error);

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (show && event.key === "Escape") {
          event.stopPropagation();
          input.current.focus();
          setOpen(false);
        }
      }}
    >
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
        aria-controls={show ? `${id}-suggestions` : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
      />
      {show && (
        <div
          id={`${id}-suggestions`}
          role="region"
          aria-label="Brand suggestions"
          className="card absolute z-10 mt-1 max-h-48 w-full overflow-y-auto overscroll-contain shadow-lg"
        >
          {brands.map((brand) => (
            <button
              key={brand}
              type="button"
              className="block w-full break-words px-3 py-2 text-left text-sm hover:bg-brand-50 focus-visible:bg-brand-50"
              onClick={() => {
                onChange(brand);
                input.current.focus();
                setOpen(false);
              }}
            >
              {brand}
            </button>
          ))}
          <ApiFeedback request={request} loadingText="Searching brands…" />
        </div>
      )}
    </div>
  );
}
