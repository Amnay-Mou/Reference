# Phase 10 — WP2.1: Final Authentication Specification

**Project:** `/home/amnay/refrens-reconstruction`  
**Status:** Final Specification — Pending Human Approval for WP2.2  
**Supersedes:** WP2.1, WP2.1.1, WP2.1.2, WP2.1.3, WP2.1.4, WP2.1.5, WP2.1.6, and WP2.1.7 working drafts

---

## Change Summary: WP2.1.8 Active-`scrypt` Reservation Lifecycle (`RESERVED` → `VERIFYING` → `FAILED`)

1. **Separated Queue Waiting (`RESERVED`) from Active `scrypt` (`VERIFYING`):** Added `VERIFYING` state and `processInstanceId` (`crypto.randomUUID()` per process startup) to `LoginAttemptReservation`. `VERIFYING` rows are never deleted by ordinary expired-row cleanup and remain counted until the `scrypt` Promise settles.
2. **Atomic State Transitions & Disconnect Handling:** Enforced conditional `RESERVED` → `VERIFYING` (`count === 1`) before dispatching `scrypt`, kept semaphore + `VERIFYING` row until `scrypt` settles even on HTTP disconnect, skipped `Session` creation if client disconnected (`req.signal.aborted`), and placed `Session.create` + `VERIFYING` deletion in the same atomic transaction on connected success.
3. **Crash Recovery & Multi-Instance Limitation:** Documented `processInstanceId`-based startup recovery (converting dead-process `VERIFYING` rows to 15m `FAILED` only in single-instance mode), explicitly disabled automatic foreign-process cleanup under multi-instance/rolling restarts, and provided a manual CLI recovery procedure.

---

## Change Summary: WP2.1.7 Expiry, Failure-Accounting & Semaphore Lifetime Corrections

1. **Prevented Limit Overflow on Expired Reservations:** Removed blind `FAILED` row insertion when a reservation expires; added a mandatory **pre-`scrypt` lease renewal** (`expiresAt = now + 3m`, checking `count === 1`) immediately after acquiring the semaphore slot, plus a **capacity-checked atomic insert fallback** in Transaction 2 so active counts can never exceed `15` (IP) or `5` (IP+email).
2. **`scrypt` Lifetime & Semaphore Ownership:** Verified Node `v24.22.2` `crypto.scrypt` has no cancellation API; mandated that semaphore slots remain held in `finally` until the underlying `scrypt` Promise settles (even if the HTTP request times out).
3. **Verified Insert-First SQLite Semantics:** Confirmed `create()` as the first statement in `prisma.$transaction` acquires SQLite's write lock before `count()`, documented Prisma `6.4.1` `P2034`/`P1008`/`SQLITE_BUSY` error handling, bounded retries, and fail-closed `503`.

---

## Change Summary: WP2.1.6 Reservation Lifecycle, SQLite Transaction & CSRF Precedence Verification

1. **Reservation TTL & `scrypt` Queue Bounds:** Added explicit `scrypt` semaphore queue limits (`maxConcurrent = 4`, `maxQueue = 16`, `queueTimeout = 10s`), `RESERVED` TTL (`3 minutes`), pre-`scrypt` lease validity check, and Transaction 2 `count === 1` ownership enforcement (preventing expired/missing reservations from bypassing rate limits or issuing sessions).
2. **Verified Prisma `6.4.1` SQLite Transaction Semantics:** Documented that `prisma.$transaction` issues `DEFERRED` `BEGIN` (not `BEGIN IMMEDIATE`), specified the **Insert-First + Count-Verify** pattern inside `prisma.$transaction` to force immediate SQLite write-lock acquisition before reading counts, plus bounded `SQLITE_BUSY`/`P2034` retry and zero DB transactions held during `scrypt`.
3. **Unambiguous CSRF Header Precedence:** Clarified that when `Origin` is present, `Referer` never overrides it; `Referer` is evaluated only when `Origin` is absent; missing both or malformed/`"null"` headers always return `403`.

