"use client";

import { useState } from "react";
import { t } from "@/messages/en";
import { saveSettingsGroup } from "@/app/admin/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { BusinessGroupValues } from "@/types/setting";

interface Props {
  values: BusinessGroupValues;
  updatedAt: string | null;
  lastChangedBy: string | null;
}

export function BusinessSettingsCard({ values, updatedAt, lastChangedBy }: Props) {
  const [fields, setFields] = useState({
    business_legal_name: values.business_legal_name ?? "",
    business_registration_no: values.business_registration_no ?? "",
    tax_registration_no: values.tax_registration_no ?? "",
    business_address: values.business_address ?? "",
    bank_account_details: values.bank_account_details ?? "",
    owner_alert_email: values.owner_alert_email ?? "",
    second_alert_email: values.second_alert_email ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field?: string; reason?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  async function handleSave() {
    setSaving(true);
    setError(null);
    setFieldError(null);

    const result = await saveSettingsGroup({
      group: "business",
      values: {
        business_legal_name: fields.business_legal_name || null,
        business_registration_no: fields.business_registration_no || null,
        tax_registration_no: fields.tax_registration_no || null,
        business_address: fields.business_address || null,
        bank_account_details: fields.bank_account_details || null,
        owner_alert_email: fields.owner_alert_email || null,
        second_alert_email: fields.second_alert_email || null,
      },
      updatedAt,
      ...(showTotp && totpCode ? { code: totpCode } : {}),
    });

    setSaving(false);

    if (result.ok) return;

    if (result.code === "mfa_required") {
      setShowTotp(true);
      setError(t("admin.settings.error.mfa_required"));
    } else if (result.code === "version_conflict") {
      setError(t("admin.settings.error.version_conflict"));
    } else if (result.code === "not_allowed") {
      setError(t("admin.settings.error.not_allowed"));
    } else if (result.code === "validation_failed") {
      if (result.field === "bank_account_details" && result.reason === "bank_order_pending") {
        setFieldError({ field: result.field, reason: t("admin.settings.error.bank_order_pending") });
        setError(t("admin.settings.error.bank_order_pending"));
      } else {
        setFieldError({ field: result.field, reason: result.reason });
        setError(result.reason ?? t("admin.settings.error.unknown"));
      }
    } else {
      setError(t("admin.settings.error.unknown"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("admin.settings.business.heading")}</CardTitle>
        {lastChangedBy && updatedAt && (
          <p className="text-sm text-muted-foreground">
            {t("admin.settings.last_changed_by")} {lastChangedBy} on {new Date(updatedAt).toLocaleDateString()}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {(["business_legal_name", "business_registration_no", "tax_registration_no", "business_address", "owner_alert_email", "second_alert_email"] as const).map((key) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={key}>{t(`admin.settings.field.${key}` as never)}</Label>
            <Input
              id={key}
              value={fields[key]}
              onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
            />
          </div>
        ))}

        <div className="space-y-1">
          <Label htmlFor="bank_account_details">{t("admin.settings.field.bank_account_details")}</Label>
          <textarea
            id="bank_account_details"
            value={fields.bank_account_details}
            onChange={(e) => setFields((f) => ({ ...f, bank_account_details: e.target.value }))}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            rows={3}
          />
          {fieldError?.field === "bank_account_details" && (
            <span className="text-sm text-destructive" role="alert">{fieldError.reason}</span>
          )}
        </div>

        {showTotp && (
          <div className="space-y-1">
            <Label htmlFor="totp_code">{t("admin.settings.totp_label")}</Label>
            <Input
              id="totp_code"
              type="text"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder={t("admin.settings.totp_placeholder")}
            />
          </div>
        )}

        {error && !fieldError && (
          <p className="text-sm text-destructive" role="alert">{error}</p>
        )}

        <Button type="button" onClick={handleSave} disabled={saving}>
          {t("admin.settings.save")}
        </Button>
      </CardContent>
    </Card>
  );
}
