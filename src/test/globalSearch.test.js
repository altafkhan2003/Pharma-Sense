import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../services/api";
import { useGlobalSearch } from "../services/globalSearch";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("global search", () => {
  it("uses the API's result order and database IDs", async () => {
    setAccessToken("search-token");
    const items = [
      {
        type: "invoice",
        id: 41,
        title: "Aarav Shah",
        subtitle: "INV-2026-042",
      },
      { type: "medicine", id: 8, title: "Aspirin", subtitle: "ASP-PACK" },
    ];
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: { items } })),
      );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useGlobalSearch("a+b"));
    await waitFor(() => expect(result.current.data).toEqual({ items }));
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/search\?q=a%2Bb&limit=8$/);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer search-token",
    );
  });

  it("ignores results from an older search and skips blank queries", async () => {
    let finish;
    const fetch = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook(({ q }) => useGlobalSearch(q), {
      initialProps: { q: "Aarav" },
    });
    const signal = fetch.mock.calls[0][1].signal;
    rerender({ q: " " });
    expect(signal.aborted).toBe(true);
    await act(async () =>
      finish(
        new Response(JSON.stringify({ success: true, data: { items: [1] } })),
      ),
    );
    expect(result.current.data).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
