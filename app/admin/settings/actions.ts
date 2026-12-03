"use server";
import { saveSettingsGroup as _save } from "@/lib/settings/save";
import type { SaveSettingsGroupParams, SaveSettingsResult } from "@/types/setting";

export async function saveSettingsGroup(
  params: SaveSettingsGroupParams
): Promise<SaveSettingsResult> {
  return _save(params);
}
