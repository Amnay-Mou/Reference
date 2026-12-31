import crypto from "node:crypto";
import net from "node:net";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const RATE_LIMIT_MAX_IP_ATTEMPTS = 15;
export const RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS = 5;
export const RATE_LIMIT_RESERVED_TTL_MS = 30_000;
export const RATE_LIMIT_FAILED_TTL_MS = 15 * 60_000;
export const RATE_LIMIT_MAX_TX_ATTEMPTS = 5;
export const CONSERVATIVE_VERIFYING_RETRY_AFTER_SECONDS = 30;

const globalForRateLimit = globalThis as unknown as {
  __refrensProcessInstanceId?: string;
};

/**
 * Unique identifier for the current Node.js process instance, persisted on
 * globalThis so Next.js dev/HMR module reloads keep the same process identity.
 */
export const PROCESS_INSTANCE_ID: string =
  globalForRateLimit.__refrensProcessInstanceId ?? crypto.randomUUID();

globalForRateLimit.__refrensProcessInstanceId = PROCESS_INSTANCE_ID;

export type RateLimitScope = "ip" | "ip_email";

export class RateLimitExceededError extends Error {
  readonly scope: RateLimitScope;
  readonly retryAfterSeconds: number;

  constructor(scope: RateLimitScope, retryAfterSeconds: number, message?: string) {
    super(
      message ??
        "Too many login attempts. Please wait before trying again."
    );
    this.name = "RateLimitExceededError";
    this.scope = scope;
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export class RateLimitServiceUnavailableError extends Error {
  constructor(message = "Authentication rate-limit service is temporarily unavailable.") {
    super(message);
    this.name = "RateLimitServiceUnavailableError";
  }
}

export interface RateLimitDbOptions {
  db?: PrismaClient;
  now?: Date;
}

export interface ReserveAttemptInput {
  clientIp: string;
  email: string;
}

export interface ReservedAttempt {
  reservationId: string;
  ipKey: string;
  ipEmailKey: string;
  expiresAt: Date;
}

export interface ClientIpInput {
  socketIp?: string | null;
  xForwardedFor?: string | string[] | null;
}

export interface OrphanRecoveryResult {
  enabled: boolean;
  recoveredCount: number;
}

/**
 * Normalizes an email address deterministically without provider-specific stripping.
 */
export function normalizeRateLimitEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Builds the IP and IP+email rate-limit keys.
 */
export function buildRateLimitKeys(
  clientIp: string,
  email: string
): { ipKey: string; ipEmailKey: string; normalizedEmail: string } {
  const cleanIp = clientIp.trim() || "unknown";
  const normalizedEmail = normalizeRateLimitEmail(email);
  return {
    ipKey: `ip:${cleanIp}`,
    ipEmailKey: `ip_email:${cleanIp}:${normalizedEmail}`,
    normalizedEmail,
  };
}

function validateIpCandidate(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return net.isIP(trimmed) !== 0 ? trimmed : null;
}

/**
 * Resolves the client IP address.
 * Ignores X-Forwarded-For unless process.env.TRUST_PROXY === "true".
 */
export function resolveClientIp(input: ClientIpInput): string {
  const trustProxy = process.env.TRUST_PROXY === "true";

  if (trustProxy && input.xForwardedFor) {
    const headerVal = Array.isArray(input.xForwardedFor)
      ? input.xForwardedFor[0]
      : input.xForwardedFor;
    if (typeof headerVal === "string") {
      const leftmost = headerVal.split(",")[0];
      const validForwarded = validateIpCandidate(leftmost);
      if (validForwarded) {
        return validForwarded;
      }
    }
  }

  return validateIpCandidate(input.socketIp) ?? "unknown";
}

function isTransientDatabaseError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2034" || err.code === "P1008") {
      return true;
    }
  }
  if (err && typeof err === "object") {
    const maybeCode = (err as { code?: unknown }).code;
    if (maybeCode === "SQLITE_BUSY" || maybeCode === "P2034" || maybeCode === "P1008") {
      return true;
    }
  }
  if (err instanceof Error) {
    if (/SQLITE_BUSY|database is locked/i.test(err.message)) {
      return true;
    }
  }
  return false;
}

