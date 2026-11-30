import crypto from "crypto";

/**
 * Constant-time bearer token verification for external cron requests.
 * Never logs or exposes the supplied token or expected CRON_SECRET.
 */
export function verifyCronAuthorization(
  authHeader: string | null,
  expectedSecret: string | undefined = process.env.CRON_SECRET
): { authorized: boolean; status: number; error?: string } {
  const secret = (expectedSecret || "").trim();
  if (!secret) {
    return {
      authorized: false,
      status: 503,
      error: "Scheduled processing is not configured on the server.",
    };
  }

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Missing Bearer token.",
    };
  }

  const provided = authHeader.slice("Bearer ".length).trim();
  if (!provided) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Empty Bearer token.",
    };
  }

  const expectedBuf = Buffer.from(secret, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Invalid credentials.",
    };
  }

  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Invalid credentials.",
    };
  }

  return { authorized: true, status: 200 };
}
