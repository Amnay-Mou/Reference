import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  MAX_PASSWORD_BYTES,
  PasswordError,
  type ScryptLimiter,
  hashPassword,
  validatePasswordInput,
  verifyPassword,
} from "@/lib/password";
import {
  consumeVerifyingReservationInTx,
  markReservationFailed,
  normalizeRateLimitEmail,
  releaseQueuedReservation,
  releaseVerifyingReservation,
  reserveLoginAttempt,
  resolveClientIp,
  transitionReservationToVerifying,
} from "@/lib/rate-limit";
import { authScryptLimiter } from "@/lib/scrypt-limiter";

import {
  SESSION_COOKIE_NAME,
  extractSessionToken,
  extractSessionTokenFromCookieHeader,
} from "@/lib/session-cookie";

export {
  SESSION_COOKIE_NAME,
  extractSessionToken,
  extractSessionTokenFromCookieHeader,
};
export const SESSION_TOKEN_BYTES = 32;
export const SESSION_ABSOLUTE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const SESSION_IDLE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const SESSION_REFRESH_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes
export const MIN_REGISTRATION_PASSWORD_LENGTH = 12;
export const MAX_NAME_LENGTH = 120;
export const MAX_EMAIL_LENGTH = 254;

export const USER_ROLES = {
  ADMIN: "ADMIN",
  MEMBER: "MEMBER",
} as const;

export const USER_STATUSES = {
  PENDING: "Pending",
  ACTIVE: "Active",
  CANCELLED: "Cancelled",
} as const;

/**
 * Valid v1$scrypt$32768$8$3 hash used for dummy verification when an email is
 * unknown, avoiding expensive scrypt execution at module import time.
 */
const DUMMY_PASSWORD_HASH = `v1$scrypt$32768$8$3$${"0".repeat(32)}$${"0".repeat(128)}`;
const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AuthErrorCode =
  | "INVALID_INPUT"
  | "EMAIL_ALREADY_EXISTS"
  | "INVALID_CREDENTIALS"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_STATE_TRANSITION"
  | "REQUEST_ABORTED"
  | "SERVICE_UNAVAILABLE"
  | "CSRF_FAILED";

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status: number;

  constructor(code: AuthErrorCode, message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

export interface AuthDbOptions {
  db?: PrismaClient;
  now?: Date;
  limiter?: ScryptLimiter;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthenticatedSession {
  id: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  expiresAt: Date;
}

export interface AuthContext {
  user: AuthenticatedUser;
  session: AuthenticatedSession;
}

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
  socketIp?: string | null;
  xForwardedFor?: string | string[] | null;
  userAgent?: string | null;
  signal?: AbortSignal;
}

export interface LoginResult {
  token: string;
  user: AuthenticatedUser;
  session: AuthenticatedSession;
  cookieOptions: SessionCookieOptions;
}

export interface SessionCookieOptions {
  name: typeof SESSION_COOKIE_NAME;
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  expires?: Date;
  maxAge?: number;
}

function toAuthenticatedUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function toAuthenticatedSession(session: {
  id: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  expiresAt: Date;
}): AuthenticatedSession {
  return {
    id: session.id,
    userId: session.userId,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    idleExpiresAt: session.idleExpiresAt,
    expiresAt: session.expiresAt,
  };
}

/**
 * Generates a 32-byte cryptographically random opaque session token.
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(SESSION_TOKEN_BYTES).toString("hex");
}

/**
 * Computes the SHA-256 hex digest of a raw session token for database storage.
 */
export function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Builds secure cookie attributes for setting the session cookie.
 */
export function buildSessionCookieOptions(expiresAt?: Date): SessionCookieOptions {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

/**
 * Builds secure cookie attributes for clearing the session cookie on logout.
 */
export function buildClearSessionCookieOptions(): SessionCookieOptions {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  };
}

function normalizeAndValidateRegistrationInput(input: RegisterUserInput): {
  name: string;
  email: string;
  password: string;
} {
  if (!input || typeof input !== "object") {
    throw new AuthError("INVALID_INPUT", "Registration payload is required.", 400);
  }

  if (typeof input.name !== "string") {
    throw new AuthError("INVALID_INPUT", "Name is required.", 400);
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new AuthError(
      "INVALID_INPUT",
      `Name must be between 1 and ${MAX_NAME_LENGTH} characters.`,
      400
    );
  }

  if (typeof input.email !== "string") {
    throw new AuthError("INVALID_INPUT", "Email is required.", 400);
  }
  const email = normalizeRateLimitEmail(input.email);
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH || !EMAIL_FORMAT_REGEX.test(email)) {
    throw new AuthError("INVALID_INPUT", "A valid email address is required.", 400);
  }

  try {
    validatePasswordInput(input.password);
  } catch (err) {
    if (err instanceof PasswordError) {
      throw new AuthError("INVALID_INPUT", err.message, 400);
    }
    throw err;
  }

  if (input.password.length < MIN_REGISTRATION_PASSWORD_LENGTH) {
    throw new AuthError(
      "INVALID_INPUT",
      `Password must be at least ${MIN_REGISTRATION_PASSWORD_LENGTH} characters.`,
      400
    );
  }

  return { name, email, password: input.password };
}

