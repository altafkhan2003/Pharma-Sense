import { useState } from "react";
import { Search } from "lucide-react";
import { useCombobox } from "../../hooks/useCombobox";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { medicineIdentity, medicineView } from "../../services/records";
import { ApiFeedback } from "./ApiFeedback";
import { money } from "./PageLayout";

const pageSize = 12;

export function SaleMedicinePicker({
  input,
  query,
  setQuery,
  onSelect,
  availability,
  looseAvailable,
  disabled,
  pilot,
}) {
  const [pages, setPages] = useState({ query, previous: [] });
  const previous = pages.query === query ? pages.previous : [];
  const page = previous.length / pageSize + 1;
  const request = useApiData(
    !disabled
      ? queryPath("/sales/catalogue", {
          q: query.trim(),
          page,
          pageSize,
          includeUnavailable: true,
        })
      : null,
  );
  const results = previous.concat(request.data?.items ?? []).map(medicineView);
  const hasMore = Boolean(request.data && page * pageSize < request.data.total);

  function loadMore() {
    if (!hasMore) return;
    setPages({ query, previous: previous.concat(request.data.items) });
  }

  const combo = useCombobox({
    items: results,
    onSelect: (item) => {
      input.current?.focus();
      onSelect(item);
    },
    enabled: !disabled,
    isDisabled: (item) => Boolean(availability(item)),
    hasMore,
    onMore: loadMore,
  });

  function change(next) {
    setPages({ query: next, previous: [] });
    setQuery(next);
    combo.searchChanged();
  }

  return (
    <section className="card min-w-0 p-3 sm:p-4">
      <label
        className="block text-sm font-medium"
        htmlFor="sale-medicine-search"
      >
        Search medicines for sale
      </label>
      <div className="search-field mt-1" onBlur={combo.onBlur}>
        <Search aria-hidden="true" size={15} />
        <input
          id="sale-medicine-search"
          ref={input}
          data-dialog-autofocus
          {...combo.inputProps}
          className="input pr-14"
          value={query}
          autoComplete="off"
          maxLength={200}
          disabled={disabled}
          onChange={(event) => change(event.target.value)}
          placeholder={
            pilot
              ? "Name, SKU, strength or pack barcode…"
              : "Name, brand or SKU…"
          }
        />
        {query && (
          <button
            type="button"
            aria-label="Clear medicine search"
            disabled={disabled}
            className="absolute right-3 top-2.5 text-sm font-semibold text-brand-700"
            onClick={() => {
              input.current?.focus();
              change("");
            }}
          >
            Clear
          </button>
        )}
        {combo.expanded && (
          <div
            className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-lg"
            onScroll={(event) => {
              const { scrollTop, scrollHeight, clientHeight } =
                event.currentTarget;
              if (scrollHeight - scrollTop - clientHeight <= 48) loadMore();
            }}
            key={query}
          >
            <div
              id={combo.listId}
              role="listbox"
              aria-label="Medicine search results"
              className="divide-y"
            >
              {results.map((item, index) => {
                const unavailable = availability(item);
                return (
                  <button
                    type="button"
                    {...combo.optionProps(index)}
                    key={item.id}
                    className="block w-full px-4 py-2.5 text-left text-sm [overflow-wrap:anywhere] aria-selected:bg-brand-50 aria-disabled:text-slate-500 hover:bg-brand-50"
                  >
                    <b>{item.name}</b>
                    <span className="block text-xs text-slate-600">
                      {medicineIdentity(item)}
                    </span>
                    <small className="block">
                      {unavailable || (
                        <>
                          {item.stockQty > 0 &&
                            `${item.stockQty} packs · ${money(item.price)} per pack`}
                          {looseAvailable(item) &&
                            `${item.stockQty > 0 ? " · " : ""}${item.stockInBaseUnits} ${item.baseUnit} available loose`}
                        </>
                      )}
                    </small>
                  </button>
                );
              })}
            </div>
            {(request.loading || request.error) && (
              <div className="px-3 py-2">
                <ApiFeedback
                  request={request}
                  loadingText="Searching medicines…"
                />
              </div>
            )}
            {request.data && !results.length && (
              <p role="status" className="px-4 py-3 text-sm text-slate-600">
                No matching medicines.
              </p>
            )}
            {request.data && results.length > 0 && (
              <p role="status" className="sr-only">
                {results.length} of {request.data.total} medicines. Use arrow
                keys to browse.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
