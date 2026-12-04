import { useEffect, useRef, useState } from "react";
import { Boxes, FileText, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useCombobox } from "../../hooks/useCombobox";
import { useGlobalSearch } from "../../services/globalSearch";
import { errorText } from "../../services/api";
import "./GlobalSearch.css";

export function GlobalSearch({ scope }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const input = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const settled = debounced === query;
  const search = useGlobalSearch(settled ? debounced : "", scope);
  const results = settled ? (search.data?.items ?? []) : [];
  const combo = useCombobox({
    items: results,
    enabled: Boolean(query.trim()),
    onSelect(result) {
      setQuery("");
      setDebounced("");
      navigate(
        result.type === "medicine"
          ? `/stock/${result.id}`
          : `/sales/${result.id}`,
      );
    },
  });

  return (
    <div
      className="global-search search-field mr-auto w-full max-w-[450px] flex-1"
      onBlur={combo.onBlur}
    >
      <Search aria-hidden="true" size={15} />
      <svg className="global-search-border" aria-hidden="true">
        <rect rx="19" pathLength="100" />
      </svg>
      <input
        ref={input}
        type="search"
        {...combo.inputProps}
        aria-label="Search medicines and invoices"
        autoComplete="off"
        className="input pr-8 [&::-webkit-search-cancel-button]:hidden"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          combo.searchChanged();
        }}
        placeholder="Search medicines and invoices…"
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            setDebounced("");
            input.current.focus();
            combo.close();
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500"
        >
          <X size={17} aria-hidden="true" />
        </button>
      )}
      {combo.expanded && (
        <div className="global-search-results card absolute left-0 z-40 mt-2 max-h-80 w-full overflow-auto py-1 shadow-lg">
          <div id={combo.listId} role="listbox" aria-label="Search results">
            {results.map((result, index) => {
              const Icon = result.type === "medicine" ? Boxes : FileText;
              return (
                <button
                  type="button"
                  {...combo.optionProps(index)}
                  key={`${result.type}-${result.id}`}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-50 aria-selected:bg-brand-50"
                >
                  <span
                    className="shrink-0 rounded-lg bg-brand-50 p-2 text-brand-600"
                    aria-hidden="true"
                  >
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <b className="block text-sm">{result.title}</b>
                    <small className="block text-slate-600">
                      {result.type === "medicine" ? "Medicine" : "Invoice"} ·{" "}
                      {result.subtitle}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          {!settled || search.loading ? (
            <p role="status" className="p-4 text-sm text-slate-600">
              Searching…
            </p>
          ) : search.error ? (
            <p role="alert" className="p-4 text-sm text-rose-700">
              {errorText(search.error)}
            </p>
          ) : results.length ? (
            <p role="status" className="sr-only">
              {results.length} search results.
            </p>
          ) : (
            <p
              role="status"
              className="px-4 py-4 text-center text-sm text-slate-600"
            >
              No results for “{debounced}”. Clear search to try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