---

## Change Summary: WP2.1.5 Rate-Limit Concurrency Correction

- Replaced the shared `LoginRateLimit` counter and unsafe post-login counter clearing/decrement logic with **`LoginAttemptReservation`**, tracking each login request by its own unique `reservationId` (`RESERVED` → `FAILED` or deleted on success) across two short SQLite write transactions with zero locks held during `scrypt`.

---

## Change Summary: WP2.1.4 Technical Clarifications Incorporated

1. **Correction 1 (`scrypt` Memory):** Clarified that principal memory is approximately `128 × N × r` bytes (~32 MiB), `p = 3` is the parallelization parameter affecting computational work (removed "three sequential mixing passes"), and semaphore peak memory (including Node/V8/Prisma overhead) must be benchmarked on the target host.
2. **Correction 2 (Atomic Login Rate Limiting):** Specified the exact SQLite `BEGIN IMMEDIATE` / single-writer atomic **reserve-before-verify** algorithm for `ip` and `ip + email` counters, concurrent request serialization, failed-password retention, and safe release/clearing on valid login without creating bypasses or accidental lockouts.
3. **Correction 3 (`BusinessMembership` Definition):** Explicitly defined that an existing `BusinessMembership` row represents active membership and deleting the row revokes access (no `BusinessMembership.status` column needed); updated all references accordingly.
4. **Correction 4 (Backup Restoration Scope):** Verified in `src/lib/backup-service.ts` that `replace` restore supports **exactly one `Business`** (`data.business: any | null`), documented that single-business constraint, and specified deterministic membership/session reconnection.
5. **Correction 5 (CSRF Header Matrix):** Explicitly defined all 5 `Origin` / `Referer` cases (including rejecting when both are absent or either is malformed), never trusting `Host` / `X-Forwarded-Host`, while keeping `POST /api/recurring-invoices/process` on `CRON_SECRET`.

1. **Password Hashing (`scrypt`):** Updated parallelization parameter from `p = 1` to **`p = 3`** (`N = 32768, r = 8, p = 3, keylen = 64, maxmem = 64 MiB`) to align with OWASP `scrypt` guidance, and added mandatory target-environment benchmarking requirements.
2. **Rate Limiting Ordering:** Explicitly mandated that IP and IP+email rate-limit checks execute **before** expensive `scrypt` password verification, using atomic SQLite updates, normalized emails, and `TRUST_PROXY=true` gating.
3. **Business Authorization:** Explicitly separated global `User.role` from business-scoped `BusinessMembership.role`, and mandated validation of session, active user, active business existence, and active membership on every protected request (never trusting client-supplied business IDs alone).
4. **CSRF Protection:** Replaced arbitrary `Host`-header trust with strict origin comparison against configured trusted application origin (`APP_BASE_URL` / explicit `ALLOWED_ORIGINS`), covering browser `POST`, `PUT`, `PATCH`, and `DELETE` requests while keeping `POST /api/recurring-invoices/process` on `CRON_SECRET`.
5. **Admin Provisioning CLI:** Mandated explicit Business identification and verification (never silently picking `findFirst()`), minimum 12-character password, masked stdin/env input, and duplicate-admin protection.
6. **WP2.2–WP2.5 Implementation Boundaries:** Realigned exact boundaries: WP2.2 (Foundation), WP2.3 (Enforcement + Login/Logout routes & UI), WP2.4 (Business Ownership & Authorization), WP2.5 (Testing & Regression), with Private Upload Migration confirmed in WP3.

---

## 1. Final Architecture Overview

