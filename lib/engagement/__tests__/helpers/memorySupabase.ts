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

/** Splits on the commas that are not inside brackets. */
const splitTop = (list: string) => list.split(/,(?![^(]*\))/).map((part) => part.trim());

/** `a.lt.1,and(a.eq.1,b.lt.2)`, one level deep. */
function orFilter(expression: string): (row: Row) => boolean {
  const condition = (part: string): ((row: Row) => boolean) => {
    const all = /^and\((.*)\)$/.exec(part);
    if (all) {
      const inner = splitTop(all[1]).map(condition);
      return (row) => inner.every((test) => test(row));
    }
    const [, column, operator, value] = /^(\w+)\.(\w+)\.(.*)$/.exec(part) ?? [];
    const test = OPERATORS[operator];
    if (!test) throw new Error(`memorySupabase: or(${part}) is not supported`);
    return (row) => test(row[column], value as never);
  };
  const any = splitTop(expression).map(condition);
  return (row) => any.some((test) => test(row));
}

/** Only the selected columns and embeds (`articles:article_id ( … )` reads row.articles). */
function project(row: Row, columns: string): Row {
  const names = splitTop(columns).map((part) => /^[\w*]+/.exec(part)?.[0] ?? "");
  if (names.includes("*")) return row;
  return Object.fromEntries(names.filter((name) => name in row).map((name) => [name, row[name]]));
}

export function memorySupabase(tables: Tables) {
  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let change: ((rows: Row[]) => void) | null = null;
    let head = false;
    let counted = false;
    let limit = Infinity;
    let one = false;
    let columns = "*";
    const orders: { column: string; sign: number }[] = [];

    const builder: Record<string, unknown> = {
      select(selected: string, options?: { head?: boolean; count?: "exact" }) {
        columns = selected;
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
      or(expression: string) {
        filters.push(orFilter(expression));
        return builder;
      },
      // Compares as text: timestamps in one test must share one format.
      order(column: string, options?: { ascending?: boolean }) {
        orders.push({ column, sign: options?.ascending === false ? -1 : 1 });
        return builder;
      },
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
            const sorted = [...matched].sort((a, b) => {
              const by = orders.find(({ column }) => String(a[column]) !== String(b[column]));
              return by ? (String(a[by.column]) < String(b[by.column]) ? -by.sign : by.sign) : 0;
            });
            const rows = sorted.slice(0, limit).map((row) => project(row, columns));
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
