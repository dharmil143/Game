/**
 * Gives every visitor a session on their first request (src/server/sessionId.ts): a random id in an httpOnly,
 * SameSite=Lax cookie, Secure when the site is served over HTTPS. Behind a proxy that ends TLS, HTTPS is read from
 * x-forwarded-proto, which is only trustworthy when that proxy overwrites the header; VERIDIA_SECURE_COOKIE=1 marks
 * the cookie Secure regardless (README, "Hosting it"). The new id is also put on the request itself, so
 * the page rendered for that first request already belongs to the session.
 */
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, isSessionId } from "./server/sessionId";

export function proxy(request: NextRequest) {
  if (isSessionId(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const id = crypto.randomUUID();
  request.cookies.set(SESSION_COOKIE, id);
  const response = NextResponse.next({ request: { headers: request.headers } });
  const https =
    process.env.VERIDIA_SECURE_COOKIE === "1" || request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  response.cookies.set({ name: SESSION_COOKIE, value: id, httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: SESSION_MAX_AGE });
  return response;
}

export const config = {
  // Pages and server actions; not the build's static files or images.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