- **Model:** Custom server-side database sessions backed by SQLite + Prisma (`User`, `Session`, `BusinessMembership`, `LoginAttemptReservation`) using Node.js built-in `crypto` (zero new runtime dependencies).
- **Initial Scope:** Single administrator account (`User.role = "ADMIN"`), no public registration/signup, full login/logout, and server-managed revocable sessions.
- **Two-Layer Defense:**
  1. **Edge Middleware (`src/middleware.ts`):** Fast cookie-presence pre-check redirecting unauthenticated page navigations to `/login` and returning `401` on `/api/*` (excluding `/login`, `/api/auth/login`, `/api/auth/logout`, and `/api/recurring-invoices/process`).
  2. **Node-Runtime Enforcement (`requireAuth(req)`):** Executed inside **every** protected route handler. Validates `Session.tokenHash`, `expiresAt`, `idleExpiresAt`, `User.status === "Active"`, active `Business` existence, and `BusinessMembership` existence. Middleware alone is never sufficient.
- **External Cron Isolation:** `POST /api/recurring-invoices/process` continues using `verifyCronAuthorization()` (`Authorization: Bearer <CRON_SECRET>`). Manual UI batch processing (`PUT /api/recurring-invoices` `action: "process-due"`) uses `requireAuth(req)` + CSRF protection.

---

## 2. Prisma Model Design (Additive Migration in WP2.2)

```prisma
model User {
  id           String    @id @default(cuid())
  email        String    @unique
  name         String
  passwordHash String
  role         String    @default("ADMIN")   // Global role: ADMIN | MEMBER
  status       String    @default("Active")  // Active | Disabled
  lastLoginAt  DateTime?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  sessions     Session[]
  memberships  BusinessMembership[]
}

model Session {
  id               String    @id @default(cuid())
  tokenHash        String    @unique
  userId           String
  user             User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  activeBusinessId String?
  activeBusiness   Business? @relation(fields: [activeBusinessId], references: [id], onDelete: SetNull)
  ipAddress        String?
  userAgent        String?
  createdAt        DateTime  @default(now())
  lastSeenAt       DateTime  @default(now())
  idleExpiresAt    DateTime
  expiresAt        DateTime

  @@index([userId])
  @@index([expiresAt])
}

model BusinessMembership {
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  businessId String
  business   Business @relation(fields: [businessId], references: [id], onDelete: Cascade)
  role       String   @default("OWNER") // Business role: OWNER | ADMIN | STAFF | VIEWER
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@unique([userId, businessId])
}

model LoginAttemptReservation {
  id                String   @id @default(cuid())
  ipKey             String   // "ip:<addr>"
  ipEmailKey        String   // "ip_email:<addr>:<normalizedEmail>"
  state             String   @default("RESERVED") // RESERVED | VERIFYING | FAILED
  processInstanceId String?  // Per-process crypto.randomUUID() generated at startup
  createdAt         DateTime @default(now())
  expiresAt         DateTime // Short queue TTL while RESERVED (30s); 15m window when FAILED
  updatedAt         DateTime @updatedAt

  @@index([ipKey, state, expiresAt])
  @@index([ipEmailKey, state, expiresAt])
  @@index([state, processInstanceId])
  @@index([expiresAt])
}
```
*(Plus reverse relations `sessions Session[]` and `memberships BusinessMembership[]` on `Business`.)*

---

## 3. Password Hashing Configuration

