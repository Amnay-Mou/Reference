export const SESSION_COOKIE_NAME = "refrens_session" as const;
const SESSION_TOKEN_COOKIE_VALUE_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Extracts the raw `refrens_session` token from a `Cookie` header string.
 * Accepts only a single occurrence of exactly 64 hexadecimal characters.
 * Rejects duplicates, empty values, percent-encoded values, and malformed headers.
 * Pure Edge-compatible implementation with zero Node or Prisma dependencies.
 */
export function extractSessionTokenFromCookieHeader(
  cookieHeader: string | null | undefined
): string | null {
  if (typeof cookieHeader !== "string" || cookieHeader.trim().length === 0) {
    return null;
  }

  const pairs = cookieHeader.split(";");
  let matchedToken: string | null = null;
  let matchCount = 0;

  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = pair.slice(0, eqIndex).trim();
    if (name !== SESSION_COOKIE_NAME) {
      continue;
    }
    matchCount++;
    if (matchCount > 1) {
      return null; // Reject duplicate refrens_session cookies
    }
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!rawValue || !SESSION_TOKEN_COOKIE_VALUE_REGEX.test(rawValue)) {
      return null;
    }
    matchedToken = rawValue;
  }

  return matchCount === 1 ? matchedToken : null;
}

/**
 * Extracts the raw `refrens_session` token from a Request or Headers object.
 */
export function extractSessionToken(
  requestOrHeaders: { headers: Headers } | Headers | null | undefined
): string | null {
  if (!requestOrHeaders) {
    return null;
  }
  const headers =
    requestOrHeaders instanceof Headers
      ? requestOrHeaders
      : requestOrHeaders.headers;
  return extractSessionTokenFromCookieHeader(headers.get("cookie"));
}

/**
 * Validates and normalizes an internal redirect target (`next` query parameter).
 * Rejects external URLs, protocol-relative URLs, backslashes, control chars,
 * and `/login` self-redirect loops. Falls back to `/`.
 */
export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (typeof rawNext !== "string") {
    return "/";
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "/";
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return "/";
    }
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
}
