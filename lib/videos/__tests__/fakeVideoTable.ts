// One-row stand-in for the videos table. Filters are applied to the row, so a test
// checks what the query matches and not the order the builder was called in.
import { vi } from "vitest";
import type { createSupabaseServiceRoleClient } from "@/lib/supabase/server";

export type Row = Record<string, unknown>;

export function fakeVideoTable(row: Row | null) {
  const eqCalls: [string, unknown][] = [];
  const updates: Row[] = [];

  const from = vi.fn(() => {
    const filters: ((r: Row) => boolean)[] = [];
    let patch: Row | null = null;
    const matched = () => (row && filters.every((f) => f(row)) ? row : null);

    const builder = {
      update(values: Row) {
        patch = values;
        updates.push(values);
        return builder;
      },
      select: () => builder,
      eq(column: string, value: unknown) {
        eqCalls.push([column, value]);
        filters.push((r) => (r[column] ?? null) === value);
        return builder;
      },
      is(column: string, value: unknown) {
        filters.push((r) => (r[column] ?? null) === value);
        return builder;
      },
      single: async () => {
        const found = matched();
        if (!found) return { data: null, error: { code: "PGRST116" } };
        return { data: { ...found, ...(patch ?? {}) }, error: null };
      },
      maybeSingle: async () => ({ data: matched(), error: null }),
    };
    return builder;
  });

  const client = { from } as unknown as ReturnType<typeof createSupabaseServiceRoleClient>;
  return { client, eqCalls, updates };
}