- **Algorithm:** Asynchronous Node.js `crypto.scrypt` (`util.promisify(crypto.scrypt)`).
- **OWASP-Listed Parameters:**
  - `N = 32768` (`2^15`)
  - `r = 8`
  - `p = 3`
  - `keylen = 64` bytes (512-bit derived key)
  - `maxmem = 64 * 1024 * 1024` (64 MiB — explicitly set because Node's default 32 MiB limit is right at `128 * N * r = 32 MiB`)
- **Salt & Format:** Fresh 16-byte `crypto.randomBytes(16)` per password, stored in versioned format:
  `v1$scrypt$32768$8$3$<saltHex>$<derivedKeyHex>`
- **Verification:** Parse version and parameters, derive asynchronously, and compare with `crypto.timingSafeEqual` after verifying equal buffer lengths.
- **Memory & Benchmarking Requirements:**
  - The principal memory requirement of `scrypt` is approximately `128 × N × r` bytes (`128 × 32768 × 8 = 33,554,432` bytes, ~32 MiB), well within `maxmem = 64 MiB`. `p = 3` is the parallelization parameter and increases computational work.
  - Guard derivations with an in-process concurrency semaphore (e.g., max 4 concurrent `scrypt` operations) to bound concurrent memory usage. The semaphore's actual peak memory—including Node.js, V8, and Prisma application overhead—must be benchmarked under concurrent load on the actual development/deployment environment.
  - **Mandatory Benchmark:** This configuration is not assumed universally optimal; benchmark latency and peak RAM on the target host before production deployment.
- **Password Change Invalidation:** Updating `User.passwordHash` must execute `tx.session.deleteMany({ where: { userId } })` inside the same `prisma.$transaction`, immediately invalidating every active session.

---

## 4. Session Lifecycle

- **Token:** 32-byte `crypto.randomBytes(32).toString("hex")`; store only `sha256(token)` in `Session.tokenHash`.
- **Cookie:** `refrens_session` (`HttpOnly: true`, `SameSite: "lax"`, `Path: "/"`, `Secure: process.env.NODE_ENV === "production"`).
- **Expiration & Renewal:**
  - **Absolute Expiration:** `expiresAt = createdAt + 7 days` (never extended).
  - **Idle Expiration:** `idleExpiresAt = now + 24 hours`.
  - **Sliding Refresh:** When `now - lastSeenAt > 15 minutes`, update `lastSeenAt = now` and `idleExpiresAt = min(expiresAt, now + 24 hours)`.
- **Token Rotation:** Issue a fresh `tokenHash` on every login and password change.
- **Logout & Revocation:** `POST /api/auth/logout` deletes the `Session` row and clears `refrens_session` (`Max-Age=0`).
- **Disabled Users:** `requireAuth()` checks `user.status === "Active"` on every request; if disabled, immediately deletes the session and returns `401`.
- **Cleanup:** Lazily delete expired rows (`expiresAt < now OR idleExpiresAt < now`) during login and logout.

---

## 5. Login Rate Limiting (Three-State Individual Attempt Reservations)

- **Reservation States:**
  - `RESERVED`: Queued waiting for a `scrypt` semaphore slot (`expiresAt = now + 30 seconds`).
  - `VERIFYING`: `scrypt` has been dispatched; never removed by ordinary expired-row cleanup and remains counted until the actual `scrypt` Promise settles.
  - `FAILED`: Authentication failed; retained for `15 minutes` (`expiresAt = now + 15 minutes`).
- **Limits:**
  - `ipKey` (`ip:<clientIp>`): maximum **15** rows matching `state IN ("RESERVED", "VERIFYING")` OR `(state = "FAILED" AND expiresAt > now)`.
  - `ipEmailKey` (`ip_email:<clientIp>:<normalizedEmail>`): maximum **5** rows matching `state IN ("RESERVED", "VERIFYING")` OR `(state = "FAILED" AND expiresAt > now)`.
- **Exact 7-Step Lifecycle (Verified Prisma `6.4.1` Insert-First SQLite Pattern):**
  1. **Reserve Capacity Atomically (Transaction 1):** Inside `prisma.$transaction` (bounded 5x retry on `P2034`/`P1008`/`SQLITE_BUSY`, failing closed with `503`):
     - **Insert first:** `create` `LoginAttemptReservation` (`state: "RESERVED"`, `expiresAt: now + 30s`, `processInstanceId: PROCESS_INSTANCE_ID`) so SQLite acquires the `RESERVED` write lock before any count runs.
     - **Clean expired `RESERVED`/`FAILED` only:** `deleteMany({ where: { OR: [{ state: "RESERVED", expiresAt: { lte: now } }, { state: "FAILED", expiresAt: { lte: now } }] } })` (**never** deletes `VERIFYING`).
     - **Count active rows:** Count rows for `ipKey` and `ipEmailKey` where `state IN ("RESERVED", "VERIFYING")` OR `(state = "FAILED" AND expiresAt > now)`.
     - **Enforce limits:** If `ipCount > 15` OR `ipEmailCount > 5`, throw `RateLimitExceededError` (rolling back the `INSERT`) and return `429 Too Many Requests` (`Retry-After`).
  2. **Acquire Semaphore Slot:** Wait up to `10s` (`maxConcurrent = 4`, `maxQueue = 16`). If the queue times out or the HTTP client disconnects while queued, delete `where: { id: reservationId, state: "RESERVED" }` and abort (`503`).
  3. **Transition `RESERVED` → `VERIFYING` Atomically:** Run `updateMany({ where: { id: reservationId, state: "RESERVED", expiresAt: { gt: now } }, data: { state: "VERIFYING", processInstanceId: PROCESS_INSTANCE_ID } })`.
  4. **Verify Transition Before `scrypt`:** Only if `count === 1` proceed to step 5; if `count === 0`, release the semaphore slot immediately without calling `crypto.scrypt` and return `503`.
  5. **Dispatch `scrypt` Off-Lock:** Run `crypto.scrypt` + `timingSafeEqual` with **zero** open database transactions.
  6. **Hold Semaphore & `VERIFYING` Until Settlement:** Node `v24.22.2` `crypto.scrypt` cannot be cancelled once dispatched; therefore, the semaphore slot is released **only in `finally`** after the `scrypt` Promise settles, and the `VERIFYING` row remains held even if the HTTP client disconnects or times out.
  7. **Atomic Finalization (Transaction 2, Conditional on `id` + `state: "VERIFYING"`):**
     - **Failed auth (wrong password / unknown or disabled user):** `updateMany({ where: { id: reservationId, state: "VERIFYING" }, data: { state: "FAILED", expiresAt: now + 15m, processInstanceId: null } })`. Net active count change = `0`; accounted for exactly once; return uniform `401 Invalid email or password.`.
     - **Valid password + HTTP client disconnected (`req.signal.aborted`):** Do **not** create a `Session`. Delete **only** `where: { id: reservationId, state: "VERIFYING" }`.
     - **Valid password + HTTP client connected:** Inside **one** `prisma.$transaction`, execute `tx.loginAttemptReservation.deleteMany({ where: { id: reservationId, state: "VERIFYING" } })` (verifying `count === 1`) **and** `tx.session.create(...)` atomically, then return `200 OK`.
     - **Disconnect Race Note:** Checking `req.signal.aborted` before Transaction 2 reduces orphaned sessions on early disconnects, **but cannot eliminate a disconnect race** occurring during the database transaction or response write. If a `Session` commits before the `Set-Cookie` response can be delivered, that session remains inaccessible to the client until idle (`24h`) / absolute (`7d`) expiry and lazy cleanup—this is an operational cleanup issue, not an authentication bypass.
- **Process Crash & Orphan `VERIFYING` Recovery:**
  - `VERIFYING` rows are excluded from ordinary TTL cleanup and **continue consuming rate-limit capacity until safely recovered**. Recovery must **never** delete another active request's reservation.
  - Each server process generates a unique `PROCESS_INSTANCE_ID = crypto.randomUUID()` on startup (never relying on OS PIDs).
  - **Single-Instance Mode (`SINGLE_INSTANCE_MODE=true`):** On startup, convert orphaned `VERIFYING` rows with `processInstanceId !== PROCESS_INSTANCE_ID` (or `null`) to `FAILED` (`expiresAt = now + 15m`) so crashed processes neither leak capacity forever nor allow crashes to erase failed-attempt history.
  - **Multi-Instance / Rolling-Restart Limitation:** When multiple instances share the database or rolling restarts overlap, foreign `processInstanceId` rows may belong to live sibling processes; automatic startup cleanup **must be disabled** (`SINGLE_INSTANCE_MODE !== "true"`). Manual recovery requires confirming the owning process is no longer active before converting confirmed-dead rows to `FAILED` via an admin CLI script (`tsx prisma/cleanup-orphans.ts --process-id <uuid>`). Reliable mid-flight `scrypt` termination would require isolating `scrypt` in a separate killable worker process.
- **Proxy Handling:** Use socket/request IP by default; read leftmost `X-Forwarded-For` IP **only** when `TRUST_PROXY=true`.

---

## 6. CSRF Strategy

- **Trusted Origin Configuration:** Validate browser state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) against configured trusted application origin(s) from `APP_BASE_URL` (and optional `ALLOWED_ORIGINS`; in local dev, `http://localhost:3000` only if `APP_BASE_URL` is unset).
- **Never Trust Arbitrary `Host` or `X-Forwarded-Host` Headers:** Expected origins must come strictly from server configuration.
- **Strict Precedence & Decision Table (Browser Cookie-Authenticated Mutations):**

