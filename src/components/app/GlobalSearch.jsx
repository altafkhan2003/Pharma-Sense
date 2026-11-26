import { useEffect, useRef, useState } from "react";
import { Boxes, FileText, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useGlobalSearch } from "../../services/globalSearch";
import { errorText } from "../../services/api";
export function GlobalSearch({ medicines = true, invoices = true }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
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
  const search = useGlobalSearch(
    open && debounced === query ? debounced : "",
    `${medicines}:${invoices}`,
  );
  const results = search.data?.items || [];
  const searchLabel =
    medicines && invoices
      ? "Search medicines and invoices"
      : medicines
        ? "Search medicines"
        : "Search invoices";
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
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      choose(results[active]);
    }
  }
  return (
    <div ref={box} className="relative mx-3 min-w-0 max-w-md flex-1 sm:mx-0">
      <Search
        className="pointer-events-none absolute left-3 top-2.5 text-slate-400"
        size={18}
      />
      <input
        type="search"
        role="combobox"
        aria-label={searchLabel}
        aria-expanded={open && Boolean(debounced)}
        aria-controls="global-search-results"
        aria-activedescendant={
          open && results[active] ? `global-result-${active}` : undefined
        }
        autoComplete="off"
        className="w-full rounded-lg bg-slate-50 py-2 pl-10 pr-8 text-sm text-slate-700 outline-none ring-brand-500 placeholder:text-slate-400 focus:ring-2"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={keyDown}
        placeholder={`${searchLabel}…`}
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            setDebounced("");
          }}
          className="absolute right-2 top-2 text-slate-500"
        >
          <X size={17} />
        </button>
      )}
      {open && debounced && (
        <div
          id="global-search-results"
          role="listbox"
          className="absolute z-40 mt-2 max-h-80 w-full overflow-auto rounded-xl border border-slate-100 bg-white py-1 shadow-xl"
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
                    <b className="block truncate text-sm">{result.title}</b>
                    <small className="block truncate text-slate-500">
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
