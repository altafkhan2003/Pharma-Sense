import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { accessToken, apiRequest, setAccessToken } from "../services/api";
import { currentUser, login } from "../services/auth";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });
const success = (data) => json({ success: true, data });
const failure = (code, message, status) =>
  json({ success: false, error: { code, message } }, status);
const user = {
  id: 17,
  fullName: "Asha Patel",
  email: "asha@example.test",
  role: "owner",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Flask authentication", () => {
  it("logs in with the API, then validates the Bearer session", async () => {
    const legacyAccounts =
      '[{"email":"legacy@example.test","password":"legacy-password"}]';
    localStorage.setItem("pharmaSenseUsers", legacyAccounts);
    localStorage.setItem("pharmaSenseSession", '{"fullName":"Legacy User"}');
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(success({ accessToken: "server-token", user }))
      .mockResolvedValueOnce(success(user));
    vi.stubGlobal("fetch", fetch);

    const password = "example-password";
    await expect(login(user.email, password)).resolves.toEqual(user);
    await expect(currentUser()).resolves.toEqual(user);
    const [loginRequest, validation] = fetch.mock.calls;
    expect(loginRequest[0]).toMatch(/\/api\/auth\/login$/);
    expect(validation[0]).toMatch(/\/api\/auth\/me$/);
    expect(validation[1].headers.Authorization).toBe("Bearer server-token");
    expect(localStorage.getItem("pharmaSenseUsers")).toBe(legacyAccounts);
    expect(localStorage.getItem("pharmaSenseSession")).toBe(
      '{"fullName":"Legacy User"}',
    );
    expect(accessToken()).toBe("server-token");
  });

  it("clears rejected credentials and retains a token on DATA_LAYER_PENDING", async () => {
    setAccessToken("server-token");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          failure("DATA_LAYER_PENDING", "SQLite pending.", 501),
        )
        .mockResolvedValueOnce(failure("TOKEN_EXPIRED", "Log in again.", 401)),
    );
    await expect(currentUser()).rejects.toMatchObject({
      code: "DATA_LAYER_PENDING",
      status: 501,
    });
    expect(accessToken()).toBe("server-token");
    await expect(apiRequest("/medicines")).rejects.toMatchObject({
      code: "TOKEN_EXPIRED",
      status: 401,
    });
    expect(accessToken()).toBeNull();
  });

  it("exposes sign-in without links or forms for public registration", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter initialEntries={["/register"]}>
        <App />
      </MemoryRouter>,
    );
    expect(
      screen.queryByRole("link", { name: /register/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /create account/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Login to Dashboard" }));
    expect(
      screen.getByRole("button", { name: "Login to Dashboard" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /register/i }),
    ).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("resumes the same account's draft after a protected write expires", async () => {
    setAccessToken("old-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options) => {
        if (url.endsWith("/auth/me")) return success(user);
        if (url.endsWith("/auth/login"))
          return success({ accessToken: "new-token", user });
        if (url.endsWith("/suppliers") && options.method === "POST") {
          return failure("TOKEN_EXPIRED", "Log in again.", 401);
        }
        return success({ items: [], total: 0 });
      }),
    );
    render(
      <MemoryRouter initialEntries={["/suppliers"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Add Supplier" }),
    );
    const draftName = await screen.findByRole("textbox", {
      name: "Supplier name",
    });
    fireEvent.change(draftName, { target: { value: "Draft supplier" } });
    fireEvent.submit(draftName.closest("form"));
    const signIn = await screen.findByRole("button", {
      name: "Login to Dashboard",
    });
    expect(accessToken()).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "example-password" },
    });
    fireEvent.click(signIn);
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Supplier name" }),
      ).toHaveValue("Draft supplier"),
    );
    expect(accessToken()).toBe("new-token");
  });
});
