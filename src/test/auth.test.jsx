import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { accessToken, apiRequest, setAccessToken } from "../services/api";
import { currentUser, login, logout } from "../services/auth";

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
  it("registers a new shop from sign-in and returns to sign-in after verification", async () => {
    localStorage.removeItem("pharmaSenseAccessToken");
    const fetch = vi.fn(async (url) => {
      if (url.endsWith("/auth/setup"))
        return success({ setupRequired: false, registrationAvailable: true });
      if (url.endsWith("/auth/register"))
        return success({ challengeId: "shop-request", resendAfter: 60 });
      return success({ registered: true });
    });
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole("link", { name: "Register a shop" }),
    );
    const details = {
      "Shop name": "Lake Pharmacy",
      "Your name": "Asha Patel",
      Email: "asha@example.test",
      Password: "fixture-password",
    };
    for (const [field, value] of Object.entries(details))
      fireEvent.change(screen.getByPlaceholderText(field, { exact: true }), {
        target: { value },
      });
    fireEvent.click(
      screen.getByRole("button", { name: "Send verification code" }),
    );
    fireEvent.change(await screen.findByLabelText("Verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Verify email and create shop" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Email", { exact: true })).toHaveValue(
      details.Email,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Your shop is ready.");
    const confirmation = fetch.mock.calls.find(([url]) =>
      url.endsWith("/auth/register/confirm"),
    );
    expect(JSON.parse(confirmation[1].body)).toEqual({
      challengeId: "shop-request",
      otp: "123456",
    });
  });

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

  it("retries server logout when delivery fails before clearing the browser token", async () => {
    setAccessToken("server-token");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce(
        failure("SESSION_REVOKED", "Please sign in.", 401),
      );
    vi.stubGlobal("fetch", fetch);

    await expect(logout()).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(accessToken()).toBe("server-token");
    await expect(logout()).resolves.toBeUndefined();
    expect(accessToken()).toBeNull();
    for (const [url, request] of fetch.mock.calls) {
      expect(url).toMatch(/\/api\/auth\/logout$/);
      expect(request.method).toBe("POST");
      expect(request.headers.Authorization).toBe("Bearer server-token");
    }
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

  it("exposes sign-in without links or forms for public registration after setup", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(success({ setupRequired: false }));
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
    expect(
      await screen.findByRole("button", { name: "Login to Dashboard" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /register/i }),
    ).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/auth\/setup$/);
  });

  it("prompts for an administrator at first launch and switches to sign-in after creation", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        success({
          setupRequired: true,
          setupAvailable: true,
          setupCodeRequired: true,
        }),
      )
      .mockResolvedValueOnce(
        failure("OTP_DELIVERY_FAILED", "Mail could not be sent.", 503),
      )
      .mockResolvedValueOnce(
        success({ challengeId: "example-challenge", resendAfter: 60 }),
      )
      .mockResolvedValueOnce(success(user));
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(
      (await screen.findAllByRole("link", { name: "Register" }))[0],
    );
    const submit = await screen.findByRole("button", {
      name: "Send verification code",
    });
    const password = "setup-only-password";
    const setupCode = "test-setup-code";
    const confirmation = screen.getByPlaceholderText("Confirm password", {
      exact: true,
    });
    fireEvent.change(
      screen.getByPlaceholderText("Full name", { exact: true }),
      {
        target: { value: user.fullName },
      },
    );
    fireEvent.change(screen.getByPlaceholderText("Email", { exact: true }), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByPlaceholderText("Password", { exact: true }), {
      target: { value: password },
    });
    fireEvent.change(confirmation, { target: { value: "wrong-password" } });
    fireEvent.change(screen.getByPlaceholderText("Setup code"), {
      target: { value: setupCode },
    });
    fireEvent.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The passwords do not match.",
    );
    expect(fetch).toHaveBeenCalledTimes(1);

    fireEvent.change(confirmation, { target: { value: password } });
    fireEvent.click(submit);
    expect(
      await screen.findByText(/Mail could not be sent/),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Verification code"),
    ).not.toBeInTheDocument();
    fireEvent.click(submit);
    fireEvent.change(await screen.findByLabelText("Verification code"), {
      target: { value: "012345" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Verify and create administrator" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Administrator account created.",
    );
    const [url, options] = fetch.mock.calls[1];
    expect(fetch.mock.calls[3][0]).toMatch(/\/api\/auth\/setup\/confirm$/);
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({
      challengeId: "example-challenge",
      otp: "012345",
      setupCode,
    });
    expect(url).toMatch(/\/api\/auth\/setup$/);
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      fullName: user.fullName,
      email: user.email,
      password,
      setupCode,
    });
  });

  it("toggles each recovery password independently and keeps the typed value", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(success({ setupRequired: false }))
      .mockResolvedValueOnce(success({ message: "Check your email." }));
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Forgot Password?" }),
    );
    const dialog = within(
      screen.getByRole("dialog", { name: "Password recovery" }),
    );
    fireEvent.change(dialog.getByLabelText("Email address"), {
      target: { value: user.email },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Send reset code" }));
    await dialog.findByText("Check your email.");
    await waitFor(() =>
      expect(dialog.getByLabelText("Reset code")).toHaveFocus(),
    );
    expect(dialog.getByRole("button", { name: /Resend in/ })).toBeDisabled();

    const password = await dialog.findByLabelText("New password", {
      exact: true,
    });
    const confirmation = dialog.getByLabelText("Confirm new password", {
      exact: true,
    });
    fireEvent.change(password, { target: { value: "new-password" } });
    fireEvent.change(confirmation, { target: { value: "new-password" } });
    expect(password).toHaveAttribute("type", "password");
    fireEvent.click(dialog.getByRole("button", { name: "Show new password" }));
    expect(password).toHaveAttribute("type", "text");
    expect(confirmation).toHaveAttribute("type", "password");
    fireEvent.click(
      dialog.getByRole("button", { name: "Show confirm new password" }),
    );
    expect(confirmation).toHaveAttribute("type", "text");
    fireEvent.click(dialog.getByRole("button", { name: "Hide new password" }));
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveValue("new-password");
    expect(confirmation).toHaveValue("new-password");
    expect(fetch).toHaveBeenCalledTimes(2);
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
