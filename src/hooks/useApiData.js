import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

export function queryPath(path, query) {
  if (!path) return null;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== "" && value != null) params.set(key, value);
  }
  return params.size ? `${path}?${params}` : path;
}

export function useDebouncedValue(value) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export function useDebouncedFilters(filters, fields, scope) {
  const values = Object.fromEntries(
    fields.map((key) => [key, filters[key] || ""]),
  );
  const input = JSON.stringify({ scope, values });
  const settled = useDebouncedValue(input);
  const result = JSON.parse(settled);
  const sameScope = result.scope === scope;
  return {
    filters: { ...filters, ...(sameScope ? result.values : values) },
    pending: sameScope && input !== settled,
  };
}

export function useApiData(path, scope, { keepPrevious = false } = {}) {
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setResponse({ path, revision, scope, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResponse({ path, revision, scope, error });
      });
    return () => controller.abort();
  }, [path, revision, scope]);

  const current =
    path &&
    response?.path === path &&
    response.revision === revision &&
    response.scope === scope
      ? response
      : null;
  const previous =
    keepPrevious &&
    path &&
    !current &&
    response?.scope === scope &&
    response?.path?.split("?")[0] === path.split("?")[0]
      ? response.data
      : undefined;
  return {
    data: current ? current.data : previous,
    error: current?.error,
    loading: Boolean(path && !current),
    refresh: () => setRevision((value) => value + 1),
  };
}

export function useBusinessDate() {
  const { data } = useApiData("/business-date");
  return data?.businessDate;
}

export function useApiPage(path, filters, pageSize = 20, pagination, options) {
  const filterPath = queryPath(path, filters);
  const [selection, setSelection] = useState(null);
  const page =
    pagination?.page ?? (selection?.path === filterPath ? selection.page : 1);
  const result = useApiData(
    queryPath(path, { ...filters, page, pageSize }),
    options?.scope,
    options,
  );
  return {
    ...result,
    items: result.data?.items || [],
    total: result.data?.total,
    page,
    pageSize,
    setPage:
      pagination?.setPage ??
      ((next) => setSelection({ path: filterPath, page: next })),
  };
}
