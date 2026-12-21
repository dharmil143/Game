/**
 * The current visitor's session id, read from the cookie src/proxy.ts sets. Server components and server actions
 * call this; it is the only owner the game service (games.ts) is ever given.
 */
import { cookies } from "next/headers";
import { SESSION_COOKIE, isSessionId } from "./sessionId";

/** The session id, or null when the browser sends none (cookies blocked). */
export async function currentSession(): Promise<string | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return isSessionId(value) ? value : null;
}

/** The session id, for anything that reads or changes a game; refuses when there is none. */
export async function requireSession(): Promise<string> {
  const id = await currentSession();
  if (!id) throw new Error("Your browser is not keeping this site's cookie, so your games cannot be kept. Allow cookies for this site and reload.");
  return id;
}
