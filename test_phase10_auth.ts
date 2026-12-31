import { execSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  AuthError,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_THRESHOLD_MS,
  USER_ROLES,
  USER_STATUSES,
  acceptRegistration,
  cancelRegistration,
  getCurrentUser,
  hashSessionToken,
  loginWithPassword,
  logoutSession,
  registerUser,
  requireAdmin,
  requireAuth,
} from "./src/lib/auth";
import { hashPassword, type ScryptLimiter } from "./src/lib/password";
import { RateLimitExceededError } from "./src/lib/rate-limit";
import { ScryptLimiterError, createScryptLimiter } from "./src/lib/scrypt-limiter";

const DEV_DB_PATH = "prisma/dev.db";

function getDevDbStats(): { size: number; sha256: string } {
  const buf = fs.readFileSync(DEV_DB_PATH);
  return {
    size: buf.length,
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
  };
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runTests() {
  let passed = 0;
  function pass(label: string) {
    passed++;
    console.log(`  [PASS ${passed}] ${label}`);
  }

  console.log("===============================================================================");
  console.log("PHASE 10 WP2.2.3.5-R1: CORE AUTHENTICATION, REGISTRATION & SESSION TESTS");
  console.log("===============================================================================\n");

  const baselineDev = getDevDbStats();
  console.log(`Baseline prisma/dev.db size: ${baselineDev.size} bytes, SHA256: ${baselineDev.sha256}`);

  let tempDir: string | null = null;
  let cleanupDb: PrismaClient | null = null;
  let testError: unknown = null;
  const cleanupErrors: unknown[] = [];
  let integrityError: unknown = null;

  try {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "refrens-test-phase10-auth-"));
    const testDbPath = path.join(tempDir, "test.db");
    const testDbUrl = `file:${testDbPath}`;

    execSync(`DATABASE_URL="${testDbUrl}" npx prisma db push --skip-generate`, {
      stdio: "pipe",
    });

    const db = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    cleanupDb = db;

    const t0 = new Date("2026-12-24T12:00:00Z");

    // Seed one explicit ADMIN user (simulating bootstrap CLI)
    const adminPassword = "AdminPassword!2026";
    const adminHash = await hashPassword(adminPassword);
    const adminUser = await db.user.create({
      data: {
        email: "admin@test.local",
        name: "System Admin",
        passwordHash: adminHash,
        role: USER_ROLES.ADMIN,
        status: USER_STATUSES.ACTIVE,
      },
    });

    // 1. Public Registration: valid, invalid inputs, hashing, duplicate, MEMBER + Pending, no session
    {
      const invalidCases = [
        { name: "   ", email: "a@b.com", password: "ValidPassword1!" },
        { name: "Alice", email: "not-an-email", password: "ValidPassword1!" },
        { name: "Alice", email: "alice@test.local", password: "short" },
        { name: "Alice", email: "alice8@test.local", password: "Pass1234" },
        { name: "Alice", email: "alice11@test.local", password: "Pass1234567" },
        { name: "Alice", email: "alice1025@test.local", password: "A".repeat(1025) },
      ];
      for (const bad of invalidCases) {
        let rejected = false;
        try {
          await registerUser(bad, { db });
        } catch (err) {
          rejected = err instanceof AuthError && err.code === "INVALID_INPUT" && err.status === 400;
        }
        assert(rejected, `Invalid registration input rejected: ${JSON.stringify(bad.email)}`);
      }

      const exact12User = await registerUser(
        {
          name: "Exact Twelve",
          email: "twelve@test.local",
          password: "TwelveChar12",
        },
        { db }
      );
      assert(
        exact12User.role === USER_ROLES.MEMBER && exact12User.status === USER_STATUSES.PENDING,
        "Exact 12-character password accepted"
      );

      const pendingAlice = await registerUser(
        {
          name: "  Alice Member  ",
          email: "  Alice@Test.Local ",
          password: "AliceStrongPassword!1",
        },
        { db }
      );

      assert(pendingAlice.name === "Alice Member", "Name trimmed");
      assert(pendingAlice.email === "alice@test.local", "Email normalized");
      assert(pendingAlice.role === USER_ROLES.MEMBER, "New account receives MEMBER role");
      assert(pendingAlice.status === USER_STATUSES.PENDING, "New account starts as Pending");
      assert((await db.session.count()) === 0, "No session created during registration");

      const aliceRow = await db.user.findUnique({ where: { id: pendingAlice.id } });
      assert(
        aliceRow !== null && aliceRow.passwordHash.startsWith("v1$scrypt$32768$8$3$"),
        "Password hashed with approved scrypt format"
      );

      let dupRejected = false;
      try {
        await registerUser(
          { name: "Alice Duplicate", email: "alice@test.local", password: "AnotherPassword!1" },
          { db }
        );
      } catch (err) {
        dupRejected =
          err instanceof AuthError && err.code === "EMAIL_ALREADY_EXISTS" && err.status === 409;
      }
      assert(dupRejected, "Duplicate email rejected");
      pass("1. Public registration validates inputs, hashes password, assigns MEMBER/Pending, and creates no session");
    }

    // 2. Pending & Cancelled accounts cannot log in; generic failure equivalence
    {
      const pendingBob = await registerUser(
        { name: "Bob Pending", email: "bob@test.local", password: "BobStrongPassword!1" },
        { db }
      );
      const pendingCarol = await registerUser(
        { name: "Carol Cancelled", email: "carol@test.local", password: "CarolStrongPassword!1" },
        { db }
      );

      const adminLogin = await loginWithPassword(
        { email: "admin@test.local", password: adminPassword, socketIp: "192.0.2.10" },
        { db, now: t0 }
      );
      assert(adminLogin.user.id === adminUser.id, "Admin logged in");

      // Member / unauthenticated cannot accept or cancel
      let unauthAcceptRejected = false;
      try {
        await acceptRegistration(null, pendingBob.id, { db });
      } catch (err) {
        unauthAcceptRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(unauthAcceptRejected, "Unauthenticated caller cannot accept registration");

      let unauthCancelRejected = false;
      try {
        await cancelRegistration(undefined, pendingCarol.id, { db });
      } catch (err) {
        unauthCancelRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(unauthCancelRejected, "Unauthenticated caller cannot cancel registration");

      // Admin accepts Bob, cancels Carol
      const acceptedBob = await acceptRegistration(adminLogin.token, pendingBob.id, { db });
      assert(acceptedBob.status === USER_STATUSES.ACTIVE, "Admin accepts Pending -> Active");

      const cancelledCarol = await cancelRegistration(adminLogin.token, pendingCarol.id, { db });
      assert(cancelledCarol.status === USER_STATUSES.CANCELLED, "Admin cancels Pending -> Cancelled");
      const carolRecord = await db.user.findUnique({ where: { id: pendingCarol.id } });
      assert(carolRecord !== null && carolRecord.status === USER_STATUSES.CANCELLED, "Cancelled record preserved");

      // Self-approval / invalid state transitions rejected
      let selfDecisionRejected = false;
      try {
        await acceptRegistration(adminLogin.token, adminUser.id, { db });
      } catch (err) {
        selfDecisionRejected = err instanceof AuthError && err.code === "FORBIDDEN";
      }
      assert(selfDecisionRejected, "Admin cannot approve own account");

      let repeatAcceptRejected = false;
      try {
        await acceptRegistration(adminLogin.token, pendingBob.id, { db });
      } catch (err) {
        repeatAcceptRejected = err instanceof AuthError && err.code === "INVALID_STATE_TRANSITION";
      }
      assert(repeatAcceptRejected, "Repeated accept rejected");

      let cancelToActiveRejected = false;
      try {
        await acceptRegistration(adminLogin.token, pendingCarol.id, { db });
      } catch (err) {
        cancelToActiveRejected = err instanceof AuthError && err.code === "INVALID_STATE_TRANSITION";
      }
      assert(cancelToActiveRejected, "Cancelled -> Active transition rejected");

      // Bob (Active MEMBER) logs in and tries admin actions -> FORBIDDEN
      const bobLogin = await loginWithPassword(
        { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "192.0.2.11" },
        { db, now: t0 }
      );
      assert(bobLogin.user.role === USER_ROLES.MEMBER, "Bob authenticated as Active MEMBER");

      let memberAcceptRejected = false;
      try {
        await acceptRegistration(bobLogin.token, "alice@test.local", { db });
      } catch (err) {
        memberAcceptRejected = err instanceof AuthError && err.code === "FORBIDDEN";
      }
      assert(memberAcceptRejected, "MEMBER cannot accept registrations");

      let memberCancelRejected = false;
      try {
        await cancelRegistration(bobLogin.token, "alice@test.local", { db });
      } catch (err) {
        memberCancelRejected = err instanceof AuthError && err.code === "FORBIDDEN";
      }
      assert(memberCancelRejected, "MEMBER cannot cancel registrations");

      await logoutSession(adminLogin.token, { db, now: t0 });
      await logoutSession(bobLogin.token, { db, now: t0 });
      pass("2. Admin accept/cancel, MEMBER & unauthenticated rejection, and invalid state transitions verified");
    }

    // 3. Login failure equivalence (wrong password, unknown email, Pending, Cancelled) & rate limiting
    {
      await db.loginAttemptReservation.deleteMany({});

      const captureFailure = async (email: string, password: string, ip: string): Promise<AuthError> => {
        try {
          await loginWithPassword({ email, password, socketIp: ip }, { db, now: t0 });
          throw new Error("Expected login failure");
        } catch (err) {
          assert(err instanceof AuthError, `Expected AuthError, got ${String(err)}`);
          return err as AuthError;
        }
      };

      const wrongPwErr = await captureFailure("bob@test.local", "WrongPassword!999", "198.51.100.1");
      const unknownErr = await captureFailure("nobody@test.local", "SomePassword!999", "198.51.100.2");
      const pendingErr = await captureFailure("alice@test.local", "AliceStrongPassword!1", "198.51.100.3");
      const cancelledErr = await captureFailure("carol@test.local", "CarolStrongPassword!1", "198.51.100.4");

      for (const err of [wrongPwErr, unknownErr, pendingErr, cancelledErr]) {
        assert(err.code === "INVALID_CREDENTIALS" && err.status === 401, "Uniform INVALID_CREDENTIALS/401");
        assert(err.message === wrongPwErr.message, "Uniform generic error message");
      }
      assert((await db.session.count()) === 0, "Failed logins never create sessions");

      // Rate-limit enforcement on 6th attempt for same IP+email
      for (let i = 0; i < 5; i++) {
        await captureFailure("bob@test.local", "WrongPassword!999", "198.51.100.50");
      }
      let rateLimited = false;
      try {
        await loginWithPassword(
          { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "198.51.100.50" },
          { db, now: t0 }
        );
      } catch (err) {
        rateLimited = err instanceof RateLimitExceededError && err.scope === "ip_email";
      }
      assert(rateLimited, "6th attempt blocked by RateLimitExceededError even with valid password");
      pass("3. Uniform login failures (wrong pw, unknown, Pending, Cancelled) and rate-limit enforcement verified");
    }

    // 4. Mandatory scrypt limiter usage & queue-full cleanup
    {
      await db.loginAttemptReservation.deleteMany({});
      let limiterCalls = 0;
      const innerLimiter = createScryptLimiter({ maxConcurrent: 1, maxQueue: 0, queueTimeoutMs: 1000 });
      const spyLimiter: ScryptLimiter = {
        run<T>(operation: () => Promise<T>): Promise<T> {
          limiterCalls++;
          return innerLimiter.run(operation);
        },
      };

      await registerUser(
        { name: "Limiter User", email: "limiter@test.local", password: "LimiterPassword!1" },
        { db, limiter: spyLimiter }
      );
      assert(limiterCalls === 1, "registerUser must invoke scrypt limiter");

      await loginWithPassword(
        { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.77" },
        { db, now: t0, limiter: spyLimiter }
      );
      assert(limiterCalls === 2, "loginWithPassword must invoke scrypt limiter");

      // Verify queue-full releases RESERVED reservation cleanly
      const zeroQueueLimiter = createScryptLimiter({ maxConcurrent: 1, maxQueue: 0, queueTimeoutMs: 1000 });
      let releaseBlocker!: () => void;
      const blockerPromise = zeroQueueLimiter.run(
        () => new Promise<void>((resolve) => { releaseBlocker = resolve; })
      );

      let queueFullRejected = false;
      try {
        await loginWithPassword(
          { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.78" },
          { db, now: t0, limiter: zeroQueueLimiter }
        );
      } catch (err) {
        queueFullRejected = err instanceof ScryptLimiterError && err.code === "SCRYPT_QUEUE_FULL";
      } finally {
        releaseBlocker();
        await blockerPromise;
      }
      assert(queueFullRejected, "Busy scrypt limiter rejects with SCRYPT_QUEUE_FULL");
      assert(
        (await db.loginAttemptReservation.count({ where: { ipKey: "ip:203.0.113.78" } })) === 0,
        "Queued reservation released when scrypt limiter rejects"
      );
      pass("4. Mandatory scrypt limiter usage and reservation cleanup on queue-full verified");
    }

    // 5. Session creation, token hash storage, 15m sliding refresh, idle & absolute expiry, logout revocation
    {
      await db.loginAttemptReservation.deleteMany({});
      await db.session.deleteMany({});

      const loginRes = await loginWithPassword(
        {
          email: "bob@test.local",
          password: "BobStrongPassword!1",
          socketIp: "203.0.113.80",
          userAgent: "TestAgent/1.0",
        },
        { db, now: t0 }
      );

      assert(loginRes.token.length === 64, "Opaque 32-byte hex session token generated");
      assert(
        loginRes.cookieOptions.name === SESSION_COOKIE_NAME &&
          loginRes.cookieOptions.httpOnly === true &&
          loginRes.cookieOptions.sameSite === "lax" &&
          loginRes.cookieOptions.path === "/",
        "Secure session cookie options constructed"
      );
      assert(
        (await db.loginAttemptReservation.count({ where: { ipKey: "ip:203.0.113.80" } })) === 0,
        "VERIFYING reservation consumed atomically on login"
      );

      const storedSession = await db.session.findUnique({ where: { id: loginRes.session.id } });
      assert(storedSession !== null, "Session persisted");
      assert(storedSession!.tokenHash === hashSessionToken(loginRes.token), "Only tokenHash stored in DB");
      assert(storedSession!.tokenHash !== loginRes.token, "Raw token never stored in DB");
      assert(
        storedSession!.expiresAt.getTime() === t0.getTime() + SESSION_ABSOLUTE_TTL_MS,
        "7-day absolute expiration set"
      );
      assert(
        storedSession!.idleExpiresAt.getTime() === t0.getTime() + SESSION_IDLE_TTL_MS,
        "24-hour idle expiration set"
      );

      // Before 15m threshold: lastSeenAt NOT refreshed
      const tPlus10m = new Date(t0.getTime() + 10 * 60_000);
      const auth10m = await requireAuth(loginRes.token, { db, now: tPlus10m });
      assert(auth10m.session.lastSeenAt.getTime() === t0.getTime(), "No refresh before 15m threshold");

      // At/past 15m threshold: lastSeenAt and idleExpiresAt refreshed
      const tPlus16m = new Date(t0.getTime() + SESSION_REFRESH_THRESHOLD_MS + 60_000);
      const auth16m = await requireAuth(loginRes.token, { db, now: tPlus16m });
      assert(auth16m.session.lastSeenAt.getTime() === tPlus16m.getTime(), "lastSeenAt refreshed after 15m");
      assert(
        auth16m.session.idleExpiresAt.getTime() === tPlus16m.getTime() + SESSION_IDLE_TTL_MS,
        "idleExpiresAt extended after 15m"
      );
      assert(
        auth16m.session.expiresAt.getTime() === t0.getTime() + SESSION_ABSOLUTE_TTL_MS,
        "Absolute expiresAt never extended"
      );

      // Idle expiration
      const tPastIdle = new Date(auth16m.session.idleExpiresAt.getTime() + 1000);
      assert((await getCurrentUser(loginRes.token, { db, now: tPastIdle })) === null, "Idle-expired session rejected");
      assert((await db.session.findUnique({ where: { id: loginRes.session.id } })) === null, "Idle-expired session deleted");

      // Absolute expiration (keep sliding active until 7d)
      const absLogin = await loginWithPassword(
        { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.81" },
        { db, now: t0 }
      );
      const tNearAbs = new Date(t0.getTime() + SESSION_ABSOLUTE_TTL_MS - 60_000);
      await db.session.update({
        where: { id: absLogin.session.id },
        data: { lastSeenAt: tNearAbs, idleExpiresAt: new Date(tNearAbs.getTime() + SESSION_IDLE_TTL_MS) },
      });
      const tAtAbs = new Date(t0.getTime() + SESSION_ABSOLUTE_TTL_MS);
      let absExpired = false;
      try {
        await requireAuth(absLogin.token, { db, now: tAtAbs });
      } catch (err) {
        absExpired = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(absExpired, "Absolute 7-day expiration enforced");

      // Logout and revocation
      const logoutTarget = await loginWithPassword(
        { email: "admin@test.local", password: adminPassword, socketIp: "203.0.113.82" },
        { db, now: t0 }
      );
      const adminCtx = await requireAdmin(logoutTarget.token, { db, now: t0 });
      assert(adminCtx.user.role === USER_ROLES.ADMIN, "requireAdmin succeeds for Active ADMIN");

      const logoutOut = await logoutSession(logoutTarget.token, { db, now: t0 });
      assert(logoutOut.revoked === true && logoutOut.clearCookieOptions.maxAge === 0, "Logout revokes session and clears cookie");

      let revokedRejected = false;
      try {
        await requireAuth(logoutTarget.token, { db, now: t0 });
      } catch (err) {
        revokedRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(revokedRejected, "Revoked session cannot authenticate");
      pass("5. Session token hashing, 15m sliding refresh, idle/absolute expiry, and logout revocation verified");
    }

    // 6. WP2.2.3.5-A: Secure administrator authorization & forged-context rejection
    {
      await db.loginAttemptReservation.deleteMany({});
      await db.session.deleteMany({});

      const targetPending = await registerUser(
        { name: "Target Pending", email: "target-pending@test.local", password: "TargetPassword!12" },
        { db }
      );

      const forgedContext = {
        user: {
          id: "forged-admin-id",
          email: "admin@test.local",
          name: "Forged Admin",
          role: USER_ROLES.ADMIN,
          status: USER_STATUSES.ACTIVE,
          lastLoginAt: null,
          createdAt: t0,
          updatedAt: t0,
        },
        session: {
          id: "forged-session-id",
          userId: "forged-admin-id",
          ipAddress: null,
          userAgent: null,
          createdAt: t0,
          lastSeenAt: t0,
          idleExpiresAt: new Date(t0.getTime() + SESSION_IDLE_TTL_MS),
          expiresAt: new Date(t0.getTime() + SESSION_ABSOLUTE_TTL_MS),
        },
      };

      let forgedRequireRejected = false;
      try {
        await requireAdmin(forgedContext as unknown as string, { db, now: t0 });
      } catch (err) {
        forgedRequireRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(forgedRequireRejected, "Forged AuthContext-style object rejected by requireAdmin");

      let forgedAcceptRejected = false;
      try {
        await acceptRegistration(forgedContext as unknown as string, targetPending.id, { db, now: t0 });
      } catch (err) {
        forgedAcceptRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(forgedAcceptRejected, "Forged AuthContext-style object rejected by acceptRegistration");

      let forgedCancelRejected = false;
      try {
        await cancelRegistration(forgedContext as unknown as string, targetPending.id, { db, now: t0 });
      } catch (err) {
        forgedCancelRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(forgedCancelRejected, "Forged AuthContext-style object rejected by cancelRegistration");
      assert(
        (await db.user.findUnique({ where: { id: targetPending.id } }))?.status === USER_STATUSES.PENDING,
        "Forged context did not mutate Pending registration"
      );

      // Pending / Cancelled user existing session rows rejected by requireAdmin
      for (const status of [USER_STATUSES.PENDING, USER_STATUSES.CANCELLED]) {
        const fakeAdmin = await db.user.create({
          data: {
            email: `status-${status.toLowerCase()}@test.local`,
            name: `Status ${status}`,
            passwordHash: adminHash,
            role: USER_ROLES.ADMIN,
            status,
          },
        });
        const rawTok = crypto.randomBytes(32).toString("hex");
        await db.session.create({
          data: {
            tokenHash: hashSessionToken(rawTok),
            userId: fakeAdmin.id,
            createdAt: t0,
            lastSeenAt: t0,
            idleExpiresAt: new Date(t0.getTime() + SESSION_IDLE_TTL_MS),
            expiresAt: new Date(t0.getTime() + SESSION_ABSOLUTE_TTL_MS),
          },
        });
        let rejected = false;
        try {
          await requireAdmin(rawTok, { db, now: t0 });
        } catch (err) {
          rejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
        }
        assert(rejected, `${status} user's session rejected by requireAdmin`);
      }

      // Invalid, expired, and revoked tokens rejected by requireAdmin
      let invalidTokRejected = false;
      try {
        await requireAdmin("invalid-nonexistent-token", { db, now: t0 });
      } catch (err) {
        invalidTokRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(invalidTokRejected, "Invalid token rejected by requireAdmin");

      const expAdminTok = crypto.randomBytes(32).toString("hex");
      await db.session.create({
        data: {
          tokenHash: hashSessionToken(expAdminTok),
          userId: adminUser.id,
          createdAt: t0,
          lastSeenAt: t0,
          idleExpiresAt: new Date(t0.getTime() - 1000),
          expiresAt: new Date(t0.getTime() + SESSION_ABSOLUTE_TTL_MS),
        },
      });
      let expAdminRejected = false;
      try {
        await requireAdmin(expAdminTok, { db, now: t0 });
      } catch (err) {
        expAdminRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(expAdminRejected, "Expired admin session rejected by requireAdmin");

      // Revoked ADMIN session rejected by requireAdmin
      const adminRevokeLogin = await loginWithPassword(
        { email: "admin@test.local", password: adminPassword, socketIp: "203.0.113.88" },
        { db, now: t0 }
      );
      const activeAdminCtx = await requireAdmin(adminRevokeLogin.token, { db, now: t0 });
      assert(activeAdminCtx.user.role === USER_ROLES.ADMIN, "Valid active ADMIN session authorized");
      await logoutSession(adminRevokeLogin.token, { db, now: t0 });
      let revokedAdminRejected = false;
      try {
        await requireAdmin(adminRevokeLogin.token, { db, now: t0 });
      } catch (err) {
        revokedAdminRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(revokedAdminRejected, "Revoked ADMIN session rejected by requireAdmin with UNAUTHENTICATED");

      // Active MEMBER session rejected directly by requireAdmin with FORBIDDEN
      const memberDirectLogin = await loginWithPassword(
        { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.89" },
        { db, now: t0 }
      );
      let memberDirectRejected = false;
      try {
        await requireAdmin(memberDirectLogin.token, { db, now: t0 });
      } catch (err) {
        memberDirectRejected = err instanceof AuthError && err.code === "FORBIDDEN";
      }
      assert(memberDirectRejected, "Active MEMBER session rejected directly by requireAdmin with FORBIDDEN");
      await logoutSession(memberDirectLogin.token, { db, now: t0 });

      pass("6. Token-only requireAdmin rejects forged objects, Pending/Cancelled/invalid/expired/revoked ADMIN, and Active MEMBER");
    }

    // 7. Session status invalidation & deterministic concurrent refresh ordering
    {
      await db.loginAttemptReservation.deleteMany({});
      await db.session.deleteMany({});

      const bobLogin = await loginWithPassword(
        { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.90" },
        { db, now: t0 }
      );

      // Deterministic sequence:
      // 1. Start older refresh (t0 + 16m) and pause right before its session.updateMany
      // 2. Complete newer refresh (t0 + 25m) and persist its timestamp
      // 3. Resume older refresh and verify newer lastSeenAt & idleExpiresAt remain intact
      const tPlus25m = new Date(t0.getTime() + 25 * 60_000);
      const tPlus16m = new Date(t0.getTime() + 16 * 60_000);

      let markOlderAtUpdate!: () => void;
      const olderAtUpdatePromise = new Promise<void>((resolve) => {
        markOlderAtUpdate = resolve;
      });
      let releaseOlderUpdate!: () => void;
      const olderWaitGate = new Promise<void>((resolve) => {
        releaseOlderUpdate = resolve;
      });

      const pausedOlderDb = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === "session") {
            return new Proxy(target.session, {
              get(sTarget, sProp, sReceiver) {
                if (sProp === "updateMany") {
                  return async (...args: unknown[]) => {
                    markOlderAtUpdate();
                    await olderWaitGate;
                    return (sTarget.updateMany as (...a: unknown[]) => unknown)(...args);
                  };
                }
                return Reflect.get(sTarget, sProp, sReceiver);
              },
            });
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as unknown as PrismaClient;

      const olderRefreshPromise = requireAuth(bobLogin.token, { db: pausedOlderDb, now: tPlus16m });
      await olderAtUpdatePromise;

      const newerCtx = await requireAuth(bobLogin.token, { db, now: tPlus25m });
      assert(
        newerCtx.session.lastSeenAt.getTime() === tPlus25m.getTime(),
        "Newer refresh persisted tPlus25m while older refresh was paused"
      );

      releaseOlderUpdate();
      const olderCtx = await olderRefreshPromise;
      assert(
        olderCtx.session.lastSeenAt.getTime() === tPlus25m.getTime(),
        "Resumed older refresh returned newer persisted lastSeenAt"
      );

      const sessionAfterRace = await db.session.findUnique({ where: { id: bobLogin.session.id } });
      assert(
        sessionAfterRace !== null &&
          sessionAfterRace.lastSeenAt.getTime() === tPlus25m.getTime() &&
          sessionAfterRace.idleExpiresAt.getTime() === tPlus25m.getTime() + SESSION_IDLE_TTL_MS,
        "Deterministic concurrent refresh preserves newest lastSeenAt and idleExpiresAt"
      );

      // Account status changed from Active -> Cancelled invalidates existing session
      await db.user.update({
        where: { id: bobLogin.user.id },
        data: { status: USER_STATUSES.CANCELLED },
      });
      let disabledSessionRejected = false;
      try {
        await requireAuth(bobLogin.token, { db, now: tPlus25m });
      } catch (err) {
        disabledSessionRejected = err instanceof AuthError && err.code === "UNAUTHENTICATED";
      }
      assert(disabledSessionRejected, "Existing session rejected after user status changes from Active");
      assert(
        (await db.session.findUnique({ where: { id: bobLogin.session.id } })) === null,
        "Inactive user's session deleted on check"
      );

      // Restore Bob to Active for clean state
      await db.user.update({
        where: { id: bobLogin.user.id },
        data: { status: USER_STATUSES.ACTIVE },
      });

      pass("7. Deterministic concurrent session refresh and post-deactivation session rejection verified");
    }

    // 8. Login reservation cleanup on VERIFYING failure, abort, and session-creation tx failure
    {
      await db.loginAttemptReservation.deleteMany({});
      await db.session.deleteMany({});

      // 8a. Genuine failure AFTER reservation transitions to VERIFYING
      let observedVerifyingState = false;
      const failDuringVerifyDb = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === "user") {
            return new Proxy(target.user, {
              get(uTarget, uProp, uReceiver) {
                if (uProp === "findUnique") {
                  return async (...args: unknown[]) => {
                    const rows = await target.loginAttemptReservation.findMany({
                      where: { ipKey: "ip:203.0.113.91" },
                    });
                    observedVerifyingState = rows.length === 1 && rows[0].state === "VERIFYING";
                    throw new Error("Simulated failure during verification after VERIFYING");
                  };
                }
                return Reflect.get(uTarget, uProp, uReceiver);
              },
            });
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as unknown as PrismaClient;

      let verifyFailCaught = false;
      try {
        await loginWithPassword(
          { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.91" },
          { db: failDuringVerifyDb, now: t0 }
        );
      } catch (err) {
        verifyFailCaught =
          err instanceof Error && err.message === "Simulated failure during verification after VERIFYING";
      }
      assert(observedVerifyingState, "Reservation reached VERIFYING before simulated verification failure");
      assert(verifyFailCaught, "Verification failure propagated");
      assert(
        (await db.loginAttemptReservation.count({ where: { ipKey: "ip:203.0.113.91" } })) === 0,
        "VERIFYING reservation cleaned up after verification failure"
      );
      assert((await db.session.count()) === 0, "No session created after verification failure");

      // 8b. Aborted login operation (AbortController aborted)
      const abortCtrl = new AbortController();
      abortCtrl.abort();
      let abortCaught = false;
      try {
        await loginWithPassword(
          {
            email: "bob@test.local",
            password: "BobStrongPassword!1",
            socketIp: "203.0.113.92",
            signal: abortCtrl.signal,
          },
          { db, now: t0 }
        );
      } catch (err) {
        abortCaught = err instanceof AuthError && err.code === "REQUEST_ABORTED";
      }
      assert(abortCaught, "Aborted login rejected with REQUEST_ABORTED");
      assert(
        (await db.loginAttemptReservation.count({ where: { ipKey: "ip:203.0.113.92" } })) === 0,
        "Reservation cleaned up on aborted login"
      );

      // 8c. Explicit session-creation transaction failure after VERIFYING transition
      let observedVerifyingInSessionTx = false;
      const failSessionCreateTxDb = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === "$transaction") {
            return (fn: (tx: unknown) => Promise<unknown>, ...rest: unknown[]) => {
              const wrappedFn = async (tx: Record<string, unknown>) => {
                const sessionDelegate = tx.session as Record<string, unknown>;
                const wrappedTx = new Proxy(tx, {
                  get(tTarget, tProp, tReceiver) {
                    if (tProp === "session") {
                      return new Proxy(sessionDelegate, {
                        get(sTarget, sProp, sReceiver) {
                          if (sProp === "create") {
                            return async () => {
                              const rows = await target.loginAttemptReservation.findMany({
                                where: { ipKey: "ip:203.0.113.93" },
                              });
                              observedVerifyingInSessionTx =
                                rows.length === 1 && rows[0].state === "VERIFYING";
                              throw new Error("Simulated session creation tx failure");
                            };
                          }
                          return Reflect.get(sTarget, sProp, sReceiver);
                        },
                      });
                    }
                    return Reflect.get(tTarget, tProp, tReceiver);
                  },
                });
                return fn(wrappedTx);
              };
              return (target.$transaction as (...a: unknown[]) => unknown)(wrappedFn, ...rest);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as unknown as PrismaClient;

      let txFailCaught = false;
      try {
        await loginWithPassword(
          { email: "bob@test.local", password: "BobStrongPassword!1", socketIp: "203.0.113.93" },
          { db: failSessionCreateTxDb, now: t0 }
        );
      } catch (err) {
        txFailCaught = err instanceof Error && err.message === "Simulated session creation tx failure";
      }
      assert(observedVerifyingInSessionTx, "Session-creation transaction reached VERIFYING state");
      assert(txFailCaught, "Session creation transaction failure propagated");
      assert(
        (await db.loginAttemptReservation.count({ where: { ipKey: "ip:203.0.113.93" } })) === 0,
        "VERIFYING reservation released after session-creation transaction failure"
      );
      assert((await db.session.count()) === 0, "No session created when session tx fails");

      pass("8. Login reservation cleanup verified on VERIFYING failure, abort, and session-creation tx failure");
    }

    // 9. Temporary SQLite DB integrity check
    {
      const integrityRows = await db.$queryRawUnsafe<Array<{ integrity_check: string }>>(
        "PRAGMA integrity_check"
      );
      assert(
        integrityRows.length === 1 && integrityRows[0].integrity_check === "ok",
        "Isolated test SQLite DB passes PRAGMA integrity_check"
      );
      pass("9. Isolated test SQLite DB integrity_check passed");
    }

    console.log(`\n===============================================================================`);
    console.log(`ALL ${passed}/${passed} WP2.2.3.5-R1 CORE AUTHENTICATION & SESSION TESTS PASSED!`);
    console.log(`===============================================================================`);
  } catch (err) {
    testError = err;
  } finally {
    if (cleanupDb) {
      try {
        await cleanupDb.$disconnect();
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    if (tempDir && fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    try {
      const finalDev = getDevDbStats();
      if (finalDev.size !== baselineDev.size || finalDev.sha256 !== baselineDev.sha256) {
        integrityError = new Error(
          `CRITICAL: prisma/dev.db mutated! Before=(size=${baselineDev.size}, sha256=${baselineDev.sha256}), After=(size=${finalDev.size}, sha256=${finalDev.sha256})`
        );
      } else {
        console.log(`✓ Active prisma/dev.db preserved byte-for-byte (${finalDev.size} bytes, ${finalDev.sha256}).`);
      }
    } catch (err) {
      integrityError = err;
    }
  }

  if (integrityError) {
    console.error(integrityError);
  }
  for (const err of cleanupErrors) {
    console.error("Cleanup error:", err);
  }
  if (testError) {
    throw testError;
  }
  if (integrityError) {
    throw integrityError;
  }
  if (cleanupErrors.length > 0) {
    throw cleanupErrors[0];
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
