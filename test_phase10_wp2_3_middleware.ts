import * as crypto from "node:crypto";
import { NextRequest } from "next/server";
import { middleware } from "./src/middleware";
import { SESSION_COOKIE_NAME, sanitizeNextPath } from "./src/lib/session-cookie";

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

let passed = 0;
function pass(label: string) {
  passed++;
  console.log(`  [PASS ${passed}] ${label}`);
}

function run() {
  console.log("===============================================================================");
  console.log("PHASE 10 WP2.3: MIDDLEWARE & REDIRECT SAFETY TESTS");
  console.log("===============================================================================");

  const validToken = crypto.randomBytes(32).toString("hex");
  const validToken2 = crypto.randomBytes(32).toString("hex");

  // 1. Missing cookie on protected page -> 307 redirect to /login?next=...
  const r1 = middleware(new NextRequest("http://localhost:3000/invoices?status=Overdue"));
  assert(r1.status === 307, `Expected 307, got ${r1.status}`);
  assert(
    r1.headers.get("location") === "http://localhost:3000/login?next=%2Finvoices%3Fstatus%3DOverdue",
    `Unexpected redirect location: ${r1.headers.get("location")}`
  );
  pass("Missing cookie on protected page redirects to /login with encoded next path");

  // 2. Malformed cookie on protected page -> 307 redirect
  const r2 = middleware(
    new NextRequest("http://localhost:3000/clients", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=bad-cookie-value` },
    })
  );
  assert(r2.status === 307, `Expected 307 for malformed cookie, got ${r2.status}`);
  pass("Malformed cookie on protected page redirects to /login");

  // 3. Duplicate cookies (identical & conflicting) -> 307 redirect
  const r3a = middleware(
    new NextRequest("http://localhost:3000/clients", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}; ${SESSION_COOKIE_NAME}=${validToken}` },
    })
  );
  assert(r3a.status === 307, "Identical duplicate cookies must redirect");
  const r3b = middleware(
    new NextRequest("http://localhost:3000/clients", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}; ${SESSION_COOKIE_NAME}=${validToken2}` },
    })
  );
  assert(r3b.status === 307, "Conflicting duplicate cookies must redirect");
  pass("Duplicate identical & conflicting cookies rejected by middleware");

  // 4. Valid-format cookie -> passes through middleware (NextResponse.next())
  const r4 = middleware(
    new NextRequest("http://localhost:3000/invoices", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}` },
    })
  );
  assert(r4.status === 200 && !r4.headers.get("location"), "Valid-format cookie should pass middleware");
  pass("Valid-format 64-hex cookie passes middleware");

  // 5. Public /login route -> allowed without cookie
  const r5 = middleware(new NextRequest("http://localhost:3000/login"));
  assert(r5.status === 200 && !r5.headers.get("location"), "/login must be accessible without cookie");
  pass("Public /login route accessible without cookie");

  // 6. Unauthenticated API / uploads -> 401 JSON (never HTML redirect)
  const r6a = middleware(new NextRequest("http://localhost:3000/api/invoices"));
  assert(r6a.status === 401 && !r6a.headers.get("location"), "Unauthenticated /api/invoices must return 401 JSON");
  const r6b = middleware(new NextRequest("http://localhost:3000/uploads/logos/test.png"));
  assert(r6b.status === 401 && !r6b.headers.get("location"), "Unauthenticated /uploads/* must return 401 JSON");
  pass("Unauthenticated /api/* and /uploads/* return 401 JSON without redirect");

  // 7. Cron, Auth APIs, and static assets -> excluded
  const r7a = middleware(new NextRequest("http://localhost:3000/api/recurring-invoices/process", { method: "POST" }));
  assert(r7a.status === 200, "Cron endpoint must be exempt from session middleware");
  const r7b = middleware(new NextRequest("http://localhost:3000/api/auth/login", { method: "POST" }));
  assert(r7b.status === 200, "/api/auth/* must be exempt from session middleware");
  const r7c = middleware(new NextRequest("http://localhost:3000/_next/static/chunk.js"));
  assert(r7c.status === 200, "/_next/static/* must be exempt");
  const r7d = middleware(new NextRequest("http://localhost:3000/favicon.ico"));
  assert(r7d.status === 200, "/favicon.ico must be exempt");
  pass("Cron, /api/auth/*, and static assets are properly excluded");

  // 8. Safe and unsafe next parameter sanitization
  assert(sanitizeNextPath("/invoices?status=Draft") === "/invoices?status=Draft", "Preserves valid internal path + query");
  assert(sanitizeNextPath("https://evil.com") === "/", "Rejects external URL");
  assert(sanitizeNextPath("//evil.com") === "/", "Rejects protocol-relative URL");
  assert(sanitizeNextPath("/\\evil.com") === "/", "Rejects backslash path");
  assert(sanitizeNextPath("javascript:alert(1)") === "/", "Rejects javascript: URI");
  assert(sanitizeNextPath("/login?next=/") === "/", "Rejects /login self-redirect");
  pass("sanitizeNextPath preserves safe paths and rejects unsafe redirect targets");

  console.log(`\nALL ${passed} MIDDLEWARE & REDIRECT TESTS PASSED`);
}

run();
