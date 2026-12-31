import crypto from "node:crypto";

export const PASSWORD_HASH_VERSION = "v1" as const;
export const PASSWORD_HASH_ALGORITHM = "scrypt" as const;

/**
 * Approved OWASP-aligned scrypt parameters.
 * Principal memory per derivation is approximately 128 * N * r bytes (~32 MiB).
 * Target-host latency and peak memory under concurrent load must be benchmarked
 * before production deployment.
 */
export const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 3,
  keylen: 64,
  maxmem: 64 * 1024 * 1024, // 64 MiB
} as const;

export const SALT_BYTES = 16;
export const MAX_PASSWORD_BYTES = 1024;
export const MIN_ADMIN_PASSWORD_LENGTH = 12;

const MAX_SERIALIZED_HASH_LENGTH = 512;
const HEX_REGEX = /^[0-9a-f]+$/i;

export type PasswordErrorCode =
  | "INVALID_PASSWORD_INPUT"
  | "MALFORMED_HASH"
  | "UNSUPPORTED_HASH_VERSION"
  | "UNSUPPORTED_HASH_PARAMETERS"
  | "SCRYPT_EXECUTION_ERROR";

export class PasswordError extends Error {
  readonly code: PasswordErrorCode;

  constructor(code: PasswordErrorCode, message: string) {
    super(message);
    this.name = "PasswordError";
    this.code = code;
  }
}

/**
 * Integration interface for the shared authentication-wide scrypt concurrency limiter
 * (maxConcurrent = 4, maxQueue = 16, queueTimeout = 10s).
 *
 * Note: Node.js crypto.scrypt cannot be cancelled once dispatched to libuv.
 * Any limiter implementation must hold its concurrency slot in a `finally` block
 * until the underlying scrypt Promise actually settles.
 */
export interface ScryptLimiter {
  run<T>(operation: () => Promise<T>): Promise<T>;
}

export interface PasswordCryptoOptions {
  limiter?: ScryptLimiter;
}

export interface ParsedPasswordHash {
  version: typeof PASSWORD_HASH_VERSION;
  algorithm: typeof PASSWORD_HASH_ALGORITHM;
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  derivedKey: Buffer;
}

/**
 * Validates raw password input without trimming, lowercasing, or normalizing.
 */
export function validatePasswordInput(password: unknown): asserts password is string {
  if (typeof password !== "string") {
    throw new PasswordError("INVALID_PASSWORD_INPUT", "Password must be a string.");
  }
  if (password.length === 0) {
    throw new PasswordError("INVALID_PASSWORD_INPUT", "Password cannot be empty.");
  }
  const byteLength = Buffer.byteLength(password, "utf8");
  if (byteLength > MAX_PASSWORD_BYTES) {
    throw new PasswordError(
      "INVALID_PASSWORD_INPUT",
      `Password exceeds maximum allowed length of ${MAX_PASSWORD_BYTES} bytes.`
    );
  }
}

/**
 * Validates administrator password length per specification (minimum 12 characters).
 */
export function validateAdminPassword(password: unknown): asserts password is string {
  validatePasswordInput(password);
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new PasswordError(
      "INVALID_PASSWORD_INPUT",
      `Administrator password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`
    );
  }
}

function deriveScryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_PARAMS.keylen,
      {
        N: SCRYPT_PARAMS.N,
        r: SCRYPT_PARAMS.r,
        p: SCRYPT_PARAMS.p,
        maxmem: SCRYPT_PARAMS.maxmem,
      },
      (err, derivedKey) => {
        if (err) {
          reject(
            new PasswordError(
              "SCRYPT_EXECUTION_ERROR",
              "Password key derivation failed due to an internal cryptographic error."
            )
          );
          return;
        }
        resolve(derivedKey);
      }
    );
  });
}

async function runWithOptionalLimiter<T>(
  operation: () => Promise<T>,
  options?: PasswordCryptoOptions
): Promise<T> {
  if (options?.limiter) {
    return options.limiter.run(operation);
  }
  return operation();
}

/**
 * Parses and strictly validates a serialized password hash.
 * Format: v1$scrypt$32768$8$3$<saltHex>$<derivedKeyHex>
 */
export function parseStoredPasswordHash(storedHash: unknown): ParsedPasswordHash {
  if (
    typeof storedHash !== "string" ||
    storedHash.length === 0 ||
    storedHash.length > MAX_SERIALIZED_HASH_LENGTH
  ) {
    throw new PasswordError("MALFORMED_HASH", "Stored password hash is malformed.");
  }

  const parts = storedHash.split("$");
  if (parts.length !== 7) {
    throw new PasswordError("MALFORMED_HASH", "Stored password hash format is invalid.");
  }

  const [version, algorithm, nStr, rStr, pStr, saltHex, keyHex] = parts;

  if (version !== PASSWORD_HASH_VERSION || algorithm !== PASSWORD_HASH_ALGORITHM) {
    throw new PasswordError(
      "UNSUPPORTED_HASH_VERSION",
      "Stored password hash version or algorithm is not supported."
    );
  }

  if (!/^\d+$/.test(nStr) || !/^\d+$/.test(rStr) || !/^\d+$/.test(pStr)) {
    throw new PasswordError("MALFORMED_HASH", "Stored scrypt parameters are malformed.");
  }

  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);

  if (N !== SCRYPT_PARAMS.N || r !== SCRYPT_PARAMS.r || p !== SCRYPT_PARAMS.p) {
    throw new PasswordError(
      "UNSUPPORTED_HASH_PARAMETERS",
      "Stored scrypt cost parameters are not supported."
    );
  }

  if (
    saltHex.length !== SALT_BYTES * 2 ||
    !HEX_REGEX.test(saltHex) ||
    keyHex.length !== SCRYPT_PARAMS.keylen * 2 ||
    !HEX_REGEX.test(keyHex)
  ) {
    throw new PasswordError("MALFORMED_HASH", "Stored salt or derived key encoding is invalid.");
  }

  const salt = Buffer.from(saltHex, "hex");
  const derivedKey = Buffer.from(keyHex, "hex");

  if (salt.length !== SALT_BYTES || derivedKey.length !== SCRYPT_PARAMS.keylen) {
    throw new PasswordError("MALFORMED_HASH", "Stored salt or derived key length is invalid.");
  }

  return {
    version: PASSWORD_HASH_VERSION,
    algorithm: PASSWORD_HASH_ALGORITHM,
    N,
    r,
    p,
    salt,
    derivedKey,
  };
}

/**
 * Hashes a plaintext password asynchronously using Node.js crypto.scrypt
 * with a fresh 16-byte cryptographic salt.
 */
export async function hashPassword(
  password: string,
  options?: PasswordCryptoOptions
): Promise<string> {
  validatePasswordInput(password);
  const salt = crypto.randomBytes(SALT_BYTES);
  const derivedKey = await runWithOptionalLimiter(
    () => deriveScryptAsync(password, salt),
    options
  );

  return [
    PASSWORD_HASH_VERSION,
    PASSWORD_HASH_ALGORITHM,
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString("hex"),
    derivedKey.toString("hex"),
  ].join("$");
}

/**
 * Verifies a plaintext password against a stored serialized hash using
 * constant-time comparison (crypto.timingSafeEqual).
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
  options?: PasswordCryptoOptions
): Promise<boolean> {
  validatePasswordInput(password);
  const parsed = parseStoredPasswordHash(storedHash);

  const candidateKey = await runWithOptionalLimiter(
    () => deriveScryptAsync(password, parsed.salt),
    options
  );

  if (candidateKey.length !== parsed.derivedKey.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidateKey, parsed.derivedKey);
}
