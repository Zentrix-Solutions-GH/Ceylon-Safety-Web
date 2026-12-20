"use client";

import { useState } from "react";
import { t } from "@/messages/en";
import { saveSettingsGroup } from "@/app/admin/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ContactGroupValues } from "@/types/setting";

interface Props {
  values: ContactGroupValues;
  updatedAt: string | null;
  lastChangedBy: string | null;
}

export function ContactSettingsCard({ values, updatedAt, lastChangedBy }: Props) {
  const [fields, setFields] = useState({
    contact_email: values.contact_email ?? "",
    contact_phone: values.contact_phone ?? "",
    whatsapp_number: values.whatsapp_number ?? "",
    footer_address: values.footer_address ?? "",
    social_facebook: values.social_facebook ?? "",
    social_instagram: values.social_instagram ?? "",
    social_linkedin: values.social_linkedin ?? "",
    social_youtube: values.social_youtube ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    setError(null);

    const result = await saveSettingsGroup({
      group: "contact",
      values: {
        contact_email: fields.contact_email || null,
        contact_phone: fields.contact_phone || null,
        whatsapp_number: fields.whatsapp_number || null,
        footer_address: fields.footer_address || null,
        social_facebook: fields.social_facebook || null,
        social_instagram: fields.social_instagram || null,
        social_linkedin: fields.social_linkedin || null,
        social_youtube: fields.social_youtube || null,
      },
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
    <Card>
      <CardHeader>
        <CardTitle>{t("admin.settings.contact.heading")}</CardTitle>
        {lastChangedBy && updatedAt && (
          <p className="text-sm text-muted-foreground">
            {t("admin.settings.last_changed_by")} {lastChangedBy} on {new Date(updatedAt).toLocaleDateString()}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {(["contact_email", "contact_phone", "whatsapp_number", "footer_address", "social_facebook", "social_instagram", "social_linkedin", "social_youtube"] as const).map((key) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={key}>{t(`admin.settings.field.${key}` as never)}</Label>
            <Input
              id={key}
              value={fields[key]}
              onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
            />
          </div>
        ))}

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <Button type="button" onClick={handleSave} disabled={saving}>
          {t("admin.settings.save")}
        </Button>
      </CardContent>
    </Card>
  );
}
