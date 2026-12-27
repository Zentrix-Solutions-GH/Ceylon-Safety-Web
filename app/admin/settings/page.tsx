import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadSettingsGroups } from "@/lib/admin/actions/settings";
import { t } from "@/messages/en";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { SiteSettingsCard } from "@/components/admin/settings/SiteSettingsCard";
import { ContactSettingsCard } from "@/components/admin/settings/ContactSettingsCard";
import { BusinessSettingsCard } from "@/components/admin/settings/BusinessSettingsCard";
import { AnalyticsSettingsCard } from "@/components/admin/settings/AnalyticsSettingsCard";
import { AdsSettingsCard } from "@/components/admin/settings/AdsSettingsCard";
import { requireStaff } from "@/lib/auth/server";
import { getAdSettings } from "@/lib/settings/ads";
import { adsTxtMatchesClientId } from "@/lib/settings/ads-txt";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminSettingsPage() {
  const [result, adsPermResult] = await Promise.all([
    loadSettingsGroups(),
    requireStaff("ads.settings"),
  ]);

  if (!result.ok) {
    if (result.code === "not_allowed") notFound();
    // Any other failure (a transient DB error, or a rate limit collapsed into
    // "unknown") — show a friendly message instead of crashing into the error
    // boundary page.
    return (
      <AdminLoadError
        heading={t("admin.nav.settings")}
        code={result.code}
        genericMessage={t("admin.settings.error.unknown")}
        retryHref="/admin/settings"
      />
    );
  }

  const { groups } = result;

  let adsSection = null;
  if (adsPermResult.ok) {
    const adSettings = await getAdSettings();
    const adsTxtStatus = adSettings.clientId !== null
      ? adsTxtMatchesClientId(adSettings.clientId)
      : ("match" as const);
    adsSection = <AdsSettingsCard settings={adSettings} adsTxtStatus={adsTxtStatus} />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("admin.nav.settings")}</h1>
      {groups.map((g) => {
        if (g.group === "site") {
          return (
            <SiteSettingsCard
              key="site"
              values={g.values}
              updatedAt={g.updatedAt}
              lastChangedBy={g.lastChangedBy}
            />
          );
        }
        if (g.group === "contact") {
          return (
            <ContactSettingsCard
              key="contact"
              values={g.values}
              updatedAt={g.updatedAt}
              lastChangedBy={g.lastChangedBy}
            />
          );
        }
        if (g.group === "business") {
          return (
            <BusinessSettingsCard
              key="business"
              values={g.values}
              updatedAt={g.updatedAt}
              lastChangedBy={g.lastChangedBy}
            />
          );
        }
        if (g.group === "analytics") {
          return (
            <AnalyticsSettingsCard
              key="analytics"
              values={g.values}
              updatedAt={g.updatedAt}
              lastChangedBy={g.lastChangedBy}
            />
          );
        }
        return null;
      })}
      {adsSection}
      <p>{t("admin.settings.shop_rules")}</p>
      <p>{t("admin.settings.account_rules")}</p>
    </div>
  );
}
