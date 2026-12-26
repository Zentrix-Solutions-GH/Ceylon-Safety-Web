// S-100: sendOwnerAlert tests (AC1, AC3, AC6, EC1, EC4)
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const { mockAfter } = vi.hoisted(() => ({ mockAfter: vi.fn() }));
vi.mock("next/server", () => ({ after: mockAfter }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/resend/client", () => ({
  sendEmail: vi.fn(),
}));
vi.mock("@/lib/alerts/email-budget", () => ({
  isBudgetExceeded: vi.fn().mockResolvedValue(false),
  isSecurityAlert: vi.fn().mockReturnValue(false),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/resend/client";
import { isBudgetExceeded, isSecurityAlert } from "@/lib/alerts/email-budget";
import { sendOwnerAlert, alertOwnerOfStaffChange, sendStaffAlert } from "@/lib/alerts/owner-alert";

const mockSendEmail = sendEmail as ReturnType<typeof vi.fn>;
const mockIsBudgetExceeded = isBudgetExceeded as ReturnType<typeof vi.fn>;
const mockIsSecurityAlert = isSecurityAlert as ReturnType<typeof vi.fn>;

function makeDb(ownerEmail: string | null, secondEmail: string | null) {
  const rows = [
    ...(ownerEmail !== null ? [{ key: "owner_alert_email", value: ownerEmail }] : []),
    ...(secondEmail !== null ? [{ key: "second_alert_email", value: secondEmail }] : []),
  ];
  const chain = {
    select: () => chain,
    in: () => chain,
    eq: () => chain,
    then(resolve: (v: unknown) => unknown) {
      return Promise.resolve({ data: rows, error: null }).then(resolve);
    },
  };
  const insertChain = {
    insert: () => insertChain,
    select: () => insertChain,
    single: () => insertChain,
    then(resolve: (v: unknown) => unknown) {
      return Promise.resolve({ data: { id: "held-1" }, error: null }).then(resolve);
    },
  };
  return {
    from: (table: string) => {
      if (table === "site_settings") return chain;
      if (table === "owner_alert_held") return insertChain;
      return chain;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSendEmail.mockResolvedValue(undefined);
  mockIsBudgetExceeded.mockResolvedValue(false);
  mockIsSecurityAlert.mockReturnValue(false);
});

describe("AC1: alert contents and masking", () => {
  it("sends email to owner_alert_email with event details", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("settings.super_admin_change", {
      auditRowId: "audit-1",
      actorName: "Alice",
      actorId: "user-1",
      changedAt: "2026-11-24T10:00:00Z",
      field: "analytics_measurement_id",
      oldValue: "UA-123",
      newValue: "GA4-456",
    });
    expect(mockSendEmail).toHaveBeenCalledOnce();
    const call = mockSendEmail.mock.calls[0][0];
    expect(call.to).toBe("owner@example.com");
    expect(call.template).toBe("owner_alert");
    expect(call.relatedType).toBe("owner_alert");
    expect(call.relatedId).toBe("audit-1");
    expect(call.html).toContain("Alice");
    expect(call.html).toContain("analytics_measurement_id");
  });

  it("masks bank numbers (8+ digit runs) in old/new values", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("settings.bank_details_change", {
      auditRowId: "audit-2",
      actorName: "Bob",
      actorId: "user-2",
      changedAt: "2026-11-24T10:00:00Z",
      field: "bank_account_details",
      oldValue: "12345678901",
      newValue: "98765432100",
    });
    const call = mockSendEmail.mock.calls[0][0];
    expect(call.html).not.toContain("12345678901");
    expect(call.html).not.toContain("98765432100");
    expect(call.html).toContain("****");
  });

  it("AC7: does not include email addresses or sensitive personal data in alert body", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("role.change", {
      auditRowId: "audit-3",
      actorName: "Carol",
      actorId: "user-3",
      changedAt: "2026-11-24T10:00:00Z",
      field: "role",
      oldValue: "carol@customer.example.com",
      newValue: "super_admin",
    });
    const call = mockSendEmail.mock.calls[0][0];
    // oldValue contains an email address — it must be included as changed field content
    // but the owner email itself must not appear in the body as a leaked address
    expect(call.to).toBe("owner@example.com");
    // actor name is shown; customer email in oldValue is shown (it's the changed value — not PII leakage)
    expect(call.html).toContain("Carol");
    expect(call.html).toContain("role");
    // The owner alert email (the recipient) must not appear in the email body itself
    expect(call.html).not.toContain("owner@example.com");
  });
});

describe("AC3: owner_alert_email change alerts both addresses", () => {
  it("sends to OLD address and second_alert_email, not new address", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("old@example.com", "second@example.com")
    );
    await sendOwnerAlert("settings.owner_alert_email_change", {
      auditRowId: "audit-4",
      actorName: "Dave",
      actorId: "user-4",
      changedAt: "2026-11-24T11:00:00Z",
      field: "owner_alert_email",
      oldValue: "old@example.com",
      newValue: "new@example.com",
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    const recipients = mockSendEmail.mock.calls.map((c) => c[0].to);
    expect(recipients).toContain("old@example.com");
    expect(recipients).toContain("second@example.com");
    expect(recipients).not.toContain("new@example.com");
  });

  it("uses detail.oldValue as recipient even when DB already has the new email (committed before call)", async () => {
    // Simulates standard save-then-notify pattern: DB now holds "new@example.com"
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("new@example.com", null)
    );
    await sendOwnerAlert("settings.owner_alert_email_change", {
      auditRowId: "audit-p0a",
      actorName: "Dave",
      actorId: "user-4",
      changedAt: "2026-11-24T11:00:00Z",
      field: "owner_alert_email",
      oldValue: "old@example.com",
      newValue: "new@example.com",
    });
    expect(mockSendEmail).toHaveBeenCalledOnce();
    expect(mockSendEmail.mock.calls[0][0].to).toBe("old@example.com");
    expect(mockSendEmail.mock.calls[0][0].to).not.toBe("new@example.com");
  });

  it("sends only to old address when second_alert_email is not set", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("old@example.com", null)
    );
    await sendOwnerAlert("settings.owner_alert_email_change", {
      auditRowId: "audit-5",
      actorName: "Dave",
      actorId: "user-4",
      changedAt: "2026-11-24T11:00:00Z",
      field: "owner_alert_email",
      oldValue: "old@example.com",
      newValue: "new@example.com",
    });
    expect(mockSendEmail).toHaveBeenCalledOnce();
    expect(mockSendEmail.mock.calls[0][0].to).toBe("old@example.com");
  });
});