| `Origin` Header | `Referer` Header | Decision | Rule |
|---|---|---|---|
| Present & trusted | *(ignored)* | **Allow** | `Origin` is authoritative; `Referer` never overrides it |
| Present & untrusted / `"null"` / malformed | *(ignored)* | **Reject (`403`)** | Malformed, `"null"`, or untrusted `Origin` always fails |
| Absent | Present, valid URL, trusted origin | **Allow** | `Referer` fallback used only when `Origin` is absent |
| Absent | Present & untrusted / `"null"` / malformed | **Reject (`403`)** | Invalid `Referer` fails |
| Absent | Absent | **Reject (`403`)** | Cannot establish trusted origin |

- **Cookie Defense:** Paired with `SameSite=Lax` on `refrens_session`.
- **Documented Exceptions:**
  - `POST /api/recurring-invoices/process`: Non-browser external cron endpoint authenticated via `Authorization: Bearer <CRON_SECRET>` (does not use session cookies, so browser CSRF checks do not apply).
  - `POST /api/auth/login`: Enforces the same `Origin`/`Referer` precedence table when called from a browser.

---

## 7. Admin Provisioning CLI (`prisma/create-admin.ts`)

- Executed via installed `./node_modules/.bin/tsx prisma/create-admin.ts`.
- **Credentials Input:** Reads `ADMIN_EMAIL` and `ADMIN_PASSWORD` from environment variables or masked interactive terminal input (no echo). Never prints passwords or hashes.
- **Password Policy:** Minimum **12 characters**.
- **Explicit Business Selection:** Requires explicit `--business-id <id>` or `ADMIN_BUSINESS_ID` (never silently picks `prisma.business.findFirst()`). Verifies the `Business` record exists before creating the user.
- **Role Assignment:** Creates `User` with `role: "ADMIN"` and `BusinessMembership` with `role: "OWNER"`.
- **Duplicate Protection:** Refuses to create a duplicate admin for that email or business unless `--reset-password` is explicitly passed (which updates `passwordHash` and revokes all existing sessions in a transaction).