/**
 * Public account registration.
 * Always creates accounts with role = MEMBER and status = Pending, and never
 * creates an authenticated session automatically.
 */
export async function registerUser(
  input: RegisterUserInput,
  options?: AuthDbOptions
): Promise<AuthenticatedUser> {
  const db = options?.db ?? prisma;
  const limiter = options?.limiter ?? authScryptLimiter;
  const { name, email, password } = normalizeAndValidateRegistrationInput(input);

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    throw new AuthError(
      "EMAIL_ALREADY_EXISTS",
      "An account with this email already exists.",
      409
    );
  }

  const passwordHash = await hashPassword(password, { limiter });

  try {
    const created = await db.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: USER_ROLES.MEMBER,
        status: USER_STATUSES.PENDING,
      },
    });
    return toAuthenticatedUser(created);
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      (err as { code?: unknown }).code === "P2002"
    ) {
      throw new AuthError(
        "EMAIL_ALREADY_EXISTS",
        "An account with this email already exists.",
        409
      );
    }
    throw err;
  }
}

/**
 * Authenticates a user with email + password using rate-limit reservations and
 * the shared scrypt concurrency limiter.
 */
export async function loginWithPassword(
  input: LoginInput,
  options?: AuthDbOptions
): Promise<LoginResult> {
  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const limiter = options?.limiter ?? authScryptLimiter;

  if (
    !input ||
    typeof input.email !== "string" ||
    typeof input.password !== "string" ||
    input.email.trim().length === 0 ||
    input.password.length === 0
  ) {
    throw new AuthError("INVALID_INPUT", "Email and password are required.", 400);
  }

  const normalizedEmail = normalizeRateLimitEmail(input.email);
  const clientIp = resolveClientIp({
    socketIp: input.socketIp,
    xForwardedFor: input.xForwardedFor,
  });

  if (Buffer.byteLength(input.password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const reservation = await reserveLoginAttempt(
    { clientIp, email: normalizedEmail },
    { db, now }
  );

  let transitionedToVerifying = false;
  let reservationFinalized = false;

  try {
    const verificationOutcome = await limiter.run(async () => {
      if (input.signal?.aborted) {
        await releaseQueuedReservation(reservation.reservationId, { db }).catch(() => {});
        reservationFinalized = true;
        throw new AuthError("REQUEST_ABORTED", "Login request was aborted.", 499);
      }

      const transitioned = await transitionReservationToVerifying(
        reservation.reservationId,
        { db, now }
      );
      if (!transitioned) {
        throw new AuthError(
          "SERVICE_UNAVAILABLE",
          "Login verification lease expired before execution. Please try again.",
          503
        );
      }
      transitionedToVerifying = true;

      const user = await db.user.findUnique({ where: { email: normalizedEmail } });
      const targetHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
      const passwordMatches = await verifyPassword(input.password, targetHash);

      return { user, passwordMatches };
    });

    const { user, passwordMatches } = verificationOutcome;
    const isActiveUser =
      user !== null &&
      user.status === USER_STATUSES.ACTIVE &&
      passwordMatches;

    if (!isActiveUser) {
      await markReservationFailed(reservation.reservationId, { db, now });
      reservationFinalized = true;
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
    }

    if (input.signal?.aborted) {
      await releaseVerifyingReservation(reservation.reservationId, { db });
      reservationFinalized = true;
      throw new AuthError("REQUEST_ABORTED", "Login request was aborted.", 499);
    }

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS);
    const idleExpiresAt = new Date(now.getTime() + SESSION_IDLE_TTL_MS);
    const userAgent =
      typeof input.userAgent === "string" && input.userAgent.trim().length > 0
        ? input.userAgent.trim().slice(0, 512)
        : null;

    const txResult = await db.$transaction(async (tx) => {
      const consumed = await consumeVerifyingReservationInTx(tx, reservation.reservationId);
      if (!consumed) {
        throw new AuthError(
          "SERVICE_UNAVAILABLE",
          "Login reservation could not be finalized.",
          503
        );
      }

      const session = await tx.session.create({
        data: {
          tokenHash,
          userId: user.id,
          ipAddress: clientIp === "unknown" ? null : clientIp,
          userAgent,
          createdAt: now,
          lastSeenAt: now,
          idleExpiresAt,
          expiresAt,
        },
      });

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });

      await tx.session.deleteMany({
        where: {
          OR: [{ expiresAt: { lt: now } }, { idleExpiresAt: { lt: now } }],
        },
      });

      return { session, user: updatedUser };
    });

    reservationFinalized = true;

    return {
      token: rawToken,
      user: toAuthenticatedUser(txResult.user),
      session: toAuthenticatedSession(txResult.session),
      cookieOptions: buildSessionCookieOptions(txResult.session.expiresAt),
    };
  } catch (err) {
    if (!reservationFinalized) {
      if (transitionedToVerifying) {
        await releaseVerifyingReservation(reservation.reservationId, { db }).catch(() => {});
      } else {
        await releaseQueuedReservation(reservation.reservationId, { db }).catch(() => {});
      }
    }
    throw err;
  }
}