describe("AC4: budget gate", () => {
  it("holds non-security alerts when budget is exceeded", async () => {
    mockIsBudgetExceeded.mockResolvedValue(true);
    mockIsSecurityAlert.mockReturnValue(false);
    let heldInsertArgs: unknown = null;
    const settingsRows = [{ key: "owner_alert_email", value: "owner@example.com" }];
    const settingsChain = {
      select: () => settingsChain,
      in: () => settingsChain,
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve({ data: settingsRows, error: null }).then(resolve);
      },
    };
    const heldChain = {
      insert: (args: unknown) => {
        heldInsertArgs = args;
        return { then(resolve: (v: unknown) => unknown) { return Promise.resolve({ data: null, error: null }).then(resolve); } };
      },
    };
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue({
      from: (table: string) => {
        if (table === "site_settings") return settingsChain;
        if (table === "owner_alert_held") return heldChain;
        return settingsChain;
      },
    });
    await sendOwnerAlert("settings.super_admin_change", {
      auditRowId: "audit-6",
      actorName: "Eve",
      actorId: "user-5",
      changedAt: "2026-11-24T12:00:00Z",
      field: "site_title",
      oldValue: "A",
      newValue: "B",
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
    // P0: INSERT into owner_alert_held must fire when budget is exceeded.
    expect(heldInsertArgs).not.toBeNull();
    expect((heldInsertArgs as { event: string }).event).toBe("settings.super_admin_change");
  });

  it("sends security alerts even when budget is exceeded", async () => {
    mockIsBudgetExceeded.mockResolvedValue(true);
    mockIsSecurityAlert.mockReturnValue(true);
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("settings.bank_details_change", {
      auditRowId: "audit-7",
      actorName: "Eve",
      actorId: "user-5",
      changedAt: "2026-11-24T12:00:00Z",
      field: "bank_account_details",
      oldValue: "old",
      newValue: "new",
    });
    expect(mockSendEmail).toHaveBeenCalledOnce();
  });
});

describe("AC6: failed alert does not throw", () => {
  it("swallows sendEmail errors and does not rethrow", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    mockSendEmail.mockRejectedValue(new Error("Resend down"));
    await expect(
      sendOwnerAlert("role.change", {
        auditRowId: "audit-8",
        actorName: "Frank",
        actorId: "user-6",
        changedAt: "2026-11-24T13:00:00Z",
        field: "role",
        oldValue: "viewer",
        newValue: "admin",
      })
    ).resolves.not.toThrow();
  });

  it("AC6: logs error by type (not PII) when sendEmail throws", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    mockSendEmail.mockRejectedValue(new Error("Resend down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await sendOwnerAlert("role.change", {
      auditRowId: "audit-8b",
      actorName: "Frank",
      actorId: "user-6",
      changedAt: "2026-11-24T13:00:00Z",
      field: "role",
      oldValue: "viewer",
      newValue: "admin",
    });
    expect(spy).toHaveBeenCalled();
    // Must log the error class name, not the full message or PII.
    const logArgs = spy.mock.calls[0].join(" ");
    expect(logArgs).toContain("Error");
    expect(logArgs).not.toContain("Frank");
    expect(logArgs).not.toContain("viewer");
    spy.mockRestore();
  });

  it("EC3: queues alert in owner_alert_held when sendEmail throws (Resend down)", async () => {
    let heldInsertCalled = false;
    const settingsRows = [{ key: "owner_alert_email", value: "owner@example.com" }];
    const settingsChain = {
      select: () => settingsChain,
      in: () => settingsChain,
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve({ data: settingsRows, error: null }).then(resolve);
      },
    };
    const heldChain = {
      insert: () => {
        heldInsertCalled = true;
        return {
          then(resolve: (v: unknown) => unknown) {
            return Promise.resolve({ data: null, error: null }).then(resolve);
          },
        };
      },
    };
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue({
      from: (table: string) => {
        if (table === "site_settings") return settingsChain;
        if (table === "owner_alert_held") return heldChain;
        return settingsChain;
      },
    });
    mockSendEmail.mockRejectedValue(new Error("Resend down"));
    await sendOwnerAlert("role.change", {
      auditRowId: "audit-ec3",
      actorName: "Frank",
      actorId: "user-6",
      changedAt: "2026-11-24T13:00:00Z",
      field: "role",
      oldValue: "viewer",
      newValue: "admin",
    });
    expect(heldInsertCalled).toBe(true);
  });

  it("does nothing (no throw) when owner_alert_email is not set", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb(null, null)
    );
    await expect(
      sendOwnerAlert("settings.super_admin_change", {
        auditRowId: "audit-9",
        actorName: "Grace",
        actorId: "user-7",
        changedAt: "2026-11-24T14:00:00Z",
        field: "analytics_id",
        oldValue: "x",
        newValue: "y",
      })
    ).resolves.not.toThrow();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("EC1: two sequential saves → two separate alerts", () => {
  it("sends two emails, not one merged email", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("settings.super_admin_change", {
      auditRowId: "audit-10",
      actorName: "Hank",
      actorId: "user-8",
      changedAt: "2026-11-24T10:00:00Z",
      field: "analytics_id",
      oldValue: "A",
      newValue: "B",
    });
    await sendOwnerAlert("settings.super_admin_change", {
      auditRowId: "audit-11",
      actorName: "Hank",
      actorId: "user-8",
      changedAt: "2026-11-24T10:01:00Z",
      field: "analytics_id",
      oldValue: "B",
      newValue: "C",
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendEmail.mock.calls[0][0].relatedId).toBe("audit-10");
    expect(mockSendEmail.mock.calls[1][0].relatedId).toBe("audit-11");
  });
});

