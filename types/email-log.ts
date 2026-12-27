import type { EmailTemplate } from "@/types/order";

/** Mirrors email_logs_status_check. */
export const EMAIL_LOG_STATUSES = ["queued", "sent", "failed", "bounced"] as const;
export type EmailLogStatus = (typeof EMAIL_LOG_STATUSES)[number];

// A Record, so tsc fails here when EmailTemplate gains or loses a member.
const TEMPLATES: Record<EmailTemplate, true> = {
  welcome: true,
  receipt: true,
  receipt_resend: true,
  bank_approved: true,
  bank_rejected: true,
  bank_expiring: true,
  download_request_approved: true,
  download_request_rejected: true,
  idle_deletion_warning: true,
  account_deletion_otp: true,
  owner_alert: true,
  owner_digest: true,
};
export const EMAIL_LOG_TEMPLATES = Object.keys(TEMPLATES) as EmailTemplate[];

export interface EmailLogRow {
  id: number;
  toEmail: string;
  template: string;
  relatedType: string | null;
  relatedId: string | null;
  status: EmailLogStatus;
  /** A short provider error code, or null. Never free text from the provider. */
  error: string | null;
  createdAt: string;
}

/** Raw URL values; listEmailLogs validates them. Empty string means "not set". */
export interface ListEmailLogsParams {
  status?: string | string[];
  template?: string | string[];
  cursor?: string | string[];
}

export type ListEmailLogsResult =
  | { ok: true; rows: EmailLogRow[]; nextCursor: number | null }
  | { ok: false; code: string };
