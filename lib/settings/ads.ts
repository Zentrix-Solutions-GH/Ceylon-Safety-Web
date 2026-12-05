import "server-only";
import { unstable_cache } from "next/cache";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import { ADS_SETTINGS_TAG } from "@/lib/cache/tags";
import type { AdSettings } from "@/types/setting";

export const AD_CLIENT_RE = /^ca-pub-\d+$/;

const FALLBACK: AdSettings = {
  adsEnabled: false,
  clientId: null,
  slotLeft: null,
  slotRight: null,
  slotInArticle: null,
};

const KEYS = [
  "ads_enabled",
  "adsense_client_id",
  "adsense_slot_sidebar_left",
  "adsense_slot_sidebar_right",
  "adsense_slot_in_article",
] as const;

const fetchAdSettings = unstable_cache(
  async (): Promise<AdSettings> => {
    try {
      const supabase = createSupabaseAnonClient();
      const { data, error } = await supabase
        .from("site_settings")
        .select("key, value")
        .in("key", [...KEYS]);

      if (error || !data || data.length === 0) return FALLBACK;

      function str(key: string): string | null {
        const row = data!.find((r) => r.key === key);
        if (!row || row.value === null || row.value === undefined) return null;
        const v = typeof row.value === "string" ? row.value : String(row.value);
        return v === "" ? null : v;
      }

      function bool(key: string): boolean {
        const row = data!.find((r) => r.key === key);
        if (!row || row.value === null) return false;
        return row.value === true || row.value === "true";
      }

      const rawAdsEnabled = bool("ads_enabled");
      const clientId = str("adsense_client_id");

      // adsEnabled only true when flag is set AND clientId matches ca-pub-\d+
      const adsEnabled =
        rawAdsEnabled && clientId !== null && AD_CLIENT_RE.test(clientId);

      return {
        adsEnabled,
        clientId,
        slotLeft: str("adsense_slot_sidebar_left"),
        slotRight: str("adsense_slot_sidebar_right"),
        slotInArticle: str("adsense_slot_in_article"),
      };
    } catch {
      return FALLBACK;
    }
  },
  [ADS_SETTINGS_TAG],
  { revalidate: 300, tags: [ADS_SETTINGS_TAG] }
);

export async function getAdSettings(): Promise<AdSettings> {
  return fetchAdSettings();
}

// Backward-compat alias for existing callers (SideAdColumn.tsx etc.)
export { getAdSettings as getAdsSettings };

// Legacy interface alias — consumers that imported AdsSettings from this file
// should migrate to AdSettings from @/types/setting.
export type { AdSettings as AdsSettings };