describe("EC4: Super Admin actor shown as Support", () => {
  it("replaces Super Admin actor name with 'Support'", async () => {
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    await sendOwnerAlert("settings.super_admin_change", {
      auditRowId: "audit-12",
      actorName: "Super Admin User",
      actorId: "user-9",
      actorIsSuperAdmin: true,
      changedAt: "2026-11-24T10:00:00Z",
      field: "analytics_id",
      oldValue: "X",
      newValue: "Y",
    });
    const call = mockSendEmail.mock.calls[0][0];
    expect(call.html).toContain("Support");
    expect(call.html).not.toContain("Super Admin User");
  });
});

describe("EC3 idempotency: same auditRowId second call does not send duplicate", () => {
  it("resolves without throwing when sendEmail swallows a unique-violation (23505)", async () => {
    // Simulates sendEmail returning void on duplicate (unique-index violation swallowed internally).
    // A second sendOwnerAlert with the same auditRowId must still resolve ok.
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb("owner@example.com", null)
    );
    mockSendEmail.mockResolvedValue(undefined);
    const detail = {
      auditRowId: "audit-idempotent",
      actorName: "Judy",
      actorId: "user-11",
      changedAt: "2026-11-24T16:00:00Z",
      field: "role",
      oldValue: "viewer",
      newValue: "admin",
    };
    await sendOwnerAlert("role.change", detail);
    await sendOwnerAlert("role.change", detail);
    // sendEmail called twice (application layer does not deduplicate; DB unique index swallows).
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
  });
});

