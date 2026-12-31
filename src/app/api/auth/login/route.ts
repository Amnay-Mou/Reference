import { NextRequest, NextResponse } from "next/server";
import {
  AuthError,
  assertCsrfRequest,
  loginWithPassword,
} from "@/lib/auth";
import {
  RateLimitExceededError,
  RateLimitServiceUnavailableError,
} from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    // 1. Validate Origin/Referer CSRF policy before parsing or authenticating
    assertCsrfRequest(req);

    // 2. Parse JSON safely
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    // 3. Validate expected input fields strictly as strings
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Email and password are required." },
        { status: 400 }
      );
    }

    const { email, password } = body as Record<string, unknown>;
    if (typeof email !== "string" || typeof password !== "string") {
      return NextResponse.json(
        { success: false, error: "Email and password must be strings." },
        { status: 400 }
      );
    }

    // 4. Authenticate via WP2.2 service
    const result = await loginWithPassword({
      email,
      password,
      socketIp: req.headers.get("x-real-ip"),
      xForwardedFor: req.headers.get("x-forwarded-for"),
      userAgent: req.headers.get("user-agent"),
      signal: req.signal,
    });

    // 5. Build safe JSON response without exposing token or hashes
    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: result.user.role,
          status: result.user.status,
        },
      },
      { status: 200 }
    );

    // 6. Set session cookie using WP2.2 cookie options
    response.cookies.set(
      result.cookieOptions.name,
      result.token,
      result.cookieOptions
    );

    return response;
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.status }
      );
    }

    if (err instanceof RateLimitExceededError) {
      return NextResponse.json(
        { success: false, error: err.message },
        {
          status: 429,
          headers: {
            "Retry-After": String(err.retryAfterSeconds),
          },
        }
      );
    }

    if (err instanceof RateLimitServiceUnavailableError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 503 }
      );
    }

    console.error(
      "POST /api/auth/login unexpected error:",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { success: false, error: "Authentication service error." },
      { status: 500 }
    );
  }
}