---

## 8. Business Authorization

- **Membership Presence Rule:** `BusinessMembership` has **no `status` column**. An **existing `BusinessMembership` row represents an active membership**, and **deleting the row revokes access** to that business. (A `status` field is omitted for simplicity in the single-admin architecture and can be added later if soft-suspending memberships is needed.)
- **Role Distinction:**
  - `User.role` (`ADMIN` | `MEMBER`): Global platform capability (e.g., system-wide admin vs. standard user).
  - `BusinessMembership.role` (`OWNER` | `ADMIN` | `STAFF` | `VIEWER`): Permissions within a specific `Business` tenant.
- **Per-Request Validation (`requireAuth`):** Every protected request must verify:
  1. Valid, non-expired `Session` (matching `tokenHash`).
  2. `User` exists and `user.status === "Active"`.
  3. `Session.activeBusinessId` is set and the referenced `Business` exists.
  4. A `BusinessMembership` row exists for `(user.id, activeBusinessId)`.
- Never trust a client-provided `businessId` in body/query without verifying a matching `BusinessMembership` row.

---

## 9. Backup Restoration Behavior (`src/lib/backup-service.ts`)

- **Verified Single-Business Constraint:** Read-only inspection of `src/lib/backup-service.ts` confirms `WorkspaceBackupData.data.business` is a **single object (`any | null`)** exported via `db.business.findFirst()`, and `restoreWorkspace()` in `replace` mode deletes all `Business` rows (`tx.business.deleteMany({})`) and creates **at most one** `Business` (`tx.business.create({ data: { id: business.id, ... } })`). Therefore, `replace` restoration supports **exactly one `Business`**.
- **Preserved Tables:** `restoreWorkspace()` never deletes `User`, `Session`, or `LoginAttemptReservation`.
- **Schema Relation Behavior:** `Session.activeBusinessId` uses `onDelete: SetNull`, so deleting `Business` during `replace` restore does not cascade-delete the admin's active session.
- **Transactional Reconnection (Single-Business Workspace):** Inside `prisma.$transaction`:
  1. Before `tx.business.deleteMany({})`, snapshot existing `BusinessMembership` rows (`{ userId, businessId, role }`) and active `Session` IDs linked to the replaced `Business`.
  2. Delete and restore business/financial tables (supporting legacy pre-auth backups with no auth arrays).
  3. After creating the single restored `Business` (`restoredBusiness.id`):
     - Reconnect snapshotted memberships whose `businessId === restoredBusiness.id`, or—because only one `Business` exists in this single-workspace architecture—reconnect the snapshotted workspace memberships to `restoredBusiness.id` (deduplicated per `(userId, restoredBusiness.id)`).
     - Update the snapshotted `Session` rows (`activeBusinessId = restoredBusiness.id`).
  4. *(Future Multi-Business Note: If multiple businesses are ever supported, `backup-service.ts` must be extended to export/restore `businesses[]` and map memberships deterministically by `businessId`.)*
