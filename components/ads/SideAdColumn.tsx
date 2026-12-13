import { cookies } from "next/headers";
import { getAdsSettings } from "@/lib/settings/ads";
import { AdUnit } from "@/components/ads/AdUnit";

interface SideAdColumnProps {
  side: "left" | "right";
}

const isDev = process.env.NODE_ENV === "development";

export async function SideAdColumn({ side }: SideAdColumnProps) {
  let ads;
  try {
    ads = await getAdsSettings();
  } catch {
    return null;
  }
  const slot = side === "left" ? ads.slotLeft : ads.slotRight;

  if (isDev) {
    return (
      <div className="flex h-[600px] w-[160px] flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">
          Ad space
        </p>
        <p className="mt-1 text-[9px] text-gray-300">{side} column</p>
      </div>
    );
  }

  if (!ads.adsEnabled || !ads.clientId || !slot) {
    return null;
  }

  // Server-side consent check: only reserve layout space when visitor has accepted
  const cookieStore = await cookies();
  if (cookieStore.get("hs_consent")?.value !== "accepted") {
    return null;
  }

  return (
    <div style={{ width: "160px" }} className="sticky top-20">
      <AdUnit clientId={ads.clientId} slot={slot} />
    </div>
  );
}
