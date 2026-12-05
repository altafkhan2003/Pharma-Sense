import { ApiError, accessToken, apiRequest, setAccessToken } from "./api";
import { discardSaleDraftsOnLogout } from "./saleDraft";

export function setupStatus(signal) {
  return apiRequest("/auth/setup", { signal, protectedRequest: false });
}

export function requestAdministratorCode(details) {
  return apiRequest("/auth/setup", {
    method: "POST",
    body: details,
    protectedRequest: false,
  });
}

export function confirmAdministrator(challengeId, otp, setupCode) {
  return apiRequest("/auth/setup/confirm", {
    method: "POST",
    body: { challengeId, otp, setupCode },
    protectedRequest: false,
  });
}

export function requestShopCode(details) {
  return apiRequest("/auth/register", {
    method: "POST",
    body: details,
    protectedRequest: false,
  });
}

export function confirmShop(challengeId, otp) {
  return apiRequest("/auth/register/confirm", {
    method: "POST",
    body: { challengeId, otp },
    protectedRequest: false,
  });
}
export async function login(email, password) {
  const result = await apiRequest("/auth/login", {
    method: "POST",
    body: { email: email.trim().toLowerCase(), password },
    protectedRequest: false,
  });
  if (typeof result?.accessToken !== "string" || !result.accessToken) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "PharmaSense did not return an access token.",
    );
  }
  setAccessToken(result.accessToken);
  return result.user;
}

export function requestPasswordResetOTP(email) {
  return apiRequest("/auth/password-reset/request", {
    method: "POST",
    body: { email: email.trim().toLowerCase() },
    protectedRequest: false,
  });
}

export function confirmPasswordResetOTP(email, otp, newPassword) {
  return apiRequest("/auth/password-reset/confirm", {
    method: "POST",
    body: { email: email.trim().toLowerCase(), otp: otp.trim(), newPassword },
    protectedRequest: false,
  });
}

export function currentUser(signal) {
  return apiRequest("/auth/me", { signal });
}

export async function logout() {
  const token = accessToken();
  if (!token) return;
  try {
    await apiRequest("/auth/logout", { method: "POST" });
  } catch (error) {
    if (error.status !== 401) throw error;
  }
  if (accessToken() === token || !accessToken()) {
    discardSaleDraftsOnLogout();
    setAccessToken(null);
  }
}

export function identity(user) {
  const fullName = user?.fullName || "User";
  return {
    fullName,
    firstName: fullName.split(" ")[0],
    initials: fullName
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join(""),
  };
}
