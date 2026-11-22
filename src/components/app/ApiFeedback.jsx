import { errorText } from "../../services/api";

export function ApiFeedback({ request, loadingText = "Loading…" }) {
  if (request.error) {
    return (
      <div
        role="alert"
        className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
      >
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
    <p role="status" className="p-3 text-sm text-slate-500">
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
      className="flex flex-wrap items-center gap-3 border-t p-4 text-sm text-slate-500"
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
