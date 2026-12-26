import "server-only";
import { after } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/resend/client";
import { isBudgetExceeded, isSecurityAlert } from "@/lib/alerts/email-budget";
import type { OwnerAlertEvent } from "@/types/audit";
import type { SessionUser } from "@/types/auth";
import type { Json } from "@/types/database";
import { escHtml } from "@/lib/alerts/render-utils";

export interface AlertDetail {
  auditRowId: string;
  actorName: string;
  actorId: string;
  actorIsSuperAdmin?: boolean;
  changedAt: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
}

// Mask runs of 8+ digits (bank account numbers etc.) — AC1, AC7.
function maskSensitive(value: string): string {
  return value.replace(/\d{8,}/g, "****");
}

function renderAlertHtml(event: OwnerAlertEvent, detail: AlertDetail): string {
  const actorLabel = escHtml(detail.actorIsSuperAdmin ? "Support" : detail.actorName);
  const oldVal = detail.oldValue ? escHtml(maskSensitive(detail.oldValue)) : "(not set)";
  const newVal = detail.newValue ? escHtml(maskSensitive(detail.newValue)) : "(not set)";
  return `
<p><strong>Owner security alert</strong></p>
<p>Event: ${escHtml(event)}<br>
Changed by: ${actorLabel}<br>
At: ${escHtml(detail.changedAt)}</p>
${detail.field ? `<p>Field: ${escHtml(detail.field)}<br>Old: ${oldVal}<br>New: ${newVal}</p>` : ""}
<p>CeylonSafety admin system</p>
  `.trim();
}

function renderAlertText(event: OwnerAlertEvent, detail: AlertDetail): string {
  const actorLabel = detail.actorIsSuperAdmin ? "Support" : detail.actorName;
  const oldVal = detail.oldValue ? maskSensitive(detail.oldValue) : "(not set)";
  const newVal = detail.newValue ? maskSensitive(detail.newValue) : "(not set)";
  return [
    "Owner security alert",
    `Event: ${event}`,
    `Changed by: ${actorLabel}`,
    `At: ${detail.changedAt}`,
    ...(detail.field ? [`Field: ${detail.field}`, `Old: ${oldVal}`, `New: ${newVal}`] : []),
  ].join("\n");
}

// Read owner_alert_email and second_alert_email from site_settings.
async function readAlertAddresses(): Promise<{ owner: string | null; second: string | null }> {
  const db = createSupabaseServiceRoleClient();
  const { data } = await db
    .from("site_settings")
    .select("key, value")
    .in("key", ["owner_alert_email", "second_alert_email"]);
  const rows = (data ?? []) as Array<{ key: string; value: unknown }>;
  const get = (key: string) => {
    const row = rows.find((r) => r.key === key);
    return typeof row?.value === "string" && row.value ? row.value : null;
  };
  return { owner: get("owner_alert_email"), second: get("second_alert_email") };
}

// Hold an alert in owner_alert_held when budget is exceeded.
async function holdAlert(event: OwnerAlertEvent, detail: AlertDetail): Promise<void> {
  const db = createSupabaseServiceRoleClient();
  const parsedId = parseInt(detail.auditRowId, 10);
  const { error } = await db.from("owner_alert_held").insert({
    event,
    detail: detail as unknown as { [key: string]: Json },
    audit_row_id: !isNaN(parsedId) ? parsedId : null,
  });
  if (error) {
    console.error("[owner-alert] holdAlert insert failed:", (error as { code?: string }).code ?? "unknown");
  }
}