function jitterDelayMs(attempt: number): Promise<void> {
  const baseMs = 15 * attempt;
  const jitter = Math.floor(Math.random() * 25);
  return new Promise((resolve) => setTimeout(resolve, baseMs + jitter));
}

/**
 * Executes a transaction operation with bounded retries on transient SQLite contention.
 * Fails closed with RateLimitServiceUnavailableError after exhausting retries.
 */
async function withTransientRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastTransientErr: unknown = null;

  for (let attempt = 1; attempt <= RATE_LIMIT_MAX_TX_ATTEMPTS; attempt++) {
    try {
      return await operation();
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        throw err;
      }
      if (isTransientDatabaseError(err)) {
        lastTransientErr = err;
        if (attempt < RATE_LIMIT_MAX_TX_ATTEMPTS) {
          await jitterDelayMs(attempt);
          continue;
        }
        break;
      }
      throw err;
    }
  }

  throw new RateLimitServiceUnavailableError(
    lastTransientErr instanceof Error
      ? "Authentication rate-limit database contention exceeded retry limit."
      : "Authentication rate-limit service is temporarily unavailable."
  );
}

/**
 * Transaction 1: Atomically reserves a login attempt before scrypt verification.
 * Uses Insert-First + Count-Verify inside Prisma's SQLite transaction so SQLite
 * acquires its write lock before reading active counts.
 */
export async function reserveLoginAttempt(
  input: ReserveAttemptInput,
  options?: RateLimitDbOptions & { processInstanceId?: string }
): Promise<ReservedAttempt> {
  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const processInstanceId = options?.processInstanceId ?? PROCESS_INSTANCE_ID;
  const { ipKey, ipEmailKey } = buildRateLimitKeys(input.clientIp, input.email);
  const reservedExpiresAt = new Date(now.getTime() + RATE_LIMIT_RESERVED_TTL_MS);

  return withTransientRetry(() =>
    db.$transaction(async (tx) => {
      // 1. Insert first to obtain SQLite's write lock before evaluating limits
      const created = await tx.loginAttemptReservation.create({
        data: {
          ipKey,
          ipEmailKey,
          state: "RESERVED",
          processInstanceId,
          expiresAt: reservedExpiresAt,
        },
      });

      // 2. Clean expired RESERVED and FAILED rows only (never delete VERIFYING)
      await tx.loginAttemptReservation.deleteMany({
        where: {
          OR: [
            { state: "RESERVED", expiresAt: { lte: now } },
            { state: "FAILED", expiresAt: { lte: now } },
          ],
        },
      });

      // 3. Count active attempts (RESERVED + VERIFYING always; FAILED if unexpired)
      const activeWhere: Prisma.LoginAttemptReservationWhereInput = {
        OR: [
          { state: "RESERVED" },
          { state: "VERIFYING" },
          { state: "FAILED", expiresAt: { gt: now } },
        ],
      };

      const [ipCount, ipEmailCount] = await Promise.all([
        tx.loginAttemptReservation.count({
          where: { ipKey, ...activeWhere },
        }),
        tx.loginAttemptReservation.count({
          where: { ipEmailKey, ...activeWhere },
        }),
      ]);

      // 4. Enforce bounds; throwing rolls back the newly inserted row atomically
      if (
        ipEmailCount > RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS ||
        ipCount > RATE_LIMIT_MAX_IP_ATTEMPTS
      ) {
        const exceededScope: RateLimitScope =
          ipEmailCount > RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS ? "ip_email" : "ip";
        const keyFilter =
          exceededScope === "ip_email" ? { ipEmailKey } : { ipKey };

        const earliestExpirable = await tx.loginAttemptReservation.findFirst({
          where: {
            ...keyFilter,
            id: { not: created.id },
            OR: [
              { state: "FAILED", expiresAt: { gt: now } },
              { state: "RESERVED", expiresAt: { gt: now } },
            ],
          },
          orderBy: { expiresAt: "asc" },
          select: { expiresAt: true },
        });

        const retryAfterSeconds = earliestExpirable
          ? Math.max(1, Math.ceil((earliestExpirable.expiresAt.getTime() - now.getTime()) / 1000))
          : CONSERVATIVE_VERIFYING_RETRY_AFTER_SECONDS;

        throw new RateLimitExceededError(exceededScope, retryAfterSeconds);
      }

      return {
        reservationId: created.id,
        ipKey,
        ipEmailKey,
        expiresAt: created.expiresAt,
      };
    })
  );
}

