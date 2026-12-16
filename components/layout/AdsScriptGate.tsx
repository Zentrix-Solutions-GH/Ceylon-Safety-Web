// Server component — reads ads settings and passes clientId to ScriptGate.
// Fail-closed: returns null if settings read fails (EC5).
import { getAdsSettings } from "@/lib/settings/ads";
import { ScriptGate } from "@/components/layout/ScriptGate";

export async function AdsScriptGate() {
  try {
    const ads = await getAdsSettings();
    return <ScriptGate clientId={ads.clientId} />;
  } catch {
    return null;
  }
}
