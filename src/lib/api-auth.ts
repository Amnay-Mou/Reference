import { NextRequest, NextResponse } from "next/server";
import {
  AuthError,
  type AuthContext,
  assertCsrfRequest,
  extractSessionToken,
  requireAuth,
} from "@/lib/auth";

export type ApiAuthResult =
  | { ok: true; ctx: AuthContext }
  | { ok: false; response: NextResponse };

/**
 * Enforces session authentication (and optional CSRF validation for browser
 * mutations) on Next.js App Router route handlers.
 */
export async function requireApiAuth(
  req: NextRequest | Request,
  options?: { csrf?: boolean }
): Promise<ApiAuthResult> {
  try {
    if (options?.csrf) {
      assertCsrfRequest(req);
    }
    const rawToken = extractSessionToken(req);
    const ctx = await requireAuth(rawToken);
    return { ok: true, ctx };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: err.message },
          { status: err.status }
        ),
      };
    }
    console.error(
      "API auth verification error:",
      err instanceof Error ? err.name : "UnknownError"
    );
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: "Authentication failed." },
        { status: 500 }
      ),
    };
  }
}
