import { NextResponse, type NextRequest } from "next/server";
import { canOpenPage } from "./lib/access";
import { userFromCookieHeader } from "./lib/auth";

export const config = {
  runtime: "nodejs",
  matcher: ["/submit/:path*", "/results/:path*", "/report/:path*", "/telemetry/:path*"],
};

export function middleware(req: NextRequest) {
  const user = userFromCookieHeader(req.headers.get("cookie"));
  if (!canOpenPage(user, req.nextUrl.pathname)) {
    const login = new URL("/login", req.url);
    // Standalone Next may supply its internal bind address instead of the browser's loopback host.
    const host = req.headers.get("host");
    if (host && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) login.host = host;
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}
