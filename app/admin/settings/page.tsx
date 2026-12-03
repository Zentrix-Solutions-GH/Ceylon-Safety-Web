import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadSettingsGroups } from "@/lib/admin/actions/settings";
import { t } from "@/messages/en";
import { SiteSettingsCard } from "@/components/admin/settings/SiteSettingsCard";
import { ContactSettingsCard } from "@/components/admin/settings/ContactSettingsCard";
import { BusinessSettingsCard } from "@/components/admin/settings/BusinessSettingsCard";
import { AnalyticsSettingsCard } from "@/components/admin/settings/AnalyticsSettingsCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminSettingsPage() {
  const result = await loadSettingsGroups();

  if (!result.ok) {
    if (result.code === "not_allowed") notFound();
    // Any other failure (a transient DB error, or a rate limit collapsed into
    // "unknown") — show a friendly message instead of crashing into the error
    // boundary page.
    return (
      <div>
        <h1>Settings</h1>
        <p role="alert">{t("admin.settings.error.unknown")}</p>
      </div>
    );
  }

  const { groups } = result;

  return (
    <div>
      <h1>Settings</h1>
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
      <p>{t("admin.settings.shop_rules")}</p>
      <p>{t("admin.settings.account_rules")}</p>
    </div>
  );
}
