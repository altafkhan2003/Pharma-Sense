import { queryPath, useApiData } from "../hooks/useApiData";

export function useGlobalSearch(query, scope) {
  const trimmed = query.trim();
  return useApiData(
    trimmed ? queryPath("/search", { q: trimmed, limit: 8 }) : null,
    scope,
  );
}
