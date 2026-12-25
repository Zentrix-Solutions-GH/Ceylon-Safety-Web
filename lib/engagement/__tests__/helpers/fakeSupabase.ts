// Recording stand-in for the supabase-js query builder: every query is logged with its
// table, operation, select string and filters, so tests assert what was really asked.

export interface Query {
  table: string;
  op: "select" | "update" | "delete";
  select?: string;
  values?: Record<string, unknown>;
  /** Filters and modifiers in call order, e.g. ["eq", "status", "pending"]. */
  calls: unknown[][];
}

export interface Reply {
  data?: unknown;
  error?: { code: string; message: string } | null;
}

export function fakeSupabase(respond: (query: Query) => Reply) {
  const queries: Query[] = [];

  function from(table: string) {
    const query: Query = { table, op: "select", calls: [] };
    queries.push(query);

    const builder: Record<string, unknown> = {
      select(columns: string) {
        query.select = columns;
        return builder;
      },
      update(values: Record<string, unknown>) {
        query.op = "update";
        query.values = values;
        return builder;
      },
      delete() {
        query.op = "delete";
        return builder;
      },
      then(resolve: (r: Reply) => unknown, reject: (e: unknown) => unknown) {
        return Promise.resolve()
          .then(() => ({ data: null, error: null, ...respond(query) }))
          .then(resolve, reject);
      },
    };
    for (const method of ["eq", "in", "lte", "not", "or", "order", "limit", "single", "maybeSingle"]) {
      builder[method] = (...args: unknown[]) => {
        query.calls.push([method, ...args]);
        return builder;
      };
    }
    return builder;
  }

  return { client: { from }, queries };
}
