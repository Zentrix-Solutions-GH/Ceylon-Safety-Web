"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/messages/en";
import { saveAdSettings } from "@/lib/settings/ads-save";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import type { AdSettings } from "@/types/setting";

// Keep in sync with AD_CLIENT_RE in lib/settings/ads.ts (can't import due to "server-only").
const AD_CLIENT_RE = /^ca-pub-\d+$/;

interface Props {
  settings: AdSettings;
  adsTxtStatus: "match" | "mismatch" | "file-empty";
}

export function AdsSettingsCard({ settings, adsTxtStatus }: Props) {
  const router = useRouter();
  const [fields, setFields] = useState({
    adsEnabled: settings.adsEnabled,
    clientId: settings.clientId ?? "",
    slotLeft: settings.slotLeft ?? "",
    slotRight: settings.slotRight ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const clientIdValue = fields.clientId.trim();
  const clientIdMissing = fields.adsEnabled && !clientIdValue;
  const clientIdMalformed = clientIdValue !== "" && !AD_CLIENT_RE.test(clientIdValue);

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const result = await saveAdSettings({
        adsEnabled: fields.adsEnabled,
        clientId: fields.clientId || null,
        slotLeft: fields.slotLeft || null,
        slotRight: fields.slotRight || null,
      });

      if (result.ok) {
        router.refresh();
      } else if (result.code === "validation_failed") {
        if (result.field === "clientId") {
          setFields((f) => ({ ...f, adsEnabled: false }));
        }
        setError(result.reason ?? t("admin.settings.error.unknown"));
      // Defensive: saveAdSettings maps all auth failures to "not_allowed" in v1.
      // This branch fires if M8 (4-hour session window, auth design pending) ships
      // and returns "reauth_required" directly.
      } else if ((result.code as string) === "reauth_required") {
        setError(t("admin.ads.error.reauth_required"));
      } else if (result.code === "not_allowed") {
        setError(t("admin.settings.error.not_allowed"));
      } else {
        setError(t("admin.settings.error.unknown"));
      }
    } catch {
      setError(t("admin.ads.error.network"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("admin.ads.heading")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("admin.ads.description")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="ads_client_id">{t("admin.ads.field.client_id")}</Label>
          <Input
            id="ads_client_id"
            value={fields.clientId}
            placeholder={t("admin.ads.field.client_id.placeholder")}
            onChange={(e) => setFields((f) => ({ ...f, clientId: e.target.value }))}
            aria-describedby="ads_client_id_help"
          />
          <span id="ads_client_id_help" className="text-xs text-muted-foreground">{t("admin.ads.field.client_id.help")}</span>
        </div>

        {clientIdMissing && (
          <p className="text-sm text-amber-600" role="status">{t("admin.ads.warning.client_id_missing")}</p>
        )}
        {clientIdMalformed && (
          <p className="text-sm text-amber-600" role="status">{t("admin.ads.warning.client_id_format")}</p>
        )}

        <div className="space-y-1">
          <Label htmlFor="ads_slot_left">{t("admin.ads.field.slot_left")}</Label>
          <Input
            id="ads_slot_left"
            value={fields.slotLeft}
            onChange={(e) => setFields((f) => ({ ...f, slotLeft: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="ads_slot_right">{t("admin.ads.field.slot_right")}</Label>
          <Input
            id="ads_slot_right"
            value={fields.slotRight}
            onChange={(e) => setFields((f) => ({ ...f, slotRight: e.target.value }))}
          />
        </div>

        <div className="flex items-center gap-2">
          <Checkbox
            id="ads_enabled"
            checked={fields.adsEnabled}
            onCheckedChange={(checked) => setFields((f) => ({ ...f, adsEnabled: !!checked }))}
            aria-describedby="ads_enabled_help"
          />
          <Label htmlFor="ads_enabled">{t("admin.ads.toggle.ads_enabled")}</Label>
          <span id="ads_enabled_help" className="text-xs text-muted-foreground">{t("admin.ads.toggle.help")}</span>
        </div>

        {adsTxtStatus === "mismatch" && (
          <p className="text-sm text-amber-600" role="status">{t("admin.ads.warning.ads_txt_mismatch")}</p>
        )}
        {adsTxtStatus === "file-empty" && (
          <p className="text-sm text-amber-600" role="status">{t("admin.ads.warning.ads_txt_empty")}</p>
        )}

        <p className="text-sm text-muted-foreground">{t("admin.ads.help.no_self_click")}</p>

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <Button type="button" onClick={handleSave} disabled={saving}>
          {t("admin.ads.save")}
        </Button>
      </CardContent>
    </Card>
  );
}
