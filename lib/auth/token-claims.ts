import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountStatusClaim, UserRoleClaim } from "@/types/auth";

export type TokenClaims = UserRoleClaim & AccountStatusClaim;

/**
 * The role and status that custom_access_token_hook adds to the access token
 * (auth design §7). They exist only in the token: auth.getUser() returns the
 * auth.users row, whose app_metadata never carries them.
 *
 * Call this only after auth.getUser() succeeded on the same client. That call
 * has the auth server verify this token, so decoding it here is safe; `userId`
 * must be the id it returned. Never throws: without a readable token there is
 * no role, so callers deny.
 */
export async function readTokenClaims(
  supabase: { auth: Pick<SupabaseClient["auth"], "getSession"> },
  userId: string
): Promise<TokenClaims> {
  try {
    const { data } = await supabase.auth.getSession();
    const payload = data.session?.access_token.split(".")[1];
    if (!payload) return {};

    const binary = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as TokenClaims & { sub?: string };
    if (claims.sub !== userId) return {};

    return {
      ...(claims.user_role ? { user_role: claims.user_role } : {}),
      ...(claims.account_status ? { account_status: claims.account_status } : {}),
    };
  } catch {
    return {};
  }
}
