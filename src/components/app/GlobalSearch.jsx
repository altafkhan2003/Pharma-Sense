import { useEffect, useRef, useState } from "react";
import { Boxes, FileText, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useGlobalSearch } from "../../services/globalSearch";
import { errorText } from "../../services/api";
import "./GlobalSearch.css";
export function GlobalSearch({ scope }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const closeOutside = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  const popup = open && Boolean(debounced && query.trim());
  const search = useGlobalSearch(
    popup && debounced === query ? debounced : "",
    scope,
  );
  const results = search.data?.items || [];
  function choose(result) {
    setQuery("");
    setDebounced("");
    setOpen(false);
    navigate(
      result.type === "medicine"
        ? `/stock/${result.id}`
        : `/sales/${result.id}`,
    );
  }
  function keyDown(e) {
    if (e.key === "Escape") {
      setOpen(false);
      e.currentTarget.blur();
    } else if (e.key === "ArrowDown" && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter" && popup && results[active]) {
      e.preventDefault();
      choose(results[active]);
    }
  }
  return (
    <div
      ref={box}
      className="global-search search-field mr-auto w-full max-w-[450px] flex-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search aria-hidden="true" size={15} />
      <svg className="global-search-border" aria-hidden="true">
        <rect rx="19" pathLength="100" />
      </svg>
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search medicines and invoices"
        aria-expanded={popup}
        aria-controls={popup ? "global-search-results" : undefined}
        aria-activedescendant={
          popup && results[active] ? `global-result-${active}` : undefined
        }
        autoComplete="off"
        className="input pr-8 [&::-webkit-search-cancel-button]:hidden"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={keyDown}
        placeholder="Search medicines and invoices…"
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            input.current.focus();
            setQuery("");
            setDebounced("");
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500"
        >
          <X size={17} />
        </button>
      )}
      {popup && (
        <div
          id="global-search-results"
          role="listbox"
          className="global-search-results card absolute left-0 z-40 mt-2 max-h-80 w-full overflow-auto py-1 shadow-lg"
        >
          {search.loading || debounced !== query ? (
            <p role="status" className="p-4 text-sm text-slate-500">
              Searching…
            </p>
          ) : search.error ? (
            <p role="alert" className="p-4 text-sm text-rose-700">
              {errorText(search.error)}
            </p>
          ) : results.length ? (
            results.map((result, i) => {
              const Icon = result.type === "medicine" ? Boxes : FileText;
              return (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={active === i}
                  id={`global-result-${i}`}
                  key={`${result.type}-${result.id}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(result)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left ${active === i ? "bg-brand-50" : "hover:bg-brand-50"}`}
                >
                  <span className="rounded-lg bg-brand-50 p-2 text-brand-600">
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0">
                    <b className="block break-words text-sm md:truncate">{result.title}</b>
                    <small className="block break-words text-slate-500 md:truncate">
                      {result.type === "medicine" ? "Medicine" : "Invoice"} ·{" "}
                      {result.subtitle}
                    </small>
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-4 py-4 text-center text-sm text-slate-500">
              No results for “{debounced}”. Clear search to try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
