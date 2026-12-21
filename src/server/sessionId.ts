/**
 * The visitor's session: a random id (a UUID) in an httpOnly cookie, issued by src/proxy.ts on the first request.
 * There are no accounts. A session owns the games it starts (store.ts keeps them in its own folder), and nothing
 * else can see, play or delete them; clearing the cookie loses access to them for good.
 *
 * This module has no Next.js imports, so the proxy, the server and tests can all use it.
 */

export const SESSION_COOKIE = "veridia_session";

/** A year: the session lasts as long as the visitor keeps the cookie. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 365;

/** A UUID as `crypto.randomUUID` writes it (lower-case hex, 8-4-4-4-12). Session and save ids are both. */
export const isUuid = (id: string | undefined | null): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

/** Session ids are server-made UUIDs; anything else in the cookie is ignored and replaced. */
export const isSessionId = isUuid;
