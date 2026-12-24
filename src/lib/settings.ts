import { DEFAULT_APP_SETTINGS, type AppSettingsMap } from "@/types/database";

export interface RawSettingRow {
  key: string;
  value: unknown;
}

export function parseAppSettings(rows: RawSettingRow[] | null | undefined): AppSettingsMap {
  const result: AppSettingsMap = { ...DEFAULT_APP_SETTINGS };
  if (!rows) return result;

  for (const row of rows) {
    switch (row.key) {
      case "active_stream_title":
        if (typeof row.value === "string") result.active_stream_title = row.value;
        break;
      case "active_topic":
        if (typeof row.value === "string") result.active_topic = row.value;
        break;
      case "sponsor_name":
        if (typeof row.value === "string") result.sponsor_name = row.value;
        break;
      case "sponsor_logo_url":
        if (typeof row.value === "string") result.sponsor_logo_url = row.value;
        break;
      case "linea_open":
        if (typeof row.value === "boolean") result.linea_open = row.value;
        break;
      case "obs_qr_active":
        if (typeof row.value === "boolean") result.obs_qr_active = row.value;
        break;
      case "obs_qr_path":
        if (row.value === "/" || row.value === "/linea" || row.value === "/1x1") {
          result.obs_qr_path = row.value;
        }
        break;
      case "obs_1x1_summary_active":
        if (typeof row.value === "boolean") result.obs_1x1_summary_active = row.value;
        break;
      default:
        break;
    }
  }
  return result;
}
