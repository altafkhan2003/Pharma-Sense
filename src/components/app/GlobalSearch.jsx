import { useEffect, useState } from "react";
import { Boxes, FileText, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { searchRecords } from "../../services/globalSearch";

export function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const results = searchRecords(debouncedQuery);
  function choose(result) {
    setQuery("");
    setDebouncedQuery("");
    navigate(
      result.type === "medicine"
        ? `/stock/${result.id}`
        : `/sales/${result.id}`,
    );
  }
  return (
    <div className="relative hidden max-w-md flex-1 sm:block">
      <Search
        className="pointer-events-none absolute left-3 top-2.5 text-slate-400"
        size={18}
      />
      <input
        aria-label="Search medicines and invoices"
        className="w-full rounded-lg bg-slate-50 py-2 pl-10 pr-3 text-sm text-slate-700 outline-none ring-brand-500 placeholder:text-slate-400 focus:ring-2"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search medicines, invoices..."
      />
      {debouncedQuery && (
        <div className="absolute z-40 mt-2 w-full overflow-hidden rounded-xl border border-slate-100 bg-white py-1 shadow-xl">
          {results.length ? (
            results.map((result) => {
              const Icon = result.type === "medicine" ? Boxes : FileText;
              return (
                <button
                  type="button"
                  key={`${result.type}-${result.id}`}
                  onClick={() => choose(result)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-50"
                >
                  <span className="rounded-lg bg-brand-50 p-2 text-brand-600">
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-sm">{result.title}</b>
                    <small className="block truncate text-slate-400">
                      {result.type === "medicine" ? "Medicine" : "Invoice for"}{" "}
                      · {result.subtitle}
                    </small>
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-4 py-4 text-center text-sm text-slate-400">
              No results found.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