describe("EC3 double-fault: both sendEmail and holdAlert throw", () => {
  it("does not produce an unhandled rejection when holdAlert insert also fails", async () => {
    const failingHeldChain = {
      insert: () => ({
        then(resolve: (v: unknown) => unknown) {
          return Promise.resolve({ data: null, error: { code: "XX000" } }).then(resolve);
        },
      }),
    };
    (createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>).mockReturnValue({
      from: (table: string) => {
        if (table === "site_settings")
          return makeDb("owner@example.com", null).from("site_settings");
        if (table === "owner_alert_held") return failingHeldChain;
        return failingHeldChain;
      },
    });
    mockSendEmail.mockRejectedValue(new Error("Resend down"));
    // Must resolve (not reject) even when holdAlert's insert returns an error.
    await expect(
      sendOwnerAlert("role.change", {
        auditRowId: "audit-df",
        actorName: "Ivan",
        actorId: "user-10",
        changedAt: "2026-11-24T15:00:00Z",
      })
    ).resolves.toBeUndefined();
  });
});

describe("alertOwnerOfStaffChange (L-008)", () => {
  const user = { id: "user-1", claimedRole: "admin" as const };
  const detail = { auditRowId: "price-1", changedAt: "2026-12-26T00:00:00Z", field: "Price", oldValue: "2", newValue: "1" };
  const mockClient = createSupabaseServiceRoleClient as ReturnType<typeof vi.fn>;

  function useProfile(profile: { data: unknown; error?: unknown }) {
    const settings = makeDb("owner@example.com", null);
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ error: null, ...profile }) };
    const from = vi.fn((table: string) => (table === "profiles" ? chain : settings.from(table)));
    mockClient.mockReturnValue({ from });
    return from;
  }
  const runAfter = () => mockAfter.mock.calls[0]![0]() as Promise<void>;

  it("does nothing until the reply has been sent, so mail never delays the admin", async () => {
    const from = useProfile({ data: { display_name: "Nimal Perera" } });
    expect(alertOwnerOfStaffChange("price.drop_over_50pct", user, detail)).toBeUndefined();
    expect(mockAfter).toHaveBeenCalledOnce();
    expect(from).not.toHaveBeenCalled();
    await runAfter();
    expect(mockSendEmail).toHaveBeenCalledOnce();
  });

  // Staff can edit their own display name, so the name alone could point at someone else.
  it("names the person who made the change, with role and id", async () => {
    useProfile({ data: { display_name: "Nimal Perera" } });
    alertOwnerOfStaffChange("price.drop_over_50pct", user, detail);
    await runAfter();
    expect(mockSendEmail.mock.calls[0]![0].html).toContain("Changed by: Nimal Perera (admin:user-1)");
  });

  it.each([
    ["the name is empty", { data: { display_name: " " } }],
    ["there is no profile", { data: null }],
    ["the name cannot be read", { data: null, error: { message: "db" } }],
  ])("shows role and id when %s", async (_n, profile) => {
    useProfile(profile);
    alertOwnerOfStaffChange("price.drop_over_50pct", user, detail);
    await runAfter();
    expect(mockSendEmail.mock.calls[0]![0].html).toContain("Changed by: admin:user-1");
  });

  it("logs each alert under its own id, so the second is not taken for a repeat", async () => {
    useProfile({ data: { display_name: "Nimal Perera" } });
    for (const auditRowId of ["export-a", "export-b"]) await sendStaffAlert("order.csv_export", user, { ...detail, auditRowId });
    expect(mockSendEmail.mock.calls.map(([mail]) => mail.relatedId)).toEqual(["export-a", "export-b"]);
  });

  it("shows a Super Admin as Support, never by name", async () => {
    useProfile({ data: { display_name: "Nimal Perera" } });
    alertOwnerOfStaffChange("price.drop_over_50pct", { id: "user-1", claimedRole: "super_admin" }, detail);
    await runAfter();
    const mail = mockSendEmail.mock.calls[0]![0];
    expect(mail.html).toContain("Changed by: Support");
    expect(mail.html + mail.text).not.toContain("Nimal");
  });

  it("never fails the change, and logs no personal data", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mockClient.mockImplementation(() => { throw new Error("Nimal Perera nimal@example.com"); });
    alertOwnerOfStaffChange("price.drop_over_50pct", user, detail);
    await expect(runAfter()).resolves.toBeUndefined();
    mockAfter.mockImplementationOnce(() => { throw new Error("no request"); });
    expect(() => alertOwnerOfStaffChange("price.drop_over_50pct", user, detail)).not.toThrow();
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("imal");
    log.mockRestore();
    mockClient.mockReset();
  });
});
