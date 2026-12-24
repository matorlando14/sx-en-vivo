import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAdminSessionToken,
  isAdminPinConfigured,
  verifyAdminPin,
  verifyAdminSessionToken,
} from "@/lib/auth";

describe("auth (PIN + cookies HMAC)", () => {
  const originalPin = process.env.ADMIN_PIN;
  const originalSecret = process.env.ADMIN_SESSION_SECRET;

  beforeEach(() => {
    process.env.ADMIN_PIN = "1905";
    process.env.ADMIN_SESSION_SECRET = "test-secret-key-32-chars-minimum-ok";
  });

  afterEach(() => {
    process.env.ADMIN_PIN = originalPin;
    process.env.ADMIN_SESSION_SECRET = originalSecret;
    vi.restoreAllMocks();
  });

  it("valida configuración y verificación segura del PIN", () => {
    expect(isAdminPinConfigured()).toBe(true);
    expect(verifyAdminPin("1905")).toBe(true);
    expect(verifyAdminPin(" 1905 ")).toBe(true);
    expect(verifyAdminPin("1906")).toBe(false);
    expect(verifyAdminPin("")).toBe(false);

    delete process.env.ADMIN_PIN;
    expect(isAdminPinConfigured()).toBe(false);
    expect(verifyAdminPin("1905")).toBe(false);
  });

  it("firma y verifica tokens HMAC válidos", () => {
    const token = createAdminSessionToken();
    expect(token.split(".")).toHaveLength(3);
    expect(verifyAdminSessionToken(token)).toBe(true);
  });

  it("rechaza tokens adulterados, malformados o faltantes", () => {
    expect(verifyAdminSessionToken(undefined)).toBe(false);
    expect(verifyAdminSessionToken("")).toBe(false);
    expect(verifyAdminSessionToken("a.b")).toBe(false);

    const token = createAdminSessionToken();
    const [exp, nonce, sig] = token.split(".");
    const tamperedSig = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
    expect(verifyAdminSessionToken(`${exp}.${nonce}.${tamperedSig}`)).toBe(false);
    expect(verifyAdminSessionToken(`${Number(exp) + 100}.${nonce}.${sig}`)).toBe(false);
  });

  it("rechaza tokens expirados", () => {
    const baseMs = 1_760_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(baseMs);
    const token = createAdminSessionToken();
    expect(verifyAdminSessionToken(token)).toBe(true);

    // Avanzar más de 24 horas
    nowSpy.mockReturnValue(baseMs + 25 * 60 * 60 * 1000);
    expect(verifyAdminSessionToken(token)).toBe(false);
  });
});
