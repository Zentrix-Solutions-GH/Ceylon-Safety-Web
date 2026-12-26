// In-memory stand-in for the videos table. Filters and selected columns are applied
// to the rows, so a test checks what the query matches and reads, not the order the
// builder was called in. Like PostgREST, single() refuses anything but exactly one row
// and then changes nothing.
import { vi } from "vitest";
import type { createSupabaseServiceRoleClient } from "@/lib/supabase/server";

export type Row = Record<string, unknown>;

const NOT_ONE_ROW = { code: "PGRST116" };

export function fakeVideoTable(initial: Row | Row[] | null) {
  const rows: Row[] = (Array.isArray(initial) ? initial : initial ? [initial] : []).map((r) => ({ ...r }));
  const eqCalls: [string, unknown][] = [];
  const updates: Row[] = [];

  const from = vi.fn((table: string) => {
    if (table !== "videos") throw new Error(`unexpected table: ${table}`);
    const filters: ((r: Row) => boolean)[] = [];
    let patch: Row | null = null;
    let columns: string[] = [];

    const matched = () => rows.filter((r) => filters.every((f) => f(r)));
    const project = (r: Row) =>
      Object.fromEntries(columns.filter((c) => c in r).map((c) => [c, r[c]]));

    const builder = {
      update(values: Row) {
        patch = values;
        updates.push(values);
        return builder;
      },
      select(list: string) {
        columns = list.split(",").map((c) => c.trim());
        return builder;
      },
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
        if (found.length !== 1) return { data: null, error: NOT_ONE_ROW };
        if (patch) Object.assign(found[0], patch);
        return { data: project(found[0]), error: null };
      },
      maybeSingle: async () => {
        const found = matched();
        if (found.length > 1) return { data: null, error: NOT_ONE_ROW };
        return { data: found[0] ? project(found[0]) : null, error: null };
      },
    };
    return builder;
  });

  const client = { from } as unknown as ReturnType<typeof createSupabaseServiceRoleClient>;
  return { client, eqCalls, updates, rows };
}
