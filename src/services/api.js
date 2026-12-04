import { clearSaleDrafts, saleDraftLogoutKey } from "./saleDraft";

const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:7000"
).replace(/\/+$/, "");
const tokenKey = "pharmaSenseAccessToken";
const sessionEvents = new EventTarget();

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function errorText(error) {
  return error instanceof ApiError
    ? `${error.code} · ${error.message}`
    : error.message;
}

export function uncertainWrite(error) {
  return (
    error.name === "TimeoutError" ||
    error.code === "NETWORK_ERROR" ||
    error.code === "INVALID_RESPONSE" ||
    error.status >= 500
  );
}

export function accessToken() {
  return localStorage.getItem(tokenKey);
}

export function setAccessToken(token, error) {
  if (token) localStorage.setItem(tokenKey, token);
  else localStorage.removeItem(tokenKey);
  sessionEvents.dispatchEvent(new CustomEvent("change", { detail: error }));
}

export function subscribeToSession(listener) {
  const changed = (event) => listener(event.detail);
  const storageChanged = (event) => {
    if (event.key === saleDraftLogoutKey) clearSaleDrafts();
    if (event.key === tokenKey || event.key === null) listener();
  };
  sessionEvents.addEventListener("change", changed);
  window.addEventListener("storage", storageChanged);
  return () => {
    sessionEvents.removeEventListener("change", changed);
    window.removeEventListener("storage", storageChanged);
  };
}

export function subscribeToPermissions(listener) {
  sessionEvents.addEventListener("permissions", listener);
  return () => sessionEvents.removeEventListener("permissions", listener);
}

export async function apiRequest(
  path,
  {
    method = "GET",
    query,
    body,
    signal,
    protectedRequest = true,
    idempotencyKey,
    accept = "application/json",
  } = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== "" && value != null) params.set(key, value);
  }
  const token = protectedRequest ? accessToken() : null;
  const headers = { Accept: accept };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(
      `${apiBaseUrl}/api${path}${params.size ? `?${params}` : ""}`,
      {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      "NETWORK_ERROR",
      "Could not reach PharmaSense. Check your connection and try again.",
    );
  }
  if (
    response.ok &&
    accept === "application/pdf" &&
    response.headers.get("Content-Type")?.split(";")[0] === accept
  ) {
    return response.blob();
  }
  let envelope;
  try {
    envelope = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (
    response.ok &&
    envelope?.success === true &&
    Object.hasOwn(envelope, "data")
  ) {
    return envelope.data;
  }
  const error = new ApiError(
    envelope?.error?.code || "INVALID_RESPONSE",
    envelope?.error?.message || "PharmaSense returned an unexpected response.",
    response.status,
  );
  if (response.status === 401 && token && token === accessToken()) {
    setAccessToken(null, error);
  }
  if (response.status === 403 && token && token === accessToken()) {
    sessionEvents.dispatchEvent(new Event("permissions"));
  }
  throw error;
}