/**
 * Validates an opaque session token, enforces absolute and idle expiration,
 * verifies user status === "Active", and performs sliding 15-minute idle refresh.
 */
export async function requireAuth(
  rawToken: string | null | undefined,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthContext> {
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    throw new AuthError("UNAUTHENTICATED", "Authentication required.", 401);
  }

  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const tokenHash = hashSessionToken(rawToken);

  const session = await db.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session) {
    throw new AuthError("UNAUTHENTICATED", "Authentication required.", 401);
  }

  const isExpired =
    session.expiresAt.getTime() <= now.getTime() ||
    session.idleExpiresAt.getTime() <= now.getTime();

  if (isExpired || !session.user || session.user.status !== USER_STATUSES.ACTIVE) {
    await db.session.deleteMany({ where: { id: session.id } }).catch(() => {});
    throw new AuthError("UNAUTHENTICATED", "Authentication required.", 401);
  }

  let currentSession = session;
  const elapsedSinceLastSeen = now.getTime() - session.lastSeenAt.getTime();

  if (elapsedSinceLastSeen >= SESSION_REFRESH_THRESHOLD_MS) {
    const newIdleExpiresAt = new Date(
      Math.min(session.expiresAt.getTime(), now.getTime() + SESSION_IDLE_TTL_MS)
    );
    const updated = await db.session.updateMany({
      where: {
        id: session.id,
        lastSeenAt: { lt: now },
      },
      data: {
        lastSeenAt: now,
        idleExpiresAt: newIdleExpiresAt,
      },
    });

    const latest = await db.session.findUnique({
      where: { id: session.id },
      include: { user: true },
    });

    if (
      !latest ||
      latest.expiresAt.getTime() <= now.getTime() ||
      latest.idleExpiresAt.getTime() <= now.getTime() ||
      !latest.user ||
      latest.user.status !== USER_STATUSES.ACTIVE
    ) {
      throw new AuthError("UNAUTHENTICATED", "Authentication required.", 401);
    }

    if (updated.count === 1 || latest.lastSeenAt.getTime() >= now.getTime()) {
      currentSession = latest;
    }
  }

  return {
    user: toAuthenticatedUser(currentSession.user),
    session: toAuthenticatedSession(currentSession),
  };
}

/**
 * Convenience helper that returns the current authenticated user or null when
 * unauthenticated/expired/inactive.
 */
