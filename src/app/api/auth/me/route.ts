import { NextRequest, NextResponse } from "next/server";
import {
  AuthError,
  extractSessionToken,
  requireAuth,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    // 1. Extract raw session token
    const rawToken = extractSessionToken(req);

    // 2. Validate session against database
    const { user } = await requireAuth(rawToken);

    // 3. Return minimal safe user representation
    return NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: err.status }
      );
    }

    console.error(
      "GET /api/auth/me unexpected error:",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { success: false, error: "Failed to verify session." },
      { status: 500 }
    );
  }
}
