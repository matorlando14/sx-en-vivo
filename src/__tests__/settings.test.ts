import { describe, expect, it } from "vitest";
import { parseAppSettings } from "@/lib/settings";
import { DEFAULT_APP_SETTINGS } from "@/types/database";

describe("parseAppSettings (incluye estado OBS QR)", () => {
  it("devuelve valores por defecto cuando no hay filas", () => {
    expect(parseAppSettings([])).toEqual(DEFAULT_APP_SETTINGS);
    expect(parseAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_APP_SETTINGS.obs_qr_active).toBe(false);
    expect(DEFAULT_APP_SETTINGS.obs_qr_path).toBe("/linea");
  });

  it("parsea correctamente obs_qr_active y obs_qr_path válidos", () => {
    const parsed = parseAppSettings([
      { key: "obs_qr_active", value: true },
      { key: "obs_qr_path", value: "/1x1" },
      { key: "sponsor_name", value: "Rasti" },
    ]);
    expect(parsed.obs_qr_active).toBe(true);
    expect(parsed.obs_qr_path).toBe("/1x1");
    expect(parsed.sponsor_name).toBe("Rasti");

    expect(parseAppSettings([{ key: "obs_qr_path", value: "/" }]).obs_qr_path).toBe("/");
  });

  it("ignora rutas inválidas o tipos incorrectos para OBS QR", () => {
    const parsed = parseAppSettings([
      { key: "obs_qr_active", value: "true" },
      { key: "obs_qr_path", value: "/admin" },
    ]);
    expect(parsed.obs_qr_active).toBe(false);
    expect(parsed.obs_qr_path).toBe("/linea");
  });
});
