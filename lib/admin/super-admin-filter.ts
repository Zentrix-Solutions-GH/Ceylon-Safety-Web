type Filterable = { not(column: "user_id", operator: "in", value: string): unknown };

/**
 * Drops rows authored by super_admin accounts from a query with a `user_id`
 * column (admin panel design §4.5). Shared so the Today list, the sidebar badge
 * and the dashboard apply the same exclusion.
 */
export function excludeSuperAdmins<Q>(query: Q, saIds: string[]): Q {
  if (saIds.length === 0) return query;
  return (query as unknown as Filterable).not("user_id", "in", `(${saIds.join(",")})`) as Q;
}