// AC1, AC3, AC4, AC6, EC1, EC4.
export async function sendOwnerAlert(event: OwnerAlertEvent, detail: AlertDetail): Promise<void> {
  // Track whether at least one send succeeded so the catch doesn't re-queue if
  // only the second (non-critical) send in the two-address path failed.
  // Declared outside try so catch can read it.
  let sent = false;
  try {
    const { owner, second } = await readAlertAddresses();
    if (!owner) return;

    // AC4: hold non-security alerts when over budget.
    const security = isSecurityAlert(event);
    if (!security && (await isBudgetExceeded())) {
      await holdAlert(event, detail);
      return;
    }

    const html = renderAlertHtml(event, detail);
    const text = renderAlertText(event, detail);
    const subject = `[CeylonSafety] Owner alert: ${event}`;

    // AC3: owner_alert_email change → send to OLD address (from detail) and second_alert_email.
    // The caller may have committed the new email before invoking this helper, so reading
    // owner from the DB would give the new address. Use detail.oldValue instead.
    if (event === "settings.owner_alert_email_change") {
      const oldOwner = detail.oldValue ?? owner;
      await sendEmail({
        to: oldOwner,
        template: "owner_alert",
        relatedType: "owner_alert",
        relatedId: `${detail.auditRowId}-old`,
        subject,
        html,
        text,
      });
      sent = true;
      if (second) {
        // Track separately: a failure on the second address must still trigger
        // holdAlert, but must not overwrite `sent` (primary already succeeded).
        let secondSent = false;
        try {
          await sendEmail({
            to: second,
            template: "owner_alert",
            relatedType: "owner_alert",
            relatedId: `${detail.auditRowId}-second`,
            subject,
            html,
            text,
          });
          secondSent = true;
        } catch (secondErr: unknown) {
          const name = secondErr instanceof Error ? secondErr.constructor.name : "UnknownError";
          console.error("[owner-alert] second address send failed:", name, "event:", event);
        }
        if (!secondSent) await holdAlert(event, detail);
      }
      return;
    }

    await sendEmail({
      to: owner,
      template: "owner_alert",
      relatedType: "owner_alert",
      relatedId: detail.auditRowId,
      subject,
      html,
      text,
    });
    sent = true;
  } catch (err: unknown) {
    // AC6: never rethrow — log the failure class only, no PII.
    const name = err instanceof Error ? err.constructor.name : "UnknownError";
    console.error("[owner-alert] send failed:", name, "event:", event);
    // EC3: queue for retry only when no send succeeded (avoids redundant held row
    // when the primary send worked but an optional second address failed).
    if (!sent) await holdAlert(event, detail);
  }
}

// "Changed by": the name with role and id, because staff can edit their own display name.
async function staffName(user: Pick<SessionUser, "id" | "claimedRole">): Promise<string> {
  const db = createSupabaseServiceRoleClient();
  const { data } = await db.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const name = data?.display_name?.trim();
  const roleAndId = `${user.claimedRole}:${user.id}`;
  return name ? `${name} (${roleAndId})` : roleAndId;
}

/** sendOwnerAlert, with "Changed by" worked out from the staff member. */
export async function sendStaffAlert(
  event: OwnerAlertEvent,
  user: Pick<SessionUser, "id" | "claimedRole">,
  detail: Omit<AlertDetail, "actorName" | "actorId" | "actorIsSuperAdmin">,
): Promise<void> {
  const actorIsSuperAdmin = user.claimedRole === "super_admin";
  // The email calls a Super Admin "Support", so their name is not needed.
  const actorName = actorIsSuperAdmin ? "Support" : await staffName(user);
  await sendOwnerAlert(event, { ...detail, actorName, actorId: user.id, actorIsSuperAdmin });
}

/**
 * Tell the owner about a change a staff member has just saved. Runs after the reply is sent,
 * because a failing mail service is retried for seconds. Never throws: the change is saved.
 */
export function alertOwnerOfStaffChange(
  event: OwnerAlertEvent,
  user: Pick<SessionUser, "id" | "claimedRole">,
  detail: Omit<AlertDetail, "actorName" | "actorId" | "actorIsSuperAdmin">,
): void {
  const logFailure = (e: unknown) =>
    console.error("[owner-alert] not sent:", e instanceof Error ? e.constructor.name : "UnknownError", "event:", event);
  try {
    after(async () => {
      try {
        await sendStaffAlert(event, user, detail);
      } catch (e: unknown) {
        logFailure(e);
      }
    });
  } catch (e: unknown) {
    logFailure(e);
  }
}
