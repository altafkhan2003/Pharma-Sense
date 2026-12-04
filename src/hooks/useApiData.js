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

export function useApiData(path, scope) {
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
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(path && !current),
    refresh: () => setRevision((value) => value + 1),
  };
}

export function useBusinessDate() {
  const { data } = useApiData("/business-date");
  return data?.businessDate;
}

export function useApiPage(path, filters, pageSize = 20, pagination) {
  const filterPath = queryPath(path, filters);
  const [selection, setSelection] = useState(null);
  const page =
    pagination?.page ?? (selection?.path === filterPath ? selection.page : 1);
  const result = useApiData(queryPath(path, { ...filters, page, pageSize }));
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
