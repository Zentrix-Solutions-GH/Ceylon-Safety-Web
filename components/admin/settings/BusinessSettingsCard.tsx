"use client";

import { useState } from "react";
import { t } from "@/messages/en";
import { saveSettingsGroup } from "@/app/admin/settings/actions";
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
    <section>
      <h2>{t("admin.settings.business.heading")}</h2>

      {lastChangedBy && updatedAt && (
        <p>{t("admin.settings.last_changed_by")} {lastChangedBy} on {new Date(updatedAt).toLocaleDateString()}</p>
      )}

      {(["business_legal_name", "business_registration_no", "tax_registration_no", "business_address", "owner_alert_email", "second_alert_email"] as const).map((key) => (
        <div key={key}>
          <label htmlFor={key}>{t(`admin.settings.field.${key}` as never)}</label>
          <input
            id={key}
            value={fields[key]}
            onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
          />
        </div>
      ))}

      <div>
        <label htmlFor="bank_account_details">{t("admin.settings.field.bank_account_details")}</label>
        <textarea
          id="bank_account_details"
          value={fields.bank_account_details}
          onChange={(e) => setFields((f) => ({ ...f, bank_account_details: e.target.value }))}
        />
        {fieldError?.field === "bank_account_details" && (
          <span role="alert">{fieldError.reason}</span>
        )}
      </div>

      {showTotp && (
        <div>
          <label htmlFor="totp_code">{t("admin.settings.totp_label")}</label>
          <input
            id="totp_code"
            type="text"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            placeholder={t("admin.settings.totp_placeholder")}
          />
        </div>
      )}

      {error && !fieldError && (
        <p role="alert">{error}</p>
      )}

      <button type="button" onClick={handleSave} disabled={saving}>
        {t("admin.settings.save")}
      </button>
    </section>
  );
}
