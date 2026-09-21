import { describe, expect, it } from "vitest";
import { login, session, users } from "../services/auth";
describe("authentication guard services", () => {
  it("seeds demo users and starts a local session after valid login", () => {
    expect(users().length).toBeGreaterThanOrEqual(3);
    expect(login("altaf@user.com", "123456").fullName).toBe("Altaf Khan");
    expect(session().email).toBe("altaf@user.com");
  });
});
