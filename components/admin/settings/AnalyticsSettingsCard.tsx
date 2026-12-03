"use client";

import { useState } from "react";
import { t } from "@/messages/en";
import { saveSettingsGroup } from "@/app/admin/settings/actions";
import type { AnalyticsGroupValues } from "@/types/setting";

interface Props {
  values: AnalyticsGroupValues;
  updatedAt: string | null;
  lastChangedBy: string | null;
}

export function AnalyticsSettingsCard({ values, updatedAt, lastChangedBy }: Props) {
  const [analyticsId, setAnalyticsId] = useState(values.analytics_measurement_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    setError(null);

    const result = await saveSettingsGroup({
      group: "analytics",
      values: { analytics_measurement_id: analyticsId || null },
      updatedAt,
    });

    setSaving(false);

    if (result.ok) return;

    if (result.code === "version_conflict") {
      setError(t("admin.settings.error.version_conflict"));
    } else if (result.code === "not_allowed") {
      setError(t("admin.settings.error.not_allowed"));
    } else {
      setError(t("admin.settings.error.unknown"));
    }
  }

  return (
    <section>
      <h2>{t("admin.settings.analytics.heading")}</h2>

      {lastChangedBy && updatedAt && (
        <p>{t("admin.settings.last_changed_by")} {lastChangedBy} on {new Date(updatedAt).toLocaleDateString()}</p>
      )}

      <div>
        <label htmlFor="analytics_measurement_id">{t("admin.settings.field.analytics_measurement_id")}</label>
        <input
          id="analytics_measurement_id"
          value={analyticsId}
          onChange={(e) => setAnalyticsId(e.target.value)}
        />
      </div>

      {error && <p role="alert">{error}</p>}

      <button type="button" onClick={handleSave} disabled={saving}>
        {t("admin.settings.save")}
      </button>
    </section>
  );
}