export async function getCurrentUser(
  rawToken: string | null | undefined,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthenticatedUser | null> {
  try {
    const ctx = await requireAuth(rawToken, options);
    return ctx.user;
  } catch (err) {
    if (err instanceof AuthError && err.code === "UNAUTHENTICATED") {
      return null;
    }
    throw err;
  }
}

/**
 * Enforces administrator authorization strictly by validating a raw session
 * token against the database via requireAuth().
 */
export async function requireAdmin(
  rawToken: string | null | undefined,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthContext> {
  const ctx = await requireAuth(rawToken, options);

  if (ctx.user.role !== USER_ROLES.ADMIN || ctx.user.status !== USER_STATUSES.ACTIVE) {
    throw new AuthError("FORBIDDEN", "Administrator access required.", 403);
  }

  return ctx;
}

/**
 * Revokes the session matching the given raw token and lazily cleans up expired rows.
 */
export async function logoutSession(
  rawToken: string | null | undefined,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<{ revoked: boolean; clearCookieOptions: SessionCookieOptions }> {
  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  let revoked = false;

  if (typeof rawToken === "string" && rawToken.trim().length > 0) {
    const tokenHash = hashSessionToken(rawToken);
    const result = await db.session.deleteMany({ where: { tokenHash } });
    revoked = result.count > 0;
  }

  await db.session
    .deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { idleExpiresAt: { lt: now } }],
      },
    })
    .catch(() => {});

  return {
    revoked,
    clearCookieOptions: buildClearSessionCookieOptions(),
  };
}

