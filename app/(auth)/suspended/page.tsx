import { AuthCard } from "@/components/auth/AuthCard";
import { serverConfig } from "@/lib/config";
import { t } from "@/messages/en";

// Read SUPPORT_EMAIL when the page is requested, not when the app is built.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <AuthCard>
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">{t("auth.suspended.heading")}</h1>
        <p className="text-sm">{t("auth.suspended.body")}</p>
        <p className="text-sm">
          {t("auth.suspended.contact")}{" "}
          <a href={`mailto:${serverConfig.supportEmail}`} className="underline">
            {serverConfig.supportEmail}
          </a>
        </p>
      </div>
    </AuthCard>
  );
}
