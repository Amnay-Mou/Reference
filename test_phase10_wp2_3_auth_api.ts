import { execSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";

const DEV_DB_PATH = "prisma/dev.db";
const TRUSTED_ORIGIN = "http://localhost:3000";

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
  console.log("PHASE 10 WP2.3-P1: AUTHENTICATION API INTEGRATION TESTS");
  console.log("===============================================================================");

  const initialDevDb = getDevDbStats();
  const prevDatabaseUrl = process.env.DATABASE_URL;
  const prevAppBaseUrl = process.env.APP_BASE_URL;
  const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
  const prevGlobalPrisma = globalForPrisma.prisma;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refrens-wp2-3-auth-api-"));
  const testDbPath = path.join(tmpDir, "test.db");
  const testDbUrl = `file:${testDbPath}`;

  let testPrisma: PrismaClient | undefined;

  try {
    // Provision isolated SQLite DB from existing schema without touching dev.db
    execSync(`DATABASE_URL="${testDbUrl}" npx prisma db push --skip-generate`, {
      stdio: "pipe",
    });

    process.env.DATABASE_URL = testDbUrl;
    process.env.APP_BASE_URL = TRUSTED_ORIGIN;

    testPrisma = new PrismaClient({
      datasources: { db: { url: testDbUrl } },
    });
    globalForPrisma.prisma = testPrisma;

    // Dynamically import route handlers & auth helpers AFTER binding globalThis.prisma
    const { POST: loginPost } = await import("./src/app/api/auth/login/route");
    const { POST: logoutPost } = await import("./src/app/api/auth/logout/route");
    const { GET: meGet } = await import("./src/app/api/auth/me/route");
    const {
      SESSION_COOKIE_NAME,
      USER_ROLES,
      USER_STATUSES,
      hashSessionToken,
    } = await import("./src/lib/auth");
    const { hashPassword } = await import("./src/lib/password");

    // Seed isolated test users (Active admin + Active member)
    const testPassword = "TestPassword#2026!Secure";
    const passwordHash = await hashPassword(testPassword);

    const activeUser = await testPrisma.user.create({
      data: {
        name: "Alice Admin",
        email: "alice@example.test",
        passwordHash,
        role: USER_ROLES.ADMIN,
        status: USER_STATUSES.ACTIVE,
      },
    });

    const otherUser = await testPrisma.user.create({
      data: {
        name: "Bob Member",
        email: "bob@example.test",
        passwordHash,
        role: USER_ROLES.MEMBER,
        status: USER_STATUSES.ACTIVE,
      },
    });

    // Create an unrelated session for Bob to verify logout never deletes other sessions
    const bobToken = crypto.randomBytes(32).toString("hex");
    const bobSession = await testPrisma.session.create({
      data: {
        tokenHash: hashSessionToken(bobToken),
        userId: otherUser.id,
        idleExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // -------------------------------------------------------------------------
    // B. LOGIN TESTS (POST /api/auth/login)
    // -------------------------------------------------------------------------
    console.log("\n--- Login Endpoint Tests ---");

    // B1. Invalid CSRF Origin rejected (403)
    const badOriginReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example.com",
      },
      body: JSON.stringify({ email: activeUser.email, password: testPassword }),
    });
    const badOriginRes = await loginPost(badOriginReq);
    assert(badOriginRes.status === 403, `Expected 403 for untrusted Origin, got ${badOriginRes.status}`);
    assert(!badOriginRes.cookies.get(SESSION_COOKIE_NAME), "No session cookie should be set on CSRF failure");
    pass("Login rejects untrusted Origin with 403 and no cookie");

    // B2. Missing Origin and Referer rejected (403)
    const missingOriginReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: activeUser.email, password: testPassword }),
    });
    const missingOriginRes = await loginPost(missingOriginReq);
    assert(missingOriginRes.status === 403, `Expected 403 for missing Origin/Referer, got ${missingOriginRes.status}`);
    pass("Login rejects missing Origin and Referer with 403");

    // B3. Malformed JSON rejected (400)
    const badJsonReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: TRUSTED_ORIGIN,
      },
      body: "{not-valid-json",
    });
    const badJsonRes = await loginPost(badJsonReq);
    assert(badJsonRes.status === 400, `Expected 400 for malformed JSON, got ${badJsonRes.status}`);
    pass("Login rejects malformed JSON with 400");

    // B4. Missing or non-string credentials rejected (400) without leaking password
    const nonStringReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: TRUSTED_ORIGIN,
      },
      body: JSON.stringify({ email: { nested: "obj" }, password: [123] }),
    });
    const nonStringRes = await loginPost(nonStringReq);
    const nonStringText = await nonStringRes.text();
    assert(nonStringRes.status === 400, `Expected 400 for non-string credentials, got ${nonStringRes.status}`);
    assert(!nonStringText.includes("passwordHash") && !nonStringText.includes("123"), "Error must not echo input credentials");
    pass("Login rejects non-string credentials with 400 without echoing values");

    // B5. Invalid credentials do not create a session and do not reveal email existence
    const sessionsBeforeBadLogin = await testPrisma.session.count();
    const wrongPassReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: TRUSTED_ORIGIN,
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({ email: activeUser.email, password: "WrongPassword#12345" }),
    });
    const wrongPassRes = await loginPost(wrongPassReq);
    const wrongPassBody = await wrongPassRes.json();
    assert(wrongPassRes.status === 401, `Expected 401 for wrong password, got ${wrongPassRes.status}`);
    assert(!wrongPassRes.cookies.get(SESSION_COOKIE_NAME), "No cookie set on invalid credentials");
    assert((await testPrisma.session.count()) === sessionsBeforeBadLogin, "Failed login must not create a session");

    const unknownUserReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: TRUSTED_ORIGIN,
        "x-forwarded-for": "203.0.113.11",
      },
      body: JSON.stringify({ email: "nobody@example.test", password: "WrongPassword#12345" }),
    });
    const unknownUserRes = await loginPost(unknownUserReq);
    const unknownUserBody = await unknownUserRes.json();
    assert(unknownUserRes.status === 401, `Expected 401 for unknown user, got ${unknownUserRes.status}`);
    assert(wrongPassBody.error === unknownUserBody.error, "Error message must be identical for unknown user vs wrong password");
    pass("Invalid credentials return uniform 401 without creating a session");

    // B6. Valid credentials return 200, create DB session, set cookie, and omit token/hash
    const validLoginReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: TRUSTED_ORIGIN,
        "x-forwarded-for": "203.0.113.12",
        "user-agent": "WP2.3-Test-Agent/1.0",
      },
      body: JSON.stringify({ email: activeUser.email, password: testPassword }),
    });
    const validLoginRes = await loginPost(validLoginReq);
    const validLoginText = await validLoginRes.text();
    const validLoginJson = JSON.parse(validLoginText);

    assert(validLoginRes.status === 200, `Expected 200 on valid login, got ${validLoginRes.status}`);
    assert(validLoginJson.success === true, "Login JSON should indicate success");
    assert(validLoginJson.user?.id === activeUser.id, "Login JSON should include safe user id");
    assert(!("token" in validLoginJson) && !("passwordHash" in validLoginJson.user), "JSON body must not expose token or passwordHash");

    const setCookie = validLoginRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(setCookie && /^[0-9a-f]{64}$/i.test(setCookie.value)), "Session cookie must be 64-char hex token");
    assert(setCookie!.httpOnly === true, "Session cookie must be httpOnly");
    assert(setCookie!.sameSite === "lax", "Session cookie must be sameSite=lax");
    assert(setCookie!.path === "/", "Session cookie path must be /");
    assert(setCookie!.secure === (process.env.NODE_ENV === "production"), "Session cookie secure flag must match NODE_ENV");
    assert(!validLoginText.includes(setCookie!.value), "Raw session token must never appear in JSON body");

    const aliceToken = setCookie!.value;
    const aliceSession = await testPrisma.session.findUnique({
      where: { tokenHash: hashSessionToken(aliceToken) },
    });
    assert(Boolean(aliceSession && aliceSession.userId === activeUser.id), "Database-backed session must exist for Alice");
    pass("Valid login creates DB session, sets secure cookie, and omits token/hashes from JSON");

    // -------------------------------------------------------------------------
    // D. SESSION INSPECTION TESTS (GET /api/auth/me)
    // -------------------------------------------------------------------------
    console.log("\n--- Session Inspection (/api/auth/me) Tests ---");

    // D1. Valid session returns safe user info without sensitive fields
    const meValidReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, {
      method: "GET",
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${aliceToken}`,
      },
    });
    const meValidRes = await meGet(meValidReq);
    const meValidText = await meValidRes.text();
    const meValidJson = JSON.parse(meValidText);

    assert(meValidRes.status === 200, `Expected 200 for valid /api/auth/me, got ${meValidRes.status}`);
    assert(meValidJson.user?.id === activeUser.id, "Returned user ID must match");
    assert(meValidJson.user?.email === activeUser.email, "Returned email must match");
    assert(meValidJson.user?.role === USER_ROLES.ADMIN, "Returned role must match");
    assert(meValidJson.user?.status === USER_STATUSES.ACTIVE, "Returned status must match");
    assert(!meValidText.includes("passwordHash") && !meValidText.includes("tokenHash") && !meValidText.includes(aliceToken), "Response must never include passwordHash, token, or tokenHash");
    pass("GET /api/auth/me returns minimal safe user representation");

    // D2. Missing cookie -> 401 JSON (no redirect)
    const meMissingRes = await meGet(new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, { method: "GET" }));
    assert(meMissingRes.status === 401, `Expected 401 for missing cookie, got ${meMissingRes.status}`);
    assert(!meMissingRes.headers.get("location"), "Must not redirect");
    pass("GET /api/auth/me returns 401 JSON on missing cookie");

    // D3. Malformed cookie -> 401
    const meMalformedRes = await meGet(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=not-a-64-hex-token` },
      })
    );
    assert(meMalformedRes.status === 401, `Expected 401 for malformed cookie, got ${meMalformedRes.status}`);
    pass("GET /api/auth/me returns 401 on malformed cookie");

    // D4. Unknown / invalid session token -> 401
    const fakeToken = crypto.randomBytes(32).toString("hex");
    const meUnknownRes = await meGet(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${fakeToken}` },
      })
    );
    assert(meUnknownRes.status === 401, `Expected 401 for unknown session token, got ${meUnknownRes.status}`);
    pass("GET /api/auth/me returns 401 on unknown session token");

    // D5. Expired session -> 401
    const expiredToken = crypto.randomBytes(32).toString("hex");
    await testPrisma.session.create({
      data: {
        tokenHash: hashSessionToken(expiredToken),
        userId: activeUser.id,
        idleExpiresAt: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const meExpiredRes = await meGet(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${expiredToken}` },
      })
    );
    assert(meExpiredRes.status === 401, `Expected 401 for expired session, got ${meExpiredRes.status}`);
    pass("GET /api/auth/me returns 401 on expired session");

    // -------------------------------------------------------------------------
    // C. LOGOUT TESTS (POST /api/auth/logout)
    // -------------------------------------------------------------------------
    console.log("\n--- Logout Endpoint Tests ---");

    // C1. Invalid CSRF Origin rejected (403) and does NOT invalidate Alice's session
    const logoutBadOriginRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          cookie: `${SESSION_COOKIE_NAME}=${aliceToken}`,
        },
      })
    );
    assert(logoutBadOriginRes.status === 403, `Expected 403 on logout CSRF failure, got ${logoutBadOriginRes.status}`);
    const stillExists = await testPrisma.session.findUnique({ where: { id: aliceSession!.id } });
    assert(Boolean(stillExists), "CSRF failure must NOT invalidate existing session");
    pass("Logout rejects untrusted Origin with 403 without revoking session");

    // C1b. Malformed cookie with trusted Origin returns 200, clears cookie, preserves Alice & Bob sessions
    const logoutMalformedRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          origin: TRUSTED_ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=malformed!cookie@value`,
        },
      })
    );
    assert(logoutMalformedRes.status === 200, `Expected 200 for malformed cookie logout, got ${logoutMalformedRes.status}`);
    const malformedClearedCookie = logoutMalformedRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(malformedClearedCookie), "Malformed cookie logout must set clearing cookie");
    assert(malformedClearedCookie!.value === "", "Cleared cookie value must be empty");
    assert(malformedClearedCookie!.maxAge === 0, "Cleared cookie must have maxAge=0");
    assert((await testPrisma.session.findUnique({ where: { id: aliceSession!.id } })) !== null, "Alice session must remain intact on malformed cookie logout");
    assert((await testPrisma.session.findUnique({ where: { id: bobSession.id } })) !== null, "Bob session must remain intact on malformed cookie logout");
    pass("Logout with malformed cookie returns 200, clears cookie, and preserves existing sessions");

    // C1c. Unknown syntactically valid 64-hex token returns 200, clears cookie, preserves existing sessions
    const unknownValidToken = crypto.randomBytes(32).toString("hex");
    const logoutUnknownValidRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          origin: TRUSTED_ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=${unknownValidToken}`,
        },
      })
    );
    assert(logoutUnknownValidRes.status === 200, `Expected 200 for unknown valid token logout, got ${logoutUnknownValidRes.status}`);
    const unknownClearedCookie = logoutUnknownValidRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(unknownClearedCookie), "Unknown valid token logout must set clearing cookie");
    assert(unknownClearedCookie!.value === "", "Cleared cookie value must be empty");
    assert(unknownClearedCookie!.maxAge === 0, "Cleared cookie must have maxAge=0");
    assert((await testPrisma.session.findUnique({ where: { id: aliceSession!.id } })) !== null, "Alice session must remain intact on unknown token logout");
    assert((await testPrisma.session.findUnique({ where: { id: bobSession.id } })) !== null, "Bob session must remain intact on unknown token logout");
    pass("Logout with unknown valid 64-hex token returns 200, clears cookie, and preserves existing sessions");

    // C1d. Identical duplicate cookies with trusted Origin return 200, clear cookie, preserve Alice & Bob sessions
    const identicalDupCookieHeader = `${SESSION_COOKIE_NAME}=${aliceToken}; ${SESSION_COOKIE_NAME}=${aliceToken}`;
    const logoutIdenticalDupReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
      method: "POST",
      headers: {
        origin: TRUSTED_ORIGIN,
        cookie: identicalDupCookieHeader,
      },
    });
    const logoutIdenticalDupRes = await logoutPost(logoutIdenticalDupReq);
    const logoutIdenticalDupJson = await logoutIdenticalDupRes.json();
    assert(logoutIdenticalDupRes.status === 200, `Expected 200 for identical duplicate cookies logout, got ${logoutIdenticalDupRes.status}`);
    assert(logoutIdenticalDupJson.success === true, "Identical duplicate cookies logout JSON should indicate success");
    const identicalDupClearedCookie = logoutIdenticalDupRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(identicalDupClearedCookie), "Identical duplicate cookies logout must set clearing cookie");
    assert(identicalDupClearedCookie!.value === "", "Cleared cookie value must be empty");
    assert(identicalDupClearedCookie!.maxAge === 0, "Cleared cookie must have maxAge=0");
    assert((await testPrisma.session.findUnique({ where: { id: aliceSession!.id } })) !== null, "Alice session must remain intact on identical duplicate cookies logout");
    assert((await testPrisma.session.findUnique({ where: { id: bobSession.id } })) !== null, "Bob session must remain intact on identical duplicate cookies logout");
    pass("Logout with identical duplicate cookies returns 200, clears cookie, and preserves existing sessions");

    // C1e. Conflicting duplicate cookies with trusted Origin return 200, clear cookie, preserve Alice & Bob sessions
    const conflictingDupCookieHeader = `${SESSION_COOKIE_NAME}=${aliceToken}; ${SESSION_COOKIE_NAME}=${bobToken}`;
    const logoutConflictingDupReq = new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
      method: "POST",
      headers: {
        origin: TRUSTED_ORIGIN,
        cookie: conflictingDupCookieHeader,
      },
    });
    const logoutConflictingDupRes = await logoutPost(logoutConflictingDupReq);
    const logoutConflictingDupJson = await logoutConflictingDupRes.json();
    assert(logoutConflictingDupRes.status === 200, `Expected 200 for conflicting duplicate cookies logout, got ${logoutConflictingDupRes.status}`);
    assert(logoutConflictingDupJson.success === true, "Conflicting duplicate cookies logout JSON should indicate success");
    const conflictingDupClearedCookie = logoutConflictingDupRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(conflictingDupClearedCookie), "Conflicting duplicate cookies logout must set clearing cookie");
    assert(conflictingDupClearedCookie!.value === "", "Cleared cookie value must be empty");
    assert(conflictingDupClearedCookie!.maxAge === 0, "Cleared cookie must have maxAge=0");
    assert((await testPrisma.session.findUnique({ where: { id: aliceSession!.id } })) !== null, "Alice session must remain intact on conflicting duplicate cookies logout");
    assert((await testPrisma.session.findUnique({ where: { id: bobSession.id } })) !== null, "Bob session must remain intact on conflicting duplicate cookies logout");
    pass("Logout with conflicting duplicate cookies returns 200, clears cookie, and preserves existing sessions");

    // C2. Valid logout invalidates Alice's DB session, clears cookie, leaves Bob's session intact
    const logoutValidRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          origin: TRUSTED_ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=${aliceToken}`,
        },
      })
    );
    const logoutValidText = await logoutValidRes.text();
    assert(logoutValidRes.status === 200, `Expected 200 on valid logout, got ${logoutValidRes.status}`);
    assert(!logoutValidText.includes(aliceToken), "Logout response must not contain session token");

    const clearedCookie = logoutValidRes.cookies.get(SESSION_COOKIE_NAME);
    assert(Boolean(clearedCookie), "Logout must set clearing cookie");
    assert(clearedCookie!.value === "", "Cleared cookie value must be empty");
    assert(clearedCookie!.maxAge === 0, "Cleared cookie must have maxAge=0");
    assert(clearedCookie!.httpOnly === true && clearedCookie!.sameSite === "lax" && clearedCookie!.path === "/", "Cleared cookie attributes must match config");

    assert((await testPrisma.session.findUnique({ where: { id: aliceSession!.id } })) === null, "Alice session must be deleted from DB");
    assert((await testPrisma.session.findUnique({ where: { id: bobSession.id } })) !== null, "Unrelated Bob session must remain intact");
    pass("Valid logout deletes Alice session, clears cookie, and preserves unrelated sessions");

    // D6. Revoked/deleted session now returns 401 on /api/auth/me
    const meRevokedRes = await meGet(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/me`, {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${aliceToken}` },
      })
    );
    assert(meRevokedRes.status === 401, `Expected 401 after session logout, got ${meRevokedRes.status}`);
    pass("GET /api/auth/me returns 401 after session revocation");

    // C3. Idempotent logout with no session cookie (still requires valid CSRF)
    const logoutNoCookieRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: TRUSTED_ORIGIN },
      })
    );
    assert(logoutNoCookieRes.status === 200, `Expected 200 for idempotent logout without cookie, got ${logoutNoCookieRes.status}`);
    pass("Logout without session cookie behaves safely and idempotently");

    const logoutNoCookieBadCsrfRes = await logoutPost(
      new NextRequest(`${TRUSTED_ORIGIN}/api/auth/logout`, {
        method: "POST",
      })
    );
    assert(logoutNoCookieBadCsrfRes.status === 403, `Expected 403 when CSRF fails even without cookie, got ${logoutNoCookieBadCsrfRes.status}`);
    pass("CSRF failure on logout is not bypassed by absence of session cookie");

    // -------------------------------------------------------------------------
    // E. ACTIVE DEV DATABASE PRESERVATION CHECK
    // -------------------------------------------------------------------------
    const finalDevDb = getDevDbStats();
    assert(
      finalDevDb.size === initialDevDb.size && finalDevDb.sha256 === initialDevDb.sha256,
      "Active prisma/dev.db was modified during isolated test run!"
    );
    pass("Active prisma/dev.db remained 100% byte-for-byte unchanged");

    console.log(`\n===============================================================================`);
    console.log(`ALL ${passed} WP2.3-P1 AUTH API INTEGRATION TESTS PASSED`);
    console.log(`===============================================================================`);
  } finally {
    if (testPrisma) {
      await testPrisma.$disconnect().catch(() => {});
    }
    globalForPrisma.prisma = prevGlobalPrisma;
    if (prevDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDatabaseUrl;
    }
    if (prevAppBaseUrl === undefined) {
      delete process.env.APP_BASE_URL;
    } else {
      process.env.APP_BASE_URL = prevAppBaseUrl;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error("TEST SUITE FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
