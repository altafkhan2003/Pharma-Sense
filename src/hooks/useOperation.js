import { useRef } from "react";
import { apiRequest } from "../services/api";

export function newOperationKey() {
  return Array.from(
    globalThis.crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function useOperation() {
  const pending = useRef(new Map());

  return async (path, body) => {
    const request = JSON.stringify([path, body]);
    const key = pending.current.get(request) || newOperationKey();
    pending.current.set(request, key);
    const result = await apiRequest(path, {
      method: "POST",
      idempotencyKey: key,
      body,
    });
    pending.current.delete(request);
    return result;
  };
}
