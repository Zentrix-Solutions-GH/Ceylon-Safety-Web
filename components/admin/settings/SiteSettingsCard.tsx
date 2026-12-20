"use client";

import { useState } from "react";
import { t } from "@/messages/en";
import { saveSettingsGroup } from "@/app/admin/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SiteGroupValues } from "@/types/setting";

interface Props {
  values: SiteGroupValues;
  updatedAt: string | null;
  lastChangedBy: string | null;
}

export function SiteSettingsCard({ values, updatedAt, lastChangedBy }: Props) {
  const [fields, setFields] = useState({
    footer_business_name: values.footer_business_name ?? "",
    footer_registration_no: values.footer_registration_no ?? "",
    counters_min_visible: values.counters_min_visible ?? "",
    counters_rounding: values.counters_rounding ?? "",
    bulk_contact_note: values.bulk_contact_note ?? "",
    bulk_contact_phone: values.bulk_contact_phone ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field?: string; reason?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const updatedAtStr = updatedAt ?? null;

  async function handleSave() {
    setSaving(true);
    setError(null);
    setFieldError(null);

    const result = await saveSettingsGroup({
      group: "site",
      values: {
        footer_business_name: fields.footer_business_name || null,
        footer_registration_no: fields.footer_registration_no || null,
        counters_min_visible: fields.counters_min_visible !== "" ? Number(fields.counters_min_visible) : null,
        counters_rounding: fields.counters_rounding !== "" ? Number(fields.counters_rounding) : null,
        bulk_contact_note: fields.bulk_contact_note || null,
        bulk_contact_phone: fields.bulk_contact_phone || null,
      },
      updatedAt: updatedAtStr,
    });

    setSaving(false);

    if (result.ok) return;

    if (result.code === "version_conflict") {
      setError(t("admin.settings.error.version_conflict"));
    } else if (result.code === "not_allowed") {
      setError(t("admin.settings.error.not_allowed"));
    } else if (result.code === "validation_failed") {
      setFieldError({ field: result.field, reason: result.reason });
      setError(result.reason ?? t("admin.settings.error.unknown"));
    } else {
      setError(t("admin.settings.error.unknown"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("admin.settings.site.heading")}</CardTitle>
        {lastChangedBy && (
          <p className="text-sm text-muted-foreground">
            {t("admin.settings.last_changed_by")} {lastChangedBy}
            {updatedAt && <span> on {new Date(updatedAt).toLocaleDateString()}</span>}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="footer_business_name">{t("admin.settings.field.footer_business_name")}</Label>
          <Input
            id="footer_business_name"
            value={fields.footer_business_name}
            onChange={(e) => setFields((f) => ({ ...f, footer_business_name: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="footer_registration_no">{t("admin.settings.field.footer_registration_no")}</Label>
          <Input
            id="footer_registration_no"
            value={fields.footer_registration_no}
            onChange={(e) => setFields((f) => ({ ...f, footer_registration_no: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="counters_min_visible">{t("admin.settings.field.counters_min_visible")}</Label>
          <Input
            id="counters_min_visible"
            type="number"
            value={fields.counters_min_visible}
            onChange={(e) => setFields((f) => ({ ...f, counters_min_visible: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="counters_rounding">{t("admin.settings.field.counters_rounding")}</Label>
          <Input
            id="counters_rounding"
            type="number"
            value={fields.counters_rounding}
            onChange={(e) => setFields((f) => ({ ...f, counters_rounding: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="bulk_contact_note">{t("admin.settings.field.bulk_contact_note")}</Label>
          <textarea
            id="bulk_contact_note"
            value={fields.bulk_contact_note}
            onChange={(e) => setFields((f) => ({ ...f, bulk_contact_note: e.target.value }))}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            rows={3}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="bulk_contact_phone">{t("admin.settings.field.bulk_contact_phone")}</Label>
          <Input
            id="bulk_contact_phone"
            value={fields.bulk_contact_phone}
            onChange={(e) => setFields((f) => ({ ...f, bulk_contact_phone: e.target.value }))}
            aria-describedby={fieldError?.field === "bulk_contact_phone" ? "bulk_contact_phone_error" : undefined}
          />
          {fieldError?.field === "bulk_contact_phone" && (
            <span id="bulk_contact_phone_error" className="text-sm text-destructive" role="alert">{fieldError.reason}</span>
          )}
        </div>

        <p className="text-sm text-muted-foreground">{t("admin.settings.shop_rules")}</p>

        {error && fieldError?.field !== "bulk_contact_phone" && (
          <p className="text-sm text-destructive" role="alert">{error}</p>
        )}

        <Button type="button" onClick={handleSave} disabled={saving}>
          {t("admin.settings.save")}
        </Button>
      </CardContent>
    </Card>
  );
}
