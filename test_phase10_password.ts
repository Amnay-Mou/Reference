import * as fs from "node:fs";
import * as crypto from "node:crypto";
import {
  hashPassword,
  verifyPassword,
  parseStoredPasswordHash,
  validateAdminPassword,
  PasswordError,
  PASSWORD_HASH_VERSION,
  PASSWORD_HASH_ALGORITHM,
  SCRYPT_PARAMS,
  SALT_BYTES,
  MAX_PASSWORD_BYTES,
  MIN_ADMIN_PASSWORD_LENGTH,
  type ScryptLimiter,
} from "./src/lib/password";

const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function expectPasswordError(
  fn: () => Promise<unknown> | unknown,
  expectedCode: string,
  label: string
) {
  let caught: unknown = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert(
    caught instanceof PasswordError && caught.code === expectedCode,
    `${label}: expected PasswordError(${expectedCode}), got ${String(caught)}`
  );
}

async function runTests() {
  let passed = 0;
  function pass(label: string) {
    passed++;
    console.log(`  [PASS ${passed}] ${label}`);
  }

  console.log("===============================================================================");
  console.log("PHASE 10 WP2.2.3.1: PASSWORD HASHING & VERIFICATION UNIT TESTS");
  console.log("===============================================================================\n");

  const baselineHash = getDevDbChecksum();
  console.log(`Baseline prisma/dev.db SHA256: ${baselineHash}`);

  // 1. Successful Operations
  console.log("\n--- 1. Successful Operations ---");
  const samplePassword = "TestOnly-Password-2026!#";
  const hash1 = await hashPassword(samplePassword);
  const hash2 = await hashPassword(samplePassword);

  assert(hash1.startsWith(`${PASSWORD_HASH_VERSION}$${PASSWORD_HASH_ALGORITHM}$32768$8$3$`), "Expected v1 scrypt prefix");
  assert(hash1 !== hash2, "Same password hashed twice must produce distinct salted hashes");
  pass("Hashing valid password produces distinct salted v1$scrypt hashes");

  const ok1 = await verifyPassword(samplePassword, hash1);
  const ok2 = await verifyPassword(samplePassword, hash2);
  assert(ok1 === true && ok2 === true, "Correct password must verify against both hashes");
  pass("Correct password verifies against stored hashes");

  // No silent normalization (spaces / case preserved)
  assert((await verifyPassword(` ${samplePassword}`, hash1)) === false, "Leading space must not be trimmed");
  assert((await verifyPassword(samplePassword.toLowerCase(), hash1)) === false, "Case must not be normalized");
  pass("Passwords are not trimmed or lowercased");

  // 2. Negative Cases
  console.log("\n--- 2. Negative Cases ---");
  assert((await verifyPassword("WrongPassword-999!", hash1)) === false, "Wrong password returns false");
  pass("Wrong password returns false");

  await expectPasswordError(() => hashPassword(""), "INVALID_PASSWORD_INPUT", "Empty password hash");
  await expectPasswordError(() => verifyPassword("", hash1), "INVALID_PASSWORD_INPUT", "Empty password verify");
  pass("Empty password rejected with INVALID_PASSWORD_INPUT");

  await expectPasswordError(() => hashPassword(null as any), "INVALID_PASSWORD_INPUT", "Null password");
  await expectPasswordError(() => hashPassword(12345 as any), "INVALID_PASSWORD_INPUT", "Numeric password");
  await expectPasswordError(() => verifyPassword({} as any, hash1), "INVALID_PASSWORD_INPUT", "Object password");
  pass("Non-string password rejected with INVALID_PASSWORD_INPUT");

  const oversized = "A".repeat(MAX_PASSWORD_BYTES + 1);
  await expectPasswordError(() => hashPassword(oversized), "INVALID_PASSWORD_INPUT", "Oversized hash");
  await expectPasswordError(() => verifyPassword(oversized, hash1), "INVALID_PASSWORD_INPUT", "Oversized verify");
  pass("Oversized password (>1024 bytes) rejected before scrypt");

  await expectPasswordError(() => verifyPassword(samplePassword, "bad-hash"), "MALFORMED_HASH", "Malformed hash");
  await expectPasswordError(() => verifyPassword(samplePassword, "v1$scrypt$32768$8$3$abc"), "MALFORMED_HASH", "Wrong part count");
  pass("Malformed serialized hashes rejected safely");

  const fakeV2 = hash1.replace(/^v1\$/, "v2$");
  const fakeAlgo = hash1.replace("$scrypt$", "$sha256$");
  await expectPasswordError(() => verifyPassword(samplePassword, fakeV2), "UNSUPPORTED_HASH_VERSION", "Unsupported version");
  await expectPasswordError(() => verifyPassword(samplePassword, fakeAlgo), "UNSUPPORTED_HASH_VERSION", "Unsupported algorithm");
  pass("Unsupported hash version and algorithm rejected safely");

  const parts = hash1.split("$");
  const shortSalt = [...parts.slice(0, 5), "aa".repeat(8), parts[6]].join("$");
  const shortKey = [...parts.slice(0, 5), parts[5], "bb".repeat(32)].join("$");
  const nonHexSalt = [...parts.slice(0, 5), "zz".repeat(SALT_BYTES), parts[6]].join("$");
  await expectPasswordError(() => verifyPassword(samplePassword, shortSalt), "MALFORMED_HASH", "Short salt");
  await expectPasswordError(() => verifyPassword(samplePassword, shortKey), "MALFORMED_HASH", "Short key");
  await expectPasswordError(() => verifyPassword(samplePassword, nonHexSalt), "MALFORMED_HASH", "Non-hex salt");
  pass("Invalid salt and derived-hash lengths/encodings rejected safely");

  const weakN = [...parts.slice(0, 2), "16384", parts[3], parts[4], parts[5], parts[6]].join("$");
  const weakP = [...parts.slice(0, 2), parts[2], parts[3], "1", parts[5], parts[6]].join("$");
  await expectPasswordError(() => verifyPassword(samplePassword, weakN), "UNSUPPORTED_HASH_PARAMETERS", "Weak N");
  await expectPasswordError(() => verifyPassword(samplePassword, weakP), "UNSUPPORTED_HASH_PARAMETERS", "Weak p");
  pass("Unsupported scrypt parameters rejected safely");

  await expectPasswordError(
    () => validateAdminPassword("short11char"),
    "INVALID_PASSWORD_INPUT",
    "Admin password < 12 chars"
  );
  validateAdminPassword("ValidAdminPass12");
  pass(`Admin minimum password length (${MIN_ADMIN_PASSWORD_LENGTH}) enforced`);

  // 3. Security Properties & Resource Behavior
  console.log("\n--- 3. Security Properties & Resource Behavior ---");
  assert(!hash1.includes(samplePassword), "Serialized hash must not contain plaintext password");
  const parsed = parseStoredPasswordHash(hash1);
  assert(
    parsed.N === SCRYPT_PARAMS.N &&
      parsed.r === SCRYPT_PARAMS.r &&
      parsed.p === SCRYPT_PARAMS.p &&
      parsed.salt.length === SALT_BYTES &&
      parsed.derivedKey.length === SCRYPT_PARAMS.keylen,
    "Parsed metadata matches approved constants"
  );
  pass("Serialized hash hides plaintext and matches approved scrypt constants");

  const srcText = fs.readFileSync("src/lib/password.ts", "utf8");
  assert(!srcText.includes("scryptSync"), "Module must never use synchronous scryptSync");
  assert(srcText.includes("crypto.timingSafeEqual"), "Module must use crypto.timingSafeEqual");
  assert(!srcText.includes("console.log") && !srcText.includes("console.error"), "Module must not log sensitive values");
  pass("Source check confirms async scrypt, timingSafeEqual, and zero logging");

  // Limiter integration hook check
  let limiterCalled = 0;
  const mockLimiter: ScryptLimiter = {
    run: async (op) => {
      limiterCalled++;
      return op();
    },
  };
  const okWithLimiter = await verifyPassword(samplePassword, hash1, { limiter: mockLimiter });
  assert(okWithLimiter === true && limiterCalled === 1, "Shared ScryptLimiter interface invoked once");
  pass("Shared ScryptLimiter interface integrates cleanly without competing semaphore");

  console.log(`\n===============================================================================`);
  console.log(`ALL ${passed}/${passed} PASSWORD HASHING & VERIFICATION TESTS PASSED!`);
  console.log(`===============================================================================`);

  const finalHash = getDevDbChecksum();
  assert(finalHash === baselineHash, `CRITICAL: dev.db modified! Expected ${baselineHash}, got ${finalHash}`);
  console.log(`✓ Active prisma/dev.db preserved byte-for-byte (${finalHash}).`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
