import { errorText } from "../../services/api";

export function ApiFeedback({ request, loadingText = "Loading…" }) {
  if (request.error) {
    return (
      <div role="alert" className="api-error">
        <span>{errorText(request.error)}</span>
        <button
          type="button"
          className="btn-secondary"
          onClick={request.refresh}
        >
          Retry
        </button>
      </div>
    );
  }
  return request.loading ? (
    <p role="status" className="loading-state">
      <span className="loading-spinner" aria-hidden="true" />
      {loadingText}
    </p>
  ) : null;
}

export function Pagination({ request }) {
  const { page, pageSize, total, setPage, items } = request;
  const pages = Math.ceil(total / pageSize);
  if (
    request.loading ||
    request.error ||
    !Number.isInteger(pages) ||
    (pages <= 1 && page === 1)
  ) {
    return null;
  }
  return (
    <nav
      aria-label="Results pages"
      className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600"
    >
      <span>
        {items.length
          ? `${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + items.length}`
          : 0}{" "}
        of {total}
      </span>
      <button
        type="button"
        className="btn-secondary ml-auto"
        disabled={page === 1}
        onClick={() => setPage(page - 1)}
      >
        Previous
      </button>
      <span
        aria-current="page"
        className="rounded border border-brand-100 bg-brand-50 px-2 py-1 text-brand-700"
      >
        {page}
      </span>
      <button
        type="button"
        className="btn-secondary"
        disabled={page >= pages}
        onClick={() => setPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
