// In-memory stand-in for supabase-js that really filters rows, for tests where the
// result matters and not only the query. An unsupported method throws, so a new filter
// in the code under test can never be ignored silently.

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

const OPERATORS: Record<string, (value: unknown, arg: never) => boolean> = {
  eq: (v, arg: unknown) => v === arg,
  in: (v, arg: unknown[]) => arg.includes(v),
  lte: (v, arg: string) => String(v) <= arg,
  gte: (v, arg: string) => String(v) >= arg,
  lt: (v, arg: string) => String(v) < arg,
  is: (v, arg: unknown) => (v ?? null) === arg,
};

export function memorySupabase(tables: Tables) {
  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let change: ((rows: Row[]) => void) | null = null;
    let head = false;
    let counted = false;
    let limit = Infinity;
    let one = false;

    const builder: Record<string, unknown> = {
      select(_columns: string, options?: { head?: boolean; count?: "exact" }) {
        head = options?.head ?? false;
        counted = options?.count === "exact";
        return builder;
      },
      insert(row: Row) {
        change = () => void (tables[table] ??= []).push(row);
        return builder;
      },
      update(values: Row) {
        change = (rows) => rows.forEach((row) => Object.assign(row, values));
        return builder;
      },
      delete() {
        change = (rows) => void (tables[table] = tables[table].filter((row) => !rows.includes(row)));
        return builder;
      },
      not(column: string, operator: string, list: string) {
        if (operator !== "in") throw new Error(`memorySupabase: not.${operator} is not supported`);
        const values = list.slice(1, -1).split(",");
        filters.push((row) => !values.includes(String(row[column])));
        return builder;
      },
      // Order never changes a count or an access result.
      order: () => builder,
      limit(n: number) {
        limit = n;
        return builder;
      },
      single() {
        one = true;
        return builder;
      },
      maybeSingle() {
        one = true;
        return builder;
      },
      then(resolve: (reply: unknown) => unknown, reject: (e: unknown) => unknown) {
        return Promise.resolve()
          .then(() => {
            const matched = (tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
            change?.(matched);
            const rows = matched.slice(0, limit);
            return {
              data: head ? null : one ? (rows[0] ?? null) : rows,
              // Like PostgREST: no count unless the query asked for one.
              count: counted ? matched.length : null,
              error: null,
            };
          })
          .then(resolve, reject);
      },
    };
    for (const [name, test] of Object.entries(OPERATORS)) {
      builder[name] = (column: string, arg: unknown) => {
        filters.push((row) => test(row[column], arg as never));
        return builder;
      };
    }
    return builder;
  }

  return { from };
}
