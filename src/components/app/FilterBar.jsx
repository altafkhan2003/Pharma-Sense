import { Search } from "lucide-react";

export function FilterBar({
  searchLabel,
  placeholder,
  query,
  setQuery,
  options,
  value,
  onChange,
  onClear,
}) {
  const initial = options[0][0];
  return (
    <div className="filter-bar">
      <label className="search-field w-full sm:w-64">
        <span className="sr-only">{searchLabel}</span>
        <Search size={15} aria-hidden="true" />
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
        />
      </label>
      <div
        className="filter-options"
        role="group"
        aria-label="Filter by status"
      >
        {options.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className="filter-option"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {(query || value !== initial) && (
        <button
          type="button"
          className="btn-secondary"
          onClick={
            onClear ??
            (() => {
              setQuery("");
              onChange(initial);
            })
          }
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
