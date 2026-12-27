/** An unsigned access token carrying the given claims, shaped like Supabase's. */
export function fakeAccessToken(claims: Record<string, unknown>): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}.signature`;
}

/**
 * What auth.getSession() returns next to a mocked auth.getUser(). `amr` lives
 * only in the token, so tests must put it here for the code to see it.
 */
export function fakeSession(user: { id: string; amr?: unknown } | null) {
  return {
    data: { session: user && { access_token: fakeAccessToken({ sub: user.id, amr: user.amr }) } },
    error: null,
  };
}
