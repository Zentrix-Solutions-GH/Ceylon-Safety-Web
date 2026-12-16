"use server";
import "server-only";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { writeAuditRow } from "@/lib/audit";
import { revalidateTag } from "next/cache";
import { ADS_SETTINGS_TAG } from "@/lib/cache/tags";
import type { SaveAdSettingsInput, SaveSettingsResult } from "@/types/setting";
import { AD_CLIENT_RE } from "@/lib/settings/ads";
const SLOT_RE = /^\d+$/;

const schema = z.object({
  adsEnabled: z.boolean().optional(),
  clientId: z
    .string()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || AD_CLIENT_RE.test(v), {
      message: "clientId must be ca-pub-DIGITS or null",
      path: ["clientId"],
    }),
  slotLeft: z
    .string()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || SLOT_RE.test(v), {
      message: "slotLeft must be digits or null",
      path: ["slotLeft"],
    }),
  slotRight: z
    .string()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || SLOT_RE.test(v), {
      message: "slotRight must be digits or null",
      path: ["slotRight"],
    }),
  slotInArticle: z
    .string()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || SLOT_RE.test(v), {
      message: "slotInArticle must be digits or null",
      path: ["slotInArticle"],
    }),
});

export async function saveAdSettings(
  input: SaveAdSettingsInput
): Promise<SaveSettingsResult> {
  // 1. Auth — Super Admin only (ads.settings permission; super_admin passes automatically)
  const authResult = await requireStaff("ads.settings");
  if (!authResult.ok) return { ok: false, code: "not_allowed" };
  const actorId = authResult.user.id;

  // 2. Validate — reject invalid formats before any DB call
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error?.issues?.[0]?.path?.[0] as string | undefined;
    return { ok: false, code: "validation_failed", field };
  }
  const data = parsed.data;

  const supabase = createSupabaseServiceRoleClient();

  // 3. Read current state for cross-field check and audit
  const { data: currentRows, error: fetchError } = await supabase
    .from("site_settings")
    .select("key, value")
    .eq("setting_group", "ads");

  if (fetchError) throw new Error(`ads settings fetch failed: ${fetchError.message}`);

  function currentVal(key: string): unknown {
    return currentRows?.find((r) => r.key === key)?.value ?? null;
  }

  const currentAdsEnabled =
    currentVal("ads_enabled") === true || currentVal("ads_enabled") === "true";
  const currentClientId =
    typeof currentVal("adsense_client_id") === "string"
      ? (currentVal("adsense_client_id") as string)
      : null;

  // EC4: resolve what will be the effective state after save
  const effectiveClientId =
    data.clientId !== undefined ? (data.clientId ?? null) : currentClientId;
  const effectiveAdsEnabled =
    data.adsEnabled !== undefined ? data.adsEnabled : currentAdsEnabled;

  if (
    effectiveAdsEnabled &&
    (!effectiveClientId || !AD_CLIENT_RE.test(effectiveClientId))
  ) {
    return { ok: false, code: "validation_failed", field: "clientId" };
  }

  // 4. Build rows to upsert (only keys present in input)
  const keyMap: Record<string, unknown> = {};
  if (data.adsEnabled !== undefined) keyMap["ads_enabled"] = data.adsEnabled;
  if (data.clientId !== undefined)
    keyMap["adsense_client_id"] = data.clientId ?? null;
  if (data.slotLeft !== undefined)
    keyMap["adsense_slot_sidebar_left"] = data.slotLeft ?? null;
  if (data.slotRight !== undefined)
    keyMap["adsense_slot_sidebar_right"] = data.slotRight ?? null;
  if (data.slotInArticle !== undefined)
    keyMap["adsense_slot_in_article"] = data.slotInArticle ?? null;

  if (Object.keys(keyMap).length === 0) return { ok: true };

  const oldValues: Record<string, unknown> = {};
  for (const key of Object.keys(keyMap)) {
    oldValues[key] = currentVal(key);
  }

  // 5. Upsert
  const upsertRows = Object.entries(keyMap).map(([key, value]) => ({
    key,
    value: value as string | boolean | null,
    setting_group: "ads",
  }));

  const { error: upsertError } = await supabase
    .from("site_settings")
    .upsert(upsertRows, { onConflict: "key" });

  if (upsertError) throw new Error(`ads settings upsert failed: ${upsertError.message}`);

  // 6. Audit row (AC3)
  // Calls writeAuditRow directly (not writeSettingsAuditRow) because 'ads' is intentionally
  // absent from the SettingGroup union to avoid breaking the exhaustiveness check in
  // lib/settings/save.ts. Slot IDs are public strings embedded in page HTML, so the
  // masking applied by writeSettingsAuditRow is not needed here.
  await writeAuditRow({
    action: "ads.settings_change",
    actorId,
    entityType: "site_settings",
    entityId: "ads",
    before: oldValues,
    after: keyMap,
  });

  // 7. Invalidate cache
  revalidateTag(ADS_SETTINGS_TAG);

  return { ok: true };
}
