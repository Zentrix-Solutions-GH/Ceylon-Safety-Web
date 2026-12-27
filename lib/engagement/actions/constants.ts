import "server-only";

// Actor for audit rows written when nobody is known to be signed in (a refused
// requireStaff does not say who it refused). It stays empty: actor_id references
// profiles, so a made-up id fails the foreign key and the row is lost.
export const ANON_ACTOR = undefined;