async function decideRegistrationStatus(
  adminToken: string | null | undefined,
  targetUserId: string,
  nextStatus: typeof USER_STATUSES.ACTIVE | typeof USER_STATUSES.CANCELLED,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthenticatedUser> {
  const adminCtx = await requireAdmin(adminToken, options);
  const db = options?.db ?? prisma;

  if (typeof targetUserId !== "string" || targetUserId.trim().length === 0) {
    throw new AuthError("INVALID_INPUT", "Target user ID is required.", 400);
  }

  if (adminCtx.user.id === targetUserId) {
    throw new AuthError(
      "FORBIDDEN",
      "Administrators cannot approve or cancel their own account.",
      403
    );
  }

  const updatedCount = await db.user.updateMany({
    where: {
      id: targetUserId,
      role: USER_ROLES.MEMBER,
      status: USER_STATUSES.PENDING,
    },
    data: { status: nextStatus },
  });

  if (updatedCount.count !== 1) {
    const target = await db.user.findUnique({ where: { id: targetUserId } });
    if (!target) {
      throw new AuthError("NOT_FOUND", "Registration record not found.", 404);
    }
    throw new AuthError(
      "INVALID_STATE_TRANSITION",
      `Cannot transition registration from status '${target.status}' to '${nextStatus}'.`,
      409
    );
  }

  const updatedUser = await db.user.findUnique({ where: { id: targetUserId } });
  if (!updatedUser) {
    throw new AuthError("NOT_FOUND", "Registration record not found.", 404);
  }

  return toAuthenticatedUser(updatedUser);
}

/**
 * Administrator action: accepts a Pending MEMBER registration (Pending -> Active).
 */
export async function acceptRegistration(
  adminToken: string | null | undefined,
  targetUserId: string,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthenticatedUser> {
  return decideRegistrationStatus(
    adminToken,
    targetUserId,
    USER_STATUSES.ACTIVE,
    options
  );
}

/**
 * Administrator action: cancels a Pending MEMBER registration (Pending -> Cancelled).
 * Preserves the registration record and never deletes it.
 */
export async function cancelRegistration(
  adminToken: string | null | undefined,
  targetUserId: string,
  options?: Pick<AuthDbOptions, "db" | "now">
): Promise<AuthenticatedUser> {
  return decideRegistrationStatus(
    adminToken,
    targetUserId,
    USER_STATUSES.CANCELLED,
    options
  );
}

/* Cookie extraction helpers are implemented in @/lib/session-cookie and re-exported above. */

export interface CsrfValidationOptions {
  appBaseUrl?: string | null;
  allowedOrigins?: string | null;
}

export interface CsrfRequestInput {
  method?: string | null;
  origin?: string | null;
  referer?: string | null;
}

export type CsrfValidationResult =
  | { valid: true; origin: string }
  | { valid: false; reason: string };

function normalizeStrictOrigin(rawUrlOrOrigin: string | null | undefined): string | null {
  if (typeof rawUrlOrOrigin !== "string") {
    return null;
  }
  const trimmed = rawUrlOrOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (!parsed.origin || parsed.origin === "null") {
    return null;
  }
  return parsed.origin;
}

function resolveTrustedOrigins(options?: CsrfValidationOptions): Set<string> | null {
  const appBaseUrl =
    options && "appBaseUrl" in options ? options.appBaseUrl : process.env.APP_BASE_URL;
  const allowedOrigins =
    options && "allowedOrigins" in options
      ? options.allowedOrigins
      : process.env.ALLOWED_ORIGINS;

  const trusted = new Set<string>();

  if (typeof appBaseUrl === "string" && appBaseUrl.trim().length > 0) {
    const normalized = normalizeStrictOrigin(appBaseUrl);
    if (!normalized) {
      return null; // Fail closed on malformed APP_BASE_URL
    }
    trusted.add(normalized);
  }

  if (typeof allowedOrigins === "string" && allowedOrigins.trim().length > 0) {
    const entries = allowedOrigins.split(",");
    for (const entry of entries) {
      const trimmed = entry.trim();
      if (!trimmed) {
        return null; // Fail closed on malformed list
      }
      const normalized = normalizeStrictOrigin(trimmed);
      if (!normalized) {
        return null; // Fail closed on malformed ALLOWED_ORIGINS entry
      }
      trusted.add(normalized);
    }
  }

  if (trusted.size === 0) {
    return null; // Fail closed when no trusted origins are configured
  }

  return trusted;
}

/**
 * Validates browser state-changing requests against configured trusted origins
 * (`APP_BASE_URL` and `ALLOWED_ORIGINS`). Never trusts `Host` or `X-Forwarded-Host`.
 * Evaluates `Origin` authoritatively when present; falls back to `Referer` only when
 * `Origin` is absent. Fails closed on missing, `"null"`, malformed, or untrusted values.
 */
export function verifyCsrfRequest(
  requestOrInput: { method?: string | null; headers: Headers } | CsrfRequestInput,
  options?: CsrfValidationOptions
): CsrfValidationResult {
  const trustedOrigins = resolveTrustedOrigins(options);
  if (!trustedOrigins) {
    return { valid: false, reason: "Trusted origin configuration is missing or invalid." };
  }

  const originHeader =
    "headers" in requestOrInput
      ? requestOrInput.headers.get("origin")
      : requestOrInput.origin;
  const refererHeader =
    "headers" in requestOrInput
      ? requestOrInput.headers.get("referer")
      : requestOrInput.referer;

  if (originHeader !== null && originHeader !== undefined) {
    const normalizedOrigin = normalizeStrictOrigin(originHeader);
    if (!normalizedOrigin || !trustedOrigins.has(normalizedOrigin)) {
      return { valid: false, reason: "Untrusted or malformed Origin header." };
    }
    return { valid: true, origin: normalizedOrigin };
  }

  if (refererHeader !== null && refererHeader !== undefined) {
    const normalizedRefererOrigin = normalizeStrictOrigin(refererHeader);
    if (!normalizedRefererOrigin || !trustedOrigins.has(normalizedRefererOrigin)) {
      return { valid: false, reason: "Untrusted or malformed Referer header." };
    }
    return { valid: true, origin: normalizedRefererOrigin };
  }

  return { valid: false, reason: "Missing Origin and Referer headers." };
}

/**
 * Asserts CSRF validity for a request and throws `AuthError("CSRF_FAILED", ..., 403)`
 * on rejection.
 */
export function assertCsrfRequest(
  requestOrInput: { method?: string | null; headers: Headers } | CsrfRequestInput,
  options?: CsrfValidationOptions
): string {
  const result = verifyCsrfRequest(requestOrInput, options);
  if (!result.valid) {
    throw new AuthError("CSRF_FAILED", "Cross-site request rejected.", 403);
  }
  return result.origin;
}