- **Rollback:** Any error inside `$transaction` rolls back atomically, leaving auth and business state intact.

---

## 10. Ordered Implementation Sequence (WP2.2–WP2.5)

- **WP2.2 — Authentication Foundation:**
  - Backup `prisma/dev.db`; add `User`, `Session`, `BusinessMembership`, `LoginAttemptReservation` to `prisma/schema.prisma` and apply additive migration.
  - Implement `src/lib/auth.ts` (`scrypt` hashing/verification with concurrency cap, session CRUD/renewal/rotation/cleanup, CSRF origin helper, `requireAuth`), `src/lib/rate-limit.ts`, and `prisma/create-admin.ts`.
- **WP2.3 — Authentication Enforcement:**
  - Add `src/middleware.ts`, `src/app/api/auth/{login,logout,me}/route.ts`, `src/app/login/page.tsx`, update `AppShell.tsx` & `TopNav.tsx`.
  - Add `requireAuth(req)` + CSRF checks to all 36 app `/api/*` routes and `/uploads/[...path]`; keep `POST /api/recurring-invoices/process` on `CRON_SECRET`; update `backup-service.ts` restore preservation.
- **WP2.4 — Business Ownership & Authorization:**
  - Replace `prisma.business.findFirst()` with `auth.businessId` and enforce `businessId: auth.businessId` + membership role checks across all business-data API routes.
- **WP2.5 — Authentication Testing & Regression:**
  - Write and run `test_phase10_auth_security.ts` (auth, `scrypt`, session lifecycle, rate limits, CSRF, `401` enforcement, ownership isolation, `CRON_SECRET`, restore preservation) + Phase 8/9 regressions, `npx tsc --noEmit`, `npm run build`.
- **WP3 (Separate Package Before Public Deployment):** Move `public/uploads/` → `storage/uploads/`, sanitize/remove SVG inline serving, `logoUrl` path validation, and restore size limits.

