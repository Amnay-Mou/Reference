import { execSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  PROCESS_INSTANCE_ID,
  RATE_LIMIT_MAX_IP_ATTEMPTS,
  RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS,
  RateLimitExceededError,
  RateLimitServiceUnavailableError,
  buildRateLimitKeys,
  consumeVerifyingReservationInTx,
  markReservationFailed,
  normalizeRateLimitEmail,
  recoverOrphanedVerifyingReservations,
  releaseQueuedReservation,
  releaseVerifyingReservation,
  reserveLoginAttempt,
  resolveClientIp,
  transitionReservationToVerifying,
} from "./src/lib/rate-limit";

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
  console.log("PHASE 10 WP2.2.3.3: LOGIN RATE-LIMITING MODULE UNIT & ISOLATED DB TESTS");
  console.log("===============================================================================\n");

  const baselineDev = getDevDbStats();
  console.log(`Baseline prisma/dev.db size: ${baselineDev.size} bytes, SHA256: ${baselineDev.sha256}`);

  const prevTrustProxy = process.env.TRUST_PROXY;
  const prevSingleInstance = process.env.SINGLE_INSTANCE_MODE;

  let tempDir: string | null = null;
  let cleanupDb: PrismaClient | null = null;
  let testError: unknown = null;
  const cleanupErrors: unknown[] = [];
  let integrityError: unknown = null;

  try {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "refrens-test-phase10-rate-limit-"));
    const testDbPath = path.join(tempDir, "test.db");
    const testDbUrl = `file:${testDbPath}`;

    execSync(`DATABASE_URL="${testDbUrl}" npx prisma db push --skip-generate`, {
      stdio: "pipe",
    });

    const db = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    cleanupDb = db;
    // 1. Email normalization & key construction
    assert(normalizeRateLimitEmail("  Admin@Example.COM ") === "admin@example.com", "Email normalization");
    const keys = buildRateLimitKeys("203.0.113.10", " User+Tag@Example.COM ");
    assert(keys.ipKey === "ip:203.0.113.10", "IP key format");
    assert(keys.ipEmailKey === "ip_email:203.0.113.10:user+tag@example.com", "IP+email key preserves +tag");
    pass("1. Email normalization and rate-limit key construction");

    // 2-4. Client IP resolution & strict TRUST_PROXY === "true"
    delete process.env.TRUST_PROXY;
    assert(
      resolveClientIp({ socketIp: "127.0.0.1", xForwardedFor: "198.51.100.1" }) === "127.0.0.1",
      "Ignores X-Forwarded-For when TRUST_PROXY unset"
    );
    for (const nonTrueValue of ["false", "TRUE", "1"]) {
      process.env.TRUST_PROXY = nonTrueValue;
      assert(
        resolveClientIp({ socketIp: "10.0.0.5", xForwardedFor: "198.51.100.1" }) === "10.0.0.5",
        `Ignores X-Forwarded-For when TRUST_PROXY === '${nonTrueValue}'`
      );
    }
    process.env.TRUST_PROXY = "true";
    assert(
      resolveClientIp({ socketIp: "10.0.0.5", xForwardedFor: "198.51.100.7, 10.0.0.1" }) === "198.51.100.7",
      "Uses leftmost forwarded IP when TRUST_PROXY === 'true'"
    );
    assert(
      resolveClientIp({ socketIp: "10.0.0.5", xForwardedFor: "not-an-ip, 198.51.100.7" }) === "10.0.0.5",
      "Falls back safely on malformed forwarded IP"
    );
    pass("2-4. Client IP resolution enforces strict TRUST_PROXY === 'true' and validates IPs");

    // 5-6. Reservation creation & IP/email limit of 5
    const t0 = new Date("2026-12-19T12:00:00Z");
    const createdIds: string[] = [];
    for (let i = 0; i < RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS; i++) {
      const r = await reserveLoginAttempt(
        { clientIp: "192.0.2.1", email: "admin@test.local" },
        { db, now: t0 }
      );
      createdIds.push(r.reservationId);
    }
    const row0 = await db.loginAttemptReservation.findUnique({ where: { id: createdIds[0] } });
    assert(
      row0?.state === "RESERVED" && row0.processInstanceId === PROCESS_INSTANCE_ID,
      "Initial reservation must be RESERVED with PROCESS_INSTANCE_ID"
    );
    let hitEmailLimit = false;
    try {
      await reserveLoginAttempt({ clientIp: "192.0.2.1", email: "admin@test.local" }, { db, now: t0 });
    } catch (e) {
      hitEmailLimit = e instanceof RateLimitExceededError && e.scope === "ip_email" && e.retryAfterSeconds >= 1;
    }
    assert(hitEmailLimit, "6th attempt for same IP+email must fail with RateLimitExceededError(ip_email)");
    assert((await db.loginAttemptReservation.count({ where: { ipEmailKey: "ip_email:192.0.2.1:admin@test.local" } })) === 5, "Rolled back 6th row");
    pass("5-6. Reservation creation, IP/email limit (5), and atomic rollback");

    // 7. IP limit of 15 across distinct emails
    for (let i = 5; i < RATE_LIMIT_MAX_IP_ATTEMPTS; i++) {
      await reserveLoginAttempt({ clientIp: "192.0.2.1", email: `user${i}@test.local` }, { db, now: t0 });
    }
    let hitIpLimit = false;
    try {
      await reserveLoginAttempt({ clientIp: "192.0.2.1", email: "user16@test.local" }, { db, now: t0 });
    } catch (e) {
      hitIpLimit = e instanceof RateLimitExceededError && e.scope === "ip";
    }
    assert(hitIpLimit, "16th attempt from same IP across distinct emails must fail with RateLimitExceededError(ip)");
    assert((await db.loginAttemptReservation.count({ where: { ipKey: "ip:192.0.2.1" } })) === 15, "Rolled back 16th IP row");
    pass("7. IP limit of 15 enforced across distinct emails");

    // 8. Concurrent reservation burst against real SQLite
    const burst = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        reserveLoginAttempt({ clientIp: "198.51.100.20", email: "burst@test.local" }, { db, now: t0 })
      )
    );
    const fulfilledBurst = burst.filter((r) => r.status === "fulfilled").length;
    const rejectedBurst = burst.filter((r) => r.status === "rejected").length;
    assert(fulfilledBurst === 5 && rejectedBurst === 3, `Expected 5 ok / 3 rejected, got ${fulfilledBurst}/${rejectedBurst}`);
    assert((await db.loginAttemptReservation.count({ where: { ipEmailKey: "ip_email:198.51.100.20:burst@test.local" } })) === 5, "Exact 5 rows in DB after burst");
    pass("8. Concurrent SQLite burst permits at most 5 reservations and rolls back excess");

    // 9-11. Expired RESERVED & FAILED cleanup vs non-expiring VERIFYING
    await db.loginAttemptReservation.deleteMany({});
    const expiredRes = await reserveLoginAttempt({ clientIp: "203.0.113.50", email: "life@test.local" }, { db, now: t0 });
    const verifyRes = await reserveLoginAttempt({ clientIp: "203.0.113.50", email: "life@test.local" }, { db, now: t0 });
    const failRes = await reserveLoginAttempt({ clientIp: "203.0.113.50", email: "life@test.local" }, { db, now: t0 });

    assert(await transitionReservationToVerifying(verifyRes.reservationId, { db, now: t0 }), "RESERVED -> VERIFYING");
    assert(!(await transitionReservationToVerifying(verifyRes.reservationId, { db, now: t0 })), "Duplicate transition rejected");

    assert(await transitionReservationToVerifying(failRes.reservationId, { db, now: t0 }), "failRes -> VERIFYING");
    assert(await markReservationFailed(failRes.reservationId, { db, now: t0 }), "VERIFYING -> FAILED");

    // Advance 35s: expiredRes (RESERVED 30s) is expired; verifyRes (VERIFYING) must NOT be cleaned; failRes (FAILED 15m) stays
    const tPlus35s = new Date(t0.getTime() + 35_000);
    assert(!(await transitionReservationToVerifying(expiredRes.reservationId, { db, now: tPlus35s })), "Expired RESERVED cannot transition");

    await reserveLoginAttempt({ clientIp: "203.0.113.50", email: "life@test.local" }, { db, now: tPlus35s });
    assert((await db.loginAttemptReservation.findUnique({ where: { id: expiredRes.reservationId } })) === null, "Expired RESERVED cleaned");
    assert((await db.loginAttemptReservation.findUnique({ where: { id: verifyRes.reservationId } })) !== null, "VERIFYING never cleaned");
    assert((await db.loginAttemptReservation.findUnique({ where: { id: failRes.reservationId } })) !== null, "Unexpired FAILED retained");

    // Advance 16m: failRes (FAILED 15m) is cleaned; verifyRes (VERIFYING) STILL never cleaned and still counted
    const tPlus16m = new Date(t0.getTime() + 16 * 60_000);
    await reserveLoginAttempt({ clientIp: "203.0.113.50", email: "life@test.local" }, { db, now: tPlus16m });
    assert((await db.loginAttemptReservation.findUnique({ where: { id: failRes.reservationId } })) === null, "Expired FAILED cleaned");
    assert((await db.loginAttemptReservation.findUnique({ where: { id: verifyRes.reservationId } }))?.state === "VERIFYING", "VERIFYING preserved past 16m");
    pass("9-13. Lifecycle cleanup, transition uniqueness, and VERIFYING non-expiry verified");

    // 13b. Expired VERIFYING rows remain counted toward rate limits
    {
      const evIp = "198.51.100.77";
      const evEmail = "expired-verify@test.local";
      const evKey = `ip_email:${evIp}:${evEmail}`;
      const evRes = await reserveLoginAttempt({ clientIp: evIp, email: evEmail }, { db, now: t0 });
      assert(await transitionReservationToVerifying(evRes.reservationId, { db, now: t0 }), "Transition to VERIFYING");

      // Advance past the 30s RESERVED TTL so evRes.expiresAt is in the past
      const tExpired = new Date(t0.getTime() + 60_000);
      for (let i = 0; i < RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS - 1; i++) {
        await reserveLoginAttempt({ clientIp: evIp, email: evEmail }, { db, now: tExpired });
      }

      let blockedByExpiredVerifying = false;
      try {
        await reserveLoginAttempt({ clientIp: evIp, email: evEmail }, { db, now: tExpired });
      } catch (e) {
        blockedByExpiredVerifying = e instanceof RateLimitExceededError && e.scope === "ip_email";
      }
      assert(blockedByExpiredVerifying, "6th attempt must be rejected when expired-timestamp VERIFYING row is counted");

      const evRow = await db.loginAttemptReservation.findUnique({ where: { id: evRes.reservationId } });
      assert(evRow !== null && evRow.state === "VERIFYING" && evRow.expiresAt < tExpired, "Expired VERIFYING row still exists");
      assert((await db.loginAttemptReservation.count({ where: { ipEmailKey: evKey } })) === RATE_LIMIT_MAX_IP_EMAIL_ATTEMPTS, "Rejected attempt left no extra row");
    }
    pass("13b. Expired-timestamp VERIFYING rows remain counted and enforce rate limits");

    // 14-18. Strengthened lifecycle isolation: queue release, failed finalization, tx consumption, verifying release
    {
      await db.loginAttemptReservation.deleteMany({});
      const qRes = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops1@test.local" }, { db, now: t0 });
      const reservedSibling = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops2@test.local" }, { db, now: t0 });
      const verifyTarget = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops3@test.local" }, { db, now: t0 });
      const verifySibling = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops4@test.local" }, { db, now: t0 });
      const verifyOther = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops5@test.local" }, { db, now: t0 });
      const verifyOther2 = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops6@test.local" }, { db, now: t0 });
      const failedSibling = await reserveLoginAttempt({ clientIp: "203.0.113.60", email: "ops7@test.local" }, { db, now: t0 });

      for (const r of [verifyTarget, verifySibling, verifyOther, verifyOther2, failedSibling]) {
        assert(await transitionReservationToVerifying(r.reservationId, { db, now: t0 }), "Setup VERIFYING state");
      }
      const earlierFailTime = new Date(t0.getTime() - 120_000);
      assert(await markReservationFailed(failedSibling.reservationId, { db, now: earlierFailTime }), "Setup failedSibling");
      const failedSiblingBefore = await db.loginAttemptReservation.findUnique({ where: { id: failedSibling.reservationId } });

      // Queue release isolation
      assert(!(await releaseQueuedReservation(verifyTarget.reservationId, { db })), "releaseQueuedReservation must NOT delete VERIFYING");
      assert(await releaseQueuedReservation(qRes.reservationId, { db }), "releaseQueuedReservation deletes RESERVED");

      // Failed finalization isolation
      assert(await markReservationFailed(verifyTarget.reservationId, { db, now: t0 }), "markReservationFailed converts matching VERIFYING");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: verifyTarget.reservationId } }))?.state === "FAILED", "verifyTarget is FAILED");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: verifySibling.reservationId } }))?.state === "VERIFYING", "verifySibling remains VERIFYING");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: reservedSibling.reservationId } }))?.state === "RESERVED", "reservedSibling remains RESERVED");
      const failedSiblingAfter = await db.loginAttemptReservation.findUnique({ where: { id: failedSibling.reservationId } });
      assert(
        failedSiblingAfter?.state === "FAILED" && failedSiblingAfter.expiresAt.getTime() === failedSiblingBefore?.expiresAt.getTime(),
        "Existing FAILED row for another reservation remains unchanged"
      );

      // Stale and duplicate consumption isolation
      const consumed = await db.$transaction((tx) => consumeVerifyingReservationInTx(tx, verifySibling.reservationId));
      assert(consumed === true, "consumeVerifyingReservationInTx deletes VERIFYING row");
      const dupConsume = await db.$transaction((tx) => consumeVerifyingReservationInTx(tx, verifySibling.reservationId));
      assert(dupConsume === false, "Consuming already-consumed ID returns false");
      const missingConsume = await db.$transaction((tx) => consumeVerifyingReservationInTx(tx, "nonexistent-reservation-id"));
      assert(missingConsume === false, "Consuming nonexistent ID returns false");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: verifyOther.reservationId } }))?.state === "VERIFYING", "Sibling VERIFYING untouched after consumption");

      // VERIFYING release isolation
      assert(await releaseVerifyingReservation(verifyOther.reservationId, { db }), "releaseVerifyingReservation deletes matching VERIFYING row");
      assert(!(await releaseVerifyingReservation(verifyOther.reservationId, { db })), "Second release of VERIFYING returns false");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: verifyOther2.reservationId } }))?.state === "VERIFYING", "Other VERIFYING row untouched");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: reservedSibling.reservationId } }))?.state === "RESERVED", "RESERVED row untouched after VERIFYING release");
      assert((await db.loginAttemptReservation.findUnique({ where: { id: failedSibling.reservationId } }))?.state === "FAILED", "FAILED row untouched after VERIFYING release");
    }
    pass("14-18. Isolated queue release, failed finalization, stale/duplicate consumption, and VERIFYING release verified");

    // 19-21. Controlled error-injection tests for transient retry classification & exhaustion
    {
      let calls = 0;
      const retryOkClient = {
        $transaction: async () => {
          calls++;
          if (calls < 3) {
            throw new Prisma.PrismaClientKnownRequestError("Write conflict", {
              code: "P2034",
              clientVersion: "6.4.1",
            });
          }
          return { reservationId: "ok", ipKey: "ip:1.1.1.1", ipEmailKey: "ip_email:1.1.1.1:a@b.c", expiresAt: t0 };
        },
      } as unknown as PrismaClient;
      const res = await reserveLoginAttempt({ clientIp: "1.1.1.1", email: "a@b.c" }, { db: retryOkClient, now: t0 });
      assert(calls === 3 && res.reservationId === "ok", "Transient P2034 retried and succeeded on 3rd attempt");

      let p1008Calls = 0;
      const retryP1008Client = {
        $transaction: async () => {
          p1008Calls++;
          if (p1008Calls === 1) {
            throw new Prisma.PrismaClientKnownRequestError("Operation timed out", {
              code: "P1008",
              clientVersion: "6.4.1",
            });
          }
          return { reservationId: "ok-p1008", ipKey: "ip:1.1.1.1", ipEmailKey: "ip_email:1.1.1.1:a@b.c", expiresAt: t0 };
        },
      } as unknown as PrismaClient;
      const p1008Res = await reserveLoginAttempt({ clientIp: "1.1.1.1", email: "a@b.c" }, { db: retryP1008Client, now: t0 });
      assert(p1008Calls === 2 && p1008Res.reservationId === "ok-p1008", "Transient P1008 retried and succeeded on 2nd attempt");

      let busyCalls = 0;
      const alwaysBusyClient = {
        $transaction: async () => {
          busyCalls++;
          const err = new Error("SQLITE_BUSY: database is locked") as Error & { code?: string };
          err.code = "SQLITE_BUSY";
          throw err;
        },
      } as unknown as PrismaClient;
      let exhausted = false;
      try {
        await reserveLoginAttempt({ clientIp: "1.1.1.1", email: "a@b.c" }, { db: alwaysBusyClient, now: t0 });
      } catch (e) {
        exhausted = e instanceof RateLimitServiceUnavailableError;
      }
      assert(busyCalls === 5 && exhausted, `Expected 5 attempts + RateLimitServiceUnavailableError, got calls=${busyCalls}`);

      let fatalCalls = 0;
      const fatalClient = {
        $transaction: async () => {
          fatalCalls++;
          throw new Error("Unexpected syntax error");
        },
      } as unknown as PrismaClient;
      let fatalPropagated = false;
      try {
        await reserveLoginAttempt({ clientIp: "1.1.1.1", email: "a@b.c" }, { db: fatalClient, now: t0 });
      } catch (e) {
        fatalPropagated = e instanceof Error && e.message === "Unexpected syntax error";
      }
      assert(fatalCalls === 1 && fatalPropagated, "Unexpected errors must not be retried or swallowed");
    }
    pass("19-21. Injected transient retry (P2034/P1008/SQLITE_BUSY), 5x exhaustion (503), and fatal propagation verified");

    // 22-24. Orphan VERIFYING recovery
    await db.loginAttemptReservation.deleteMany({});
    await db.loginAttemptReservation.createMany({
      data: [
        { ipKey: "ip:1.2.3.4", ipEmailKey: "ip_email:1.2.3.4:a@b.c", state: "VERIFYING", processInstanceId: "dead-proc-1", expiresAt: t0 },
        { ipKey: "ip:1.2.3.4", ipEmailKey: "ip_email:1.2.3.4:a@b.c", state: "VERIFYING", processInstanceId: null, expiresAt: t0 },
        { ipKey: "ip:1.2.3.4", ipEmailKey: "ip_email:1.2.3.4:a@b.c", state: "VERIFYING", processInstanceId: PROCESS_INSTANCE_ID, expiresAt: t0 },
      ],
    });

    delete process.env.SINGLE_INSTANCE_MODE;
    const disabledRec = await recoverOrphanedVerifyingReservations({ db, now: t0 });
    assert(!disabledRec.enabled && disabledRec.recoveredCount === 0, "Disabled when SINGLE_INSTANCE_MODE unset");

    process.env.SINGLE_INSTANCE_MODE = "false";
    const falseRec = await recoverOrphanedVerifyingReservations({ db, now: t0 });
    assert(!falseRec.enabled && falseRec.recoveredCount === 0, "Disabled when SINGLE_INSTANCE_MODE !== 'true'");

    process.env.SINGLE_INSTANCE_MODE = "true";
    const enabledRec = await recoverOrphanedVerifyingReservations({ db, now: t0 });
    assert(enabledRec.enabled && enabledRec.recoveredCount === 2, `Expected 2 recovered orphans, got ${enabledRec.recoveredCount}`);

    const remainingVerifying = await db.loginAttemptReservation.count({ where: { state: "VERIFYING" } });
    const convertedFailed = await db.loginAttemptReservation.count({ where: { state: "FAILED" } });
    assert(remainingVerifying === 1 && convertedFailed === 2, "Current-process VERIFYING preserved; foreign/null converted to FAILED");
    pass("22-24. Orphan VERIFYING recovery gated on SINGLE_INSTANCE_MODE === 'true' and preserves active process");

    console.log(`\n===============================================================================`);
    console.log(`ALL ${passed}/${passed} LOGIN RATE-LIMITING TESTS PASSED!`);
    console.log(`===============================================================================`);
  } catch (err) {
    testError = err;
  } finally {
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
    if (prevSingleInstance === undefined) delete process.env.SINGLE_INSTANCE_MODE;
    else process.env.SINGLE_INSTANCE_MODE = prevSingleInstance;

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