/**
 * Atomically transitions an unexpired RESERVED reservation to VERIFYING.
 * Returns true only if exactly one row was updated.
 */
export async function transitionReservationToVerifying(
  reservationId: string,
  options?: RateLimitDbOptions & { processInstanceId?: string }
): Promise<boolean> {
  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const processInstanceId = options?.processInstanceId ?? PROCESS_INSTANCE_ID;

  const result = await db.loginAttemptReservation.updateMany({
    where: {
      id: reservationId,
      state: "RESERVED",
      expiresAt: { gt: now },
    },
    data: {
      state: "VERIFYING",
      processInstanceId,
    },
  });

  return result.count === 1;
}

/**
 * Releases a queued RESERVED reservation (e.g., on semaphore queue timeout or disconnect).
 * Never deletes VERIFYING or FAILED rows.
 */
export async function releaseQueuedReservation(
  reservationId: string,
  options?: Pick<RateLimitDbOptions, "db">
): Promise<boolean> {
  const db = options?.db ?? prisma;
  const result = await db.loginAttemptReservation.deleteMany({
    where: {
      id: reservationId,
      state: "RESERVED",
    },
  });
  return result.count === 1;
}

/**
 * Converts a VERIFYING reservation to FAILED with a 15-minute expiry window.
 */
export async function markReservationFailed(
  reservationId: string,
  options?: RateLimitDbOptions
): Promise<boolean> {
  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const failedExpiresAt = new Date(now.getTime() + RATE_LIMIT_FAILED_TTL_MS);

  const result = await db.loginAttemptReservation.updateMany({
    where: {
      id: reservationId,
      state: "VERIFYING",
    },
    data: {
      state: "FAILED",
      expiresAt: failedExpiresAt,
      processInstanceId: null,
    },
  });

  return result.count === 1;
}

/**
 * Transaction-composable consumption of a VERIFYING reservation on successful login.
 * Must be executed inside the caller's Prisma transaction alongside Session creation.
 */
export async function consumeVerifyingReservationInTx(
  tx: Prisma.TransactionClient,
  reservationId: string
): Promise<boolean> {
  const result = await tx.loginAttemptReservation.deleteMany({
    where: {
      id: reservationId,
      state: "VERIFYING",
    },
  });
  return result.count === 1;
}

/**
 * Releases a VERIFYING reservation after scrypt settles when no session should be created
 * (e.g., client disconnected prior to session creation).
 */
export async function releaseVerifyingReservation(
  reservationId: string,
  options?: Pick<RateLimitDbOptions, "db">
): Promise<boolean> {
  const db = options?.db ?? prisma;
  const result = await db.loginAttemptReservation.deleteMany({
    where: {
      id: reservationId,
      state: "VERIFYING",
    },
  });
  return result.count === 1;
}

/**
 * Explicitly callable startup recovery for orphaned VERIFYING reservations.
 * Strictly disabled unless SINGLE_INSTANCE_MODE === "true".
 * Converts foreign/null-process VERIFYING rows to FAILED (15m TTL) without deleting them.
 */
export async function recoverOrphanedVerifyingReservations(
  options?: RateLimitDbOptions & { processInstanceId?: string }
): Promise<OrphanRecoveryResult> {
  if (process.env.SINGLE_INSTANCE_MODE !== "true") {
    return { enabled: false, recoveredCount: 0 };
  }

  const db = options?.db ?? prisma;
  const now = options?.now ?? new Date();
  const currentProcessId = options?.processInstanceId ?? PROCESS_INSTANCE_ID;
  const failedExpiresAt = new Date(now.getTime() + RATE_LIMIT_FAILED_TTL_MS);

  const result = await db.loginAttemptReservation.updateMany({
    where: {
      state: "VERIFYING",
      OR: [
        { processInstanceId: null },
        { processInstanceId: { not: currentProcessId } },
      ],
    },
    data: {
      state: "FAILED",
      expiresAt: failedExpiresAt,
      processInstanceId: null,
    },
  });

  return { enabled: true, recoveredCount: result.count };
}
