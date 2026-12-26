import "server-only";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { staffRefusal } from "@/lib/auth/staff-refusal";
import { checkRateLimit } from "@/lib/ratelimit";
import type {
  SiteGroupValues,
  ContactGroupValues,
  BusinessGroupValues,
  AnalyticsGroupValues,
} from "@/types/setting";

export interface SettingGroupMeta {
  updatedAt: string | null;
  lastChangedBy: string | null;
}

export type SettingGroupData =
  | (SettingGroupMeta & { group: "site"; values: SiteGroupValues })
  | (SettingGroupMeta & { group: "contact"; values: ContactGroupValues })
  | (SettingGroupMeta & { group: "business"; values: BusinessGroupValues })
  | (SettingGroupMeta & { group: "analytics"; values: AnalyticsGroupValues });

export type LoadSettingsResult =
  | { ok: true; groups: SettingGroupData[] }
  | { ok: false; code: "not_allowed" | "mfa_required" | "reauth_required" | "unknown" };

type SettingGroup = "site" | "contact" | "business" | "analytics";

const GROUP_PERMISSION: Record<SettingGroup, string> = {
  site: "settings.site",
  contact: "settings.contact",
  business: "settings.business",
  analytics: "settings.analytics",
};

const ALL_GROUPS: SettingGroup[] = ["site", "contact", "business", "analytics"];

export async function loadSettingsGroups(): Promise<LoadSettingsResult> {
  // 1. Check permissions for each group — collect only allowed groups.
  const permissionResults = await Promise.all(
    ALL_GROUPS.map(async (group) => {
      const result = await requireStaff(GROUP_PERMISSION[group]);
      return { group, result };
    })
  );

  const allowedEntries = permissionResults.filter((e) => e.result.ok);
  if (allowedEntries.length === 0) {
    // "Sign in again" and "enter your code" are the same for every group. A check
    // that failed outranks a denial: the person may still have that group.
    const codes = permissionResults.map(({ result }) => (result.ok ? "not_allowed" : staffRefusal(result.code)));
    return { ok: false, code: codes.find((code) => code !== "not_allowed") ?? "not_allowed" };
  }

  const allowedGroups = allowedEntries.map((e) => e.group);

  // Rate limit: 10 reads per 60 s per actor (open mode — authenticated read, not public).
  const actorId = (allowedEntries[0].result as { ok: true; user: { id: string } }).user.id;
  const rl = await checkRateLimit({
    limitName: "settings-read",
    key: actorId,
    maxCount: 10,
    windowSeconds: 60,
    mode: "open",
  });
  if (!rl.ok) return { ok: false, code: "unknown" };

  try {
    const supabase = createSupabaseServiceRoleClient();

    // 2. Fetch all rows for permitted groups in one query.
    const { data: settingsRows, error: settingsError } = await supabase
      .from("site_settings")
      .select("key, value, setting_group, updated_at, updated_by")
      .in("setting_group", allowedGroups);

    if (settingsError) throw settingsError;

    const rows = (settingsRows ?? []) as Array<{
      key: string;
      value: unknown;
      setting_group: string;
      updated_at: string | null;
      updated_by: string | null;
    }>;

    // 3. Group rows by group name.
    const rowsByGroup = new Map<string, typeof rows>();
    for (const group of allowedGroups) {
      rowsByGroup.set(group, []);
    }
    for (const row of rows) {
      rowsByGroup.get(row.setting_group)?.push(row);
    }

    // 4. Collect all unique updated_by UUIDs to resolve names.
    const updaterIds = new Set<string>();
    for (const groupRows of rowsByGroup.values()) {
      for (const row of groupRows) {
        if (row.updated_by) updaterIds.add(row.updated_by);
      }
    }

    const updaterIdList = Array.from(updaterIds);

    // 5. Fetch user_roles and profiles for all updaters in bulk.
    const [userRoleResult, profileResult] = await Promise.all([
      updaterIdList.length > 0
        ? supabase
            .from("user_roles")
            .select("user_id, role")
            .in("user_id", updaterIdList)
        : Promise.resolve({ data: [], error: null }),
      updaterIdList.length > 0
        ? supabase
            .from("profiles")
            .select("id, display_name")
            .in("id", updaterIdList)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const superAdminIds = new Set<string>(
      ((userRoleResult.data ?? []) as Array<{ user_id: string; role: string }>)
        .filter((r) => r.role === "super_admin")
        .map((r) => r.user_id)
    );

    const displayNames = new Map<string, string | null>(
      ((profileResult.data ?? []) as Array<{ id: string; display_name: string | null }>).map(
        (p) => [p.id, p.display_name]
      )
    );

    function resolveLastChangedBy(updatedBy: string | null): string | null {
      if (!updatedBy) return null;
      if (superAdminIds.has(updatedBy)) return "Support";
      return displayNames.get(updatedBy) ?? null;
    }

    // 6. Build result groups.
    const groups: SettingGroupData[] = allowedGroups.map((group) => {
      const groupRows = rowsByGroup.get(group) ?? [];

      // Find latest updated_at.
      let latestRow: (typeof rows)[0] | null = null;
      for (const row of groupRows) {
        if (!latestRow) {
          latestRow = row;
        } else if (row.updated_at && (!latestRow.updated_at || row.updated_at > latestRow.updated_at)) {
          latestRow = row;
        }
      }

      const updatedAt = latestRow?.updated_at ?? null;
      const updatedBy = latestRow?.updated_by ?? null;
      const lastChangedBy = resolveLastChangedBy(updatedBy);

      const values: Record<string, unknown> = {};
      for (const row of groupRows) {
        values[row.key] = row.value;
      }

      return {
        group,
        values,
        updatedAt,
        lastChangedBy,
      } as SettingGroupData;
    });

    return { ok: true, groups };
  } catch {
    return { ok: false, code: "unknown" };
  }
}