---

## 11. Security Assumptions & Remaining Risks

1. **Benchmarking Required:** `scrypt` (`N=32768, r=8, p=3`) must be benchmarked on the target deployment machine before go-live.
2. **Public Deployment Prerequisites:** Requires `APP_BASE_URL` (HTTPS), `TRUST_PROXY` configured accurately, Gmail App Password revocation confirmed, and WP3 private-upload migration completed before public internet exposure.
3. **Single-Admin Scope:** Multi-user invite/registration UI and role-management UI remain deferred.

---

## WP2.1.4 — Final Technical Clarifications

- **`scrypt` Memory & Parallelization:** `N = 32768, r = 8, p = 3, keylen = 64, maxmem = 64 MiB` uses ~32 MiB principal memory (`128 × N × r`), with `p = 3` scaling CPU work; peak memory under the concurrency semaphore must be benchmarked on the target host.
- **Atomic Rate Limiting:** Uses SQLite serialized write transactions (`reserve-before-verify`) before `scrypt`, with safe decrement/clearing only after valid authentication.
- **`BusinessMembership` Presence:** An existing row equals active membership; deleting the row revokes access (no `status` column required).
- **Single-Business Restore:** Verified in `src/lib/backup-service.ts` (`data.business: any | null`); `replace` restore handles one `Business` and reconnects memberships/sessions atomically inside `$transaction`.
- **Strict CSRF Header Matrix:** Browser mutations reject missing (`Origin` + `Referer`), malformed, or untrusted origins (`403`), never trusting `Host` / `X-Forwarded-Host`, while `POST /api/recurring-invoices/process` stays on `CRON_SECRET`.

---

## WP2.1.5 — Individual Login Attempt Reservations

- **Design Rationale:** Replacing shared counters with per-request `LoginAttemptReservation` rows eliminates cross-request race conditions where one request's successful login could clear or decrement another concurrent request's in-flight reservation or prior failed attempts.
- **Concurrent-Request Example:**
  - Suppose `3` prior `FAILED` rows exist for `(IP, email)` (limit = `5`).
  - **Request A** (valid password) and **Request B** (wrong password) arrive simultaneously:
    1. Transaction 1 (Insert-First + Count-Verify): Request A inserts `res_A` (`state = "RESERVED"`, `expiresAt = now + 30s`), counts `4` active rows (`<= 5`), and commits (`4` active rows).
    2. Request B enters Transaction 1 next, inserts `res_B`, counts `5` active rows (`<= 5`), and commits (`5` active rows). Any concurrent **Request C** inserts `res_C`, sees `6 > 5`, throws `RateLimitExceededError` (rolling back `res_C`), and returns `429` before `scrypt`.
    3. Request A and Request B acquire `scrypt` semaphore slots, transition `RESERVED` → `VERIFYING` (`count === 1`), and execute `scrypt` concurrently off-lock.
    4. Request A succeeds (client connected) and runs Transaction 2: atomically deletes `res_A` (`where: { id: res_A, state: "VERIFYING" }`, `count === 1`) and creates its `Session`. The `3` prior `FAILED` rows and Request B's `res_B` remain untouched.
    5. Request B fails and runs Transaction 2: `updateMany` converts **only** `res_B` (`where: { id: res_B, state: "VERIFYING" }`) to `state = "FAILED"`, `expiresAt = now + 15m` (`4` `FAILED` rows now remain).
- **Remaining Limitations:**
  - Under SQLite write serialization, burst reservation transactions serialize briefly (<5ms each) with bounded `SQLITE_BUSY` retry, and automatic startup cleanup of orphaned `VERIFYING` rows is safe only in single-instance mode (`SINGLE_INSTANCE_MODE=true`).
  - Because limits are keyed by IP and IP+email, distributed brute-force attacks across many IPs are not blocked by IP-only limits (acceptable for single-admin scope; mitigated later by CAPTCHA/WAF if needed).
