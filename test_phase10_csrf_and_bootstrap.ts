import { execSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  BootstrapError,
  INITIAL_ADMIN_BUSINESS_ROLE,
  createInitialAdmin,
  parseCreateAdminArgs,
} from "./prisma/create-admin";
import {
  AuthError,
  USER_ROLES,
  USER_STATUSES,
  assertCsrfRequest,
  extractSessionToken,
  extractSessionTokenFromCookieHeader,
  registerUser,
  verifyCsrfRequest,
} from "./src/lib/auth";
import { verifyPassword } from "./src/lib/password";
import { authScryptLimiter } from "./src/lib/scrypt-limiter";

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
  console.log("PHASE 10 WP2.2.4-R1: CSRF, COOKIE EXTRACTION & ADMIN BOOTSTRAP CLI TESTS");
  console.log("===============================================================================\n");

  const baselineDev = getDevDbStats();
  console.log(`Baseline prisma/dev.db size: ${baselineDev.size} bytes, SHA256: ${baselineDev.sha256}`);

  const prevAppBaseUrl = process.env.APP_BASE_URL;
  const prevAllowedOrigins = process.env.ALLOWED_ORIGINS;

  let tempDir: string | null = null;
  let cleanupDb: PrismaClient | null = null;
  let testError: unknown = null;
  const cleanupErrors: unknown[] = [];
  let integrityError: unknown = null;

  try {
    // 1. CSRF Origin / Referer validation (10 cases)
    {
      const cfg = { appBaseUrl: "https://app.example.com", allowedOrigins: null };

      // 1.1 Valid trusted Origin accepted
      const okOrigin = verifyCsrfRequest({ origin: "https://app.example.com" }, cfg);
      assert(okOrigin.valid && okOrigin.origin === "https://app.example.com", "Valid trusted Origin accepted");

      // 1.2 Valid Referer accepted when Origin is absent
      const okReferer = verifyCsrfRequest(
        { origin: null, referer: "https://app.example.com/invoices/new?draft=1" },
        cfg
      );
      assert(okReferer.valid && okReferer.origin === "https://app.example.com", "Valid Referer accepted when Origin absent");

      // 1.3 Untrusted Origin rejected
      const badOrigin = verifyCsrfRequest({ origin: "https://evil.example.com" }, cfg);
      assert(!badOrigin.valid, "Untrusted Origin rejected");

      // 1.4 Missing Origin and Referer rejected (even if Host/X-Forwarded-Host headers are set)
      const headersNoOrigin = new Headers({
        host: "app.example.com",
        "x-forwarded-host": "app.example.com",
      });
      const missingBoth = verifyCsrfRequest({ method: "POST", headers: headersNoOrigin }, cfg);
      assert(!missingBoth.valid, "Missing Origin and Referer rejected regardless of Host headers");

      // 1.5 Origin equal to "null" rejected
      const nullOrigin = verifyCsrfRequest({ origin: "null" }, cfg);
      assert(!nullOrigin.valid, "Origin 'null' rejected");

      // 1.6 Malformed Origin or Referer rejected
      assert(!verifyCsrfRequest({ origin: "not-a-url" }, cfg).valid, "Malformed Origin rejected");
      assert(!verifyCsrfRequest({ referer: "javascript:alert(1)" }, cfg).valid, "Non-HTTP(S) Referer rejected");
      assert(!verifyCsrfRequest({ origin: "https://user:pass@app.example.com" }, cfg).valid, "Origin with credentials rejected");

      // 1.7 Origin takes precedence over Referer when both are present
      const untrustedOriginTrustedRef = verifyCsrfRequest(
        { origin: "https://evil.example.com", referer: "https://app.example.com/settings" },
        cfg
      );
      assert(!untrustedOriginTrustedRef.valid, "Untrusted Origin cannot be bypassed by trusted Referer");
      const trustedOriginUntrustedRef = verifyCsrfRequest(
        { origin: "https://app.example.com", referer: "https://evil.example.com/" },
        cfg
      );
      assert(trustedOriginUntrustedRef.valid, "Trusted Origin takes precedence over Referer");

      // 1.8 Untrusted/missing/malformed configuration fails closed (even for localhost)
      assert(
        !verifyCsrfRequest({ origin: "http://localhost:3000" }, { appBaseUrl: "", allowedOrigins: "" }).valid,
        "Empty trusted-origin config fails closed even for localhost"
      );
      assert(
        !verifyCsrfRequest({ origin: "https://app.example.com" }, { appBaseUrl: "not-a-valid-url", allowedOrigins: null }).valid,
        "Malformed APP_BASE_URL fails closed"
      );

      // 1.9 Additional trusted origins via ALLOWED_ORIGINS
      const multiCfg = {
        appBaseUrl: "https://app.example.com",
        allowedOrigins: "https://admin.example.com:8443, https://staging.example.com",
      };
      assert(
        verifyCsrfRequest({ origin: "https://admin.example.com:8443" }, multiCfg).valid,
        "Additional allowed origin with port accepted"
      );

      // 1.10 Scheme and port mismatches rejected
      assert(
        !verifyCsrfRequest({ origin: "http://app.example.com" }, cfg).valid,
        "Scheme mismatch (http vs https) rejected"
      );
      assert(
        !verifyCsrfRequest({ origin: "https://app.example.com:3000" }, cfg).valid,
        "Port mismatch rejected"
      );

      // 1.11 Trailing slash & default HTTP/HTTPS ports normalization
      assert(
        verifyCsrfRequest({ origin: "https://app.example.com/" }, cfg).valid,
        "Origin trailing slash normalized"
      );
      assert(
        verifyCsrfRequest({ origin: "https://app.example.com:443" }, cfg).valid,
        "HTTPS default port 443 normalized"
      );
      const httpCfg = { appBaseUrl: "http://app.example.com/", allowedOrigins: null };
      assert(
        verifyCsrfRequest({ origin: "http://app.example.com:80" }, httpCfg).valid,
        "HTTP default port 80 normalized"
      );

      // 1.12 Explicitly present empty Origin with trusted Referer must be rejected
      const emptyOriginWithTrustedRef = verifyCsrfRequest(
        { origin: "", referer: "https://app.example.com/settings" },
        cfg
      );
      assert(!emptyOriginWithTrustedRef.valid, "Empty Origin string rejected even with trusted Referer");
      const headersEmptyOrigin = new Headers({
        origin: "",
        referer: "https://app.example.com/settings",
      });
      assert(
        !verifyCsrfRequest({ method: "POST", headers: headersEmptyOrigin }, cfg).valid,
        "Headers with empty Origin rejected even with trusted Referer"
      );

      // 1.13 Empty or malformed ALLOWED_ORIGINS entries fail closed
      assert(
        !verifyCsrfRequest(
          { origin: "https://app.example.com" },
          { appBaseUrl: "https://app.example.com", allowedOrigins: "https://a.example.com, , https://b.example.com" }
        ).valid,
        "Empty entry in ALLOWED_ORIGINS fails closed"
      );
      assert(
        !verifyCsrfRequest(
          { origin: "https://app.example.com" },
          { appBaseUrl: "https://app.example.com", allowedOrigins: "https://a.example.com, not-a-url" }
        ).valid,
        "Malformed entry in ALLOWED_ORIGINS fails closed"
      );

      // assertCsrfRequest throws AuthError(CSRF_FAILED, 403)
      let threw403 = false;
      try {
        assertCsrfRequest({ origin: "https://evil.example.com" }, cfg);
      } catch (err) {
        threw403 = err instanceof AuthError && err.code === "CSRF_FAILED" && err.status === 403;
      }
      assert(threw403, "assertCsrfRequest throws AuthError(CSRF_FAILED, 403)");

      pass("1. CSRF validation covers Origin/Referer, empty Origin, trailing slash, default ports, config, scheme, and port cases");
    }

    // 2. Cookie extraction tests (strict 64-hex, no duplicates, no percent-encoding)
    {
      const sampleHex = "a".repeat(64);
      const otherHex = "b".repeat(64);
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${sampleHex}`) === sampleHex,
        "Valid 64-hex refrens_session cookie extracted"
      );
      assert(
        extractSessionTokenFromCookieHeader(`theme=dark; refrens_session=${sampleHex}; lang=en`) === sampleHex,
        "Multiple unrelated cookies handled correctly"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${sampleHex}; refrens_session=${sampleHex}`) === null,
        "Duplicate identical refrens_session cookies rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${sampleHex}; refrens_session=${otherHex}`) === null,
        "Duplicate conflicting refrens_session cookies rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${"a".repeat(63)}`) === null,
        "63-char hex token rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${"a".repeat(65)}`) === null,
        "65-char hex token rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=${"g".repeat(64)}`) === null,
        "Non-hexadecimal characters rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader(`refrens_session=%61${"a".repeat(63)}`) === null,
        "Percent-encoded hex characters rejected"
      );
      assert(
        extractSessionTokenFromCookieHeader("refrens_session=bad%ZZvalue") === null,
        "Malformed percent encoding rejected"
      );
      assert(extractSessionTokenFromCookieHeader(null) === null, "Missing cookie returns null");
      assert(extractSessionTokenFromCookieHeader("other=123; refrens_session=") === null, "Empty cookie returns null");
      assert(extractSessionTokenFromCookieHeader(";;;invalidpair;;") === null, "Malformed cookie header returns null");
      assert(
        extractSessionToken(new Headers({ cookie: `a=1; refrens_session=${sampleHex}` })) === sampleHex,
        "extractSessionToken reads valid 64-hex token from Headers"
      );
      pass("2. Session cookie extraction enforces 64-hex format and rejects duplicates, percent-encoding, missing, and empty values");
    }

    // 3. Administrator bootstrap CLI tests (isolated temporary SQLite DB)
    {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "refrens-test-phase10-bootstrap-"));
      const testDbPath = path.join(tempDir, "test.db");
      const testDbUrl = `file:${testDbPath}`;

      execSync(`DATABASE_URL="${testDbUrl}" npx prisma db push --skip-generate`, {
        stdio: "pipe",
      });

      const db = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
      cleanupDb = db;

      const biz = await db.business.create({
        data: { name: "Bootstrap Test Business", currency: "MAD" },
      });

      // CLI argument validation: rejects --password, duplicate flags, missing values, and flags used as values
      for (const badArgv of [
        ["--business-id", biz.id, "--password", "SecretPass123!"],
        ["--business-id", biz.id, "-p", "SecretPass123!"],
        ["--business-id", biz.id, "--password=SecretPass123!"],
        ["--business-id", biz.id, "--business-id", biz.id],
        ["--business-id"],
        ["--business-id="],
        ["--business-id", "--email", "a@b.com"],
      ]) {
        let argRejected = false;
        try {
          parseCreateAdminArgs(badArgv);
        } catch (err) {
          argRejected = err instanceof BootstrapError && err.code === "INVALID_ARGS";
        }
        assert(argRejected, `CLI rejected invalid args: ${JSON.stringify(badArgv)}`);
      }

      // Explicit subprocess import-safety check against isolated temp DB
      const importOut = execSync(
        `DATABASE_URL="${testDbUrl}" ./node_modules/.bin/tsx -e "import { INITIAL_ADMIN_BUSINESS_ROLE } from './prisma/create-admin'; console.log('IMPORTED:' + INITIAL_ADMIN_BUSINESS_ROLE);"`,
        { encoding: "utf8" }
      );
      assert(importOut.includes("IMPORTED:OWNER"), "Subprocess import of create-admin.ts succeeded without prompting");
      assert((await db.user.count()) === 0, "Importing create-admin.ts created zero users");
      assert((await db.session.count()) === 0, "Importing create-admin.ts created zero sessions");

      // Non-existent business rejected
      let missingBizRejected = false;
      try {
        await createInitialAdmin(
          {
            name: "First Admin",
            email: "admin@bootstrap.local",
            password: "AdminPassword!2026",
            businessId: "nonexistent-biz-id",
          },
          { db }
        );
      } catch (err) {
        missingBizRejected = err instanceof BootstrapError && err.code === "BUSINESS_NOT_FOUND";
      }
      assert(missingBizRejected, "Bootstrap requires an existing Business");

      // Existing MEMBER cannot be silently promoted
      const member = await registerUser(
        {
          name: "Existing Member",
          email: "member@bootstrap.local",
          password: "MemberPassword!2026",
        },
        { db }
      );
      let memberPromoRejected = false;
      try {
        await createInitialAdmin(
          {
            name: "Attempt Promote",
            email: "member@bootstrap.local",
            password: "AdminPassword!2026",
            businessId: biz.id,
          },
          { db }
        );
      } catch (err) {
        memberPromoRejected = err instanceof BootstrapError && err.code === "USER_ALREADY_EXISTS";
      }
      assert(memberPromoRejected, "Existing MEMBER email is not promoted");
      const memberAfter = await db.user.findUnique({ where: { id: member.id } });
      assert(memberAfter?.role === USER_ROLES.MEMBER, "MEMBER role preserved");

      // Successful initial ADMIN creation
      const adminPassword = "InitialAdminPass!12";
      const created = await createInitialAdmin(
        {
          name: "Primary Admin",
          email: "  Admin@Bootstrap.Local ",
          password: adminPassword,
          businessId: biz.id,
        },
        { db }
      );

      assert(created.user.role === USER_ROLES.ADMIN, "Created user has ADMIN role");
      assert(created.user.status === USER_STATUSES.ACTIVE, "Created user has Active status");
      assert(created.user.email === "admin@bootstrap.local", "Email normalized");
      assert(
        created.membership.businessId === biz.id &&
          created.membership.role === INITIAL_ADMIN_BUSINESS_ROLE,
        "BusinessMembership created with OWNER role"
      );
      assert((await db.session.count()) === 0, "No Session created during bootstrap");

      const adminRow = await db.user.findUnique({ where: { id: created.user.id } });
      assert(
        adminRow !== null &&
          adminRow.passwordHash.startsWith("v1$scrypt$32768$8$3$") &&
          (await verifyPassword(adminPassword, adminRow.passwordHash, { limiter: authScryptLimiter })),
        "Password stored in approved scrypt hash format and verifies"
      );

      // Duplicate email / existing ADMIN cannot overwrite
      let dupAdminRejected = false;
      try {
        await createInitialAdmin(
          {
            name: "Overwrite Attempt",
            email: "admin@bootstrap.local",
            password: "DifferentAdminPass!1",
            businessId: biz.id,
          },
          { db }
        );
      } catch (err) {
        dupAdminRejected = err instanceof BootstrapError && err.code === "USER_ALREADY_EXISTS";
      }
      assert(dupAdminRejected, "Duplicate admin email rejected without overwriting");

      let secondAdminRejected = false;
      try {
        await createInitialAdmin(
          {
            name: "Second Admin",
            email: "second-admin@bootstrap.local",
            password: "SecondAdminPass!123",
            businessId: biz.id,
          },
          { db }
        );
      } catch (err) {
        secondAdminRejected = err instanceof BootstrapError && err.code === "ADMIN_ALREADY_EXISTS";
      }
      assert(secondAdminRejected, "Existing ADMIN prevents creating a second ADMIN silently");

      // Process-level CLI invocation against isolated temp DB (verifying safe CLI exit + DB persistence)
      const biz2 = await db.business.create({
        data: { name: "CLI Subprocess Business", currency: "MAD" },
      });
      // Remove existing admin only in temp DB to test full subprocess CLI path
      await db.businessMembership.deleteMany({});
      await db.user.deleteMany({ where: { role: USER_ROLES.ADMIN } });

      const cliOut = execSync(
        `DATABASE_URL="${testDbUrl}" ADMIN_EMAIL="cli-admin@bootstrap.local" ADMIN_NAME="CLI Admin" ADMIN_PASSWORD="CliAdminPassword!12" ./node_modules/.bin/tsx prisma/create-admin.ts --business-id "${biz2.id}"`,
        { encoding: "utf8" }
      );
      assert(cliOut.includes("cli-admin@bootstrap.local"), "Subprocess CLI created admin");
      assert(!cliOut.includes("CliAdminPassword"), "CLI output never contains password");
      assert((await db.session.count()) === 0, "Subprocess CLI created no sessions");

      // Concurrent initial-admin creation against SQLite: at most one ADMIN + one OWNER membership
      await db.businessMembership.deleteMany({});
      await db.user.deleteMany({ where: { role: USER_ROLES.ADMIN } });

      const raceResults = await Promise.allSettled([
        createInitialAdmin(
          {
            name: "Race Admin 1",
            email: "race1@bootstrap.local",
            password: "RaceAdminPassword!1",
            businessId: biz2.id,
          },
          { db }
        ),
        createInitialAdmin(
          {
            name: "Race Admin 2",
            email: "race2@bootstrap.local",
            password: "RaceAdminPassword!2",
            businessId: biz2.id,
          },
          { db }
        ),
      ]);
      const raceOk = raceResults.filter((r) => r.status === "fulfilled").length;
      const raceFail = raceResults.filter((r) => r.status === "rejected").length;
      assert(raceOk === 1 && raceFail === 1, `Expected 1 ok / 1 rejected in concurrent bootstrap, got ${raceOk}/${raceFail}`);
      assert((await db.user.count({ where: { role: USER_ROLES.ADMIN } })) === 1, "Exactly one ADMIN exists after competing bootstrap attempts");
      assert((await db.businessMembership.count({ where: { role: INITIAL_ADMIN_BUSINESS_ROLE } })) === 1, "Exactly one OWNER membership exists after competing bootstrap attempts");

      const integrityRows = await db.$queryRawUnsafe<Array<{ integrity_check: string }>>(
        "PRAGMA integrity_check"
      );
      assert(
        integrityRows.length === 1 && integrityRows[0].integrity_check === "ok",
        "Isolated test SQLite DB passes PRAGMA integrity_check"
      );

      pass("3. Administrator bootstrap CLI tests (import safety, arg validation, OWNER membership, concurrency, subprocess CLI) passed");
    }

    console.log(`\n===============================================================================`);
    console.log(`ALL ${passed}/${passed} WP2.2.4-R1 CSRF, COOKIE & BOOTSTRAP TESTS PASSED!`);
    console.log(`===============================================================================`);
  } catch (err) {
    testError = err;
  } finally {
    if (prevAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = prevAppBaseUrl;
    if (prevAllowedOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevAllowedOrigins;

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
