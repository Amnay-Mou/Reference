import { NextRequest, NextResponse } from "next/server";
import {
  extractSessionTokenFromCookieHeader,
  sanitizeNextPath,
} from "@/lib/session-cookie";

const PUBLIC_PAGE_PATHS = new Set(["/login"]);
const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/recurring-invoices/process"];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Always allow Next.js internal static assets and favicon
  if (
    pathname.startsWith("/_next/static") ||
    pathname.startsWith("/_next/image") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Always allow public auth endpoints and CRON_SECRET-protected cron endpoint
  if (
    PUBLIC_PAGE_PATHS.has(pathname) ||
    PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return NextResponse.next();
  }

  const token = extractSessionTokenFromCookieHeader(req.headers.get("cookie"));

  // API and upload routes return JSON 401 when cookie is missing/malformed/duplicate
  if (pathname.startsWith("/api/") || pathname.startsWith("/uploads/")) {
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // Protected application pages redirect to /login?next=...
  if (!token) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    const safeNext = sanitizeNextPath(`${pathname}${search}`);
    loginUrl.search = safeNext !== "/" ? `?next=${encodeURIComponent(safeNext)}` : "";
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
