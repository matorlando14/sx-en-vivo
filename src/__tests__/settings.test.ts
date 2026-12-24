import { describe, expect, it } from "vitest";
import { parseAppSettings } from "@/lib/settings";
import { DEFAULT_APP_SETTINGS } from "@/types/database";

describe("parseAppSettings (incluye estado OBS QR y Resumen 1×1)", () => {
  it("devuelve valores por defecto cuando no hay filas", () => {
    expect(parseAppSettings([])).toEqual(DEFAULT_APP_SETTINGS);
    expect(parseAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_APP_SETTINGS.obs_qr_active).toBe(false);
    expect(DEFAULT_APP_SETTINGS.obs_qr_path).toBe("/linea");
    expect(DEFAULT_APP_SETTINGS.obs_1x1_summary_active).toBe(false);
  });

  it("parsea correctamente obs_qr_active, obs_qr_path y obs_1x1_summary_active válidos", () => {
    const parsed = parseAppSettings([
      { key: "obs_qr_active", value: true },
      { key: "obs_qr_path", value: "/1x1" },
      { key: "obs_1x1_summary_active", value: true },
      { key: "sponsor_name", value: "Rasti" },
    ]);
    expect(parsed.obs_qr_active).toBe(true);
    expect(parsed.obs_qr_path).toBe("/1x1");
    expect(parsed.obs_1x1_summary_active).toBe(true);
    expect(parsed.sponsor_name).toBe("Rasti");

    expect(parseAppSettings([{ key: "obs_qr_path", value: "/" }]).obs_qr_path).toBe("/");
  });

  it("ignora rutas inválidas o tipos incorrectos para OBS QR y Resumen 1×1", () => {
    const parsed = parseAppSettings([
      { key: "obs_qr_active", value: "true" },
      { key: "obs_qr_path", value: "/admin" },
      { key: "obs_1x1_summary_active", value: "yes" },
    ]);
    expect(parsed.obs_qr_active).toBe(false);
    expect(parsed.obs_qr_path).toBe("/linea");
    expect(parsed.obs_1x1_summary_active).toBe(false);
  });
});
