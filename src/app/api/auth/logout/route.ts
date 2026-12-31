import { NextRequest, NextResponse } from "next/server";
import {
  AuthError,
  assertCsrfRequest,
  buildClearSessionCookieOptions,
  extractSessionToken,
  logoutSession,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    // 1. Validate CSRF Origin/Referer (cannot be bypassed by missing/malformed session cookie)
    assertCsrfRequest(req);

    // 2. Extract session token from cookie header (null when absent or malformed)
    const rawToken = extractSessionToken(req);

    // 3. Only attempt DB session invalidation when a syntactically valid token is present
    const clearCookieOptions = rawToken
      ? (await logoutSession(rawToken)).clearCookieOptions
      : buildClearSessionCookieOptions();

    // 4. Return safe JSON response and always clear session cookie
    const response = NextResponse.json({ success: true }, { status: 200 });
    response.cookies.set(clearCookieOptions.name, "", clearCookieOptions);

    return response;
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.status }
      );
    }

    console.error(
      "POST /api/auth/logout unexpected error:",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { success: false, error: "Logout failed." },
      { status: 500 }
    );
  }
}
