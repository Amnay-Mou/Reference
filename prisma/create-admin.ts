import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import {
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  USER_ROLES,
  USER_STATUSES,
} from "../src/lib/auth";
import {
  type ScryptLimiter,
  hashPassword,
  validateAdminPassword,
} from "../src/lib/password";
import { normalizeRateLimitEmail } from "../src/lib/rate-limit";
import { authScryptLimiter } from "../src/lib/scrypt-limiter";

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const INITIAL_ADMIN_BUSINESS_ROLE = "OWNER" as const;

export type BootstrapErrorCode =
  | "INVALID_ARGS"
  | "INVALID_INPUT"
  | "BUSINESS_NOT_FOUND"
  | "USER_ALREADY_EXISTS"
  | "ADMIN_ALREADY_EXISTS"
  | "BOOTSTRAP_CONFLICT";

export class BootstrapError extends Error {
  readonly code: BootstrapErrorCode;

  constructor(code: BootstrapErrorCode, message: string) {
    super(message);
    this.name = "BootstrapError";
    this.code = code;
  }
}

export interface CreateInitialAdminInput {
  name: string;
  email: string;
  password: string;
  businessId: string;
}

export interface CreateInitialAdminResult {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
  };
  membership: {
    id: string;
    userId: string;
    businessId: string;
    role: string;
  };
}

export interface CreateInitialAdminOptions {
  db?: PrismaClient;
  limiter?: ScryptLimiter;
}

/**
 * Creates the initial ADMIN user and links them to the specified existing
 * Business via BusinessMembership (role = "OWNER").
 * Never promotes an existing MEMBER, never overwrites an existing ADMIN,
 * never creates a Session, and never logs passwords or hashes.
 */
export async function createInitialAdmin(
  input: CreateInitialAdminInput,
  options?: CreateInitialAdminOptions
): Promise<CreateInitialAdminResult> {
  if (!input || typeof input !== "object") {
    throw new BootstrapError("INVALID_INPUT", "Administrator input is required.");
  }

  if (typeof input.name !== "string") {
    throw new BootstrapError("INVALID_INPUT", "Administrator name is required.");
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new BootstrapError(
      "INVALID_INPUT",
      `Administrator name must be between 1 and ${MAX_NAME_LENGTH} characters.`
    );
  }

  if (typeof input.email !== "string") {
    throw new BootstrapError("INVALID_INPUT", "Administrator email is required.");
  }
  const email = normalizeRateLimitEmail(input.email);
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH || !EMAIL_FORMAT_REGEX.test(email)) {
    throw new BootstrapError("INVALID_INPUT", "A valid administrator email is required.");
  }

  if (typeof input.businessId !== "string" || input.businessId.trim().length === 0) {
    throw new BootstrapError(
      "INVALID_INPUT",
      "Explicit business ID is required (--business-id or ADMIN_BUSINESS_ID)."
    );
  }
  const businessId = input.businessId.trim();

  try {
    validateAdminPassword(input.password);
  } catch (err) {
    throw new BootstrapError(
      "INVALID_INPUT",
      err instanceof Error ? err.message : "Invalid administrator password."
    );
  }

  const db = options?.db ?? new PrismaClient();
  const ownsDb = !options?.db;
  const limiter = options?.limiter ?? authScryptLimiter;

  try {
    // Pre-flight checks before expensive scrypt derivation
    const business = await db.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) {
      throw new BootstrapError(
        "BUSINESS_NOT_FOUND",
        `Business '${businessId}' does not exist.`
      );
    }

    const existingEmail = await db.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    });
    if (existingEmail) {
      throw new BootstrapError(
        "USER_ALREADY_EXISTS",
        `A user with email '${email}' already exists and will not be overwritten or promoted.`
      );
    }

    const existingAdmin = await db.user.findFirst({
      where: { role: USER_ROLES.ADMIN },
      select: { id: true },
    });
    if (existingAdmin) {
      throw new BootstrapError(
        "ADMIN_ALREADY_EXISTS",
        "An administrator account already exists."
      );
    }

    // Hash password outside any database transaction
    const passwordHash = await hashPassword(input.password, { limiter });

    try {
      return await db.$transaction(async (tx) => {
        // Write-first on target Business acquires SQLite's write lock before
        // checking existing ADMIN rows, serializing competing bootstrap calls.
        const lockedBusiness = await tx.business.updateMany({
          where: { id: businessId },
          data: { updatedAt: new Date() },
        });
        if (lockedBusiness.count !== 1) {
          throw new BootstrapError(
            "BUSINESS_NOT_FOUND",
            `Business '${businessId}' does not exist.`
          );
        }

        const txExistingEmail = await tx.user.findUnique({
          where: { email },
          select: { id: true },
        });
        if (txExistingEmail) {
          throw new BootstrapError(
            "USER_ALREADY_EXISTS",
            `A user with email '${email}' already exists and will not be overwritten or promoted.`
          );
        }

        const txExistingAdmin = await tx.user.findFirst({
          where: { role: USER_ROLES.ADMIN },
          select: { id: true },
        });
        if (txExistingAdmin) {
          throw new BootstrapError(
            "ADMIN_ALREADY_EXISTS",
            "An administrator account already exists."
          );
        }

        const user = await tx.user.create({
          data: {
            name,
            email,
            passwordHash,
            role: USER_ROLES.ADMIN,
            status: USER_STATUSES.ACTIVE,
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
          },
        });

        const membership = await tx.businessMembership.create({
          data: {
            userId: user.id,
            businessId,
            role: INITIAL_ADMIN_BUSINESS_ROLE,
          },
          select: {
            id: true,
            userId: true,
            businessId: true,
            role: true,
          },
        });

        return { user, membership };
      });
    } catch (err: unknown) {
      if (err instanceof BootstrapError) {
        throw err;
      }
      const code = err && typeof err === "object" ? (err as { code?: unknown }).code : undefined;
      const msg = err instanceof Error ? err.message : "";
      if (code === "P2002") {
        throw new BootstrapError(
          "USER_ALREADY_EXISTS",
          `A user with email '${email}' already exists and will not be overwritten or promoted.`
        );
      }
      if (
        code === "P2034" ||
        code === "P1008" ||
        code === "SQLITE_BUSY" ||
        /SQLITE_BUSY|database is locked/i.test(msg)
      ) {
        throw new BootstrapError(
          "BOOTSTRAP_CONFLICT",
          "Concurrent administrator bootstrap conflict detected. Only one initial administrator can be created."
        );
      }
      throw err;
    }
  } finally {
    if (ownsDb) {
      await db.$disconnect();
    }
  }
}

export function parseCreateAdminArgs(argv: string[]): {
  businessId?: string;
  email?: string;
  name?: string;
} {
  const result: { businessId?: string; email?: string; name?: string } = {};
  const seenFlags = new Set<string>();

  const readFlagValue = (flagName: string, inlineValue?: string): string => {
    if (seenFlags.has(flagName)) {
      throw new BootstrapError("INVALID_ARGS", `Duplicate flag: ${flagName}`);
    }
    seenFlags.add(flagName);

    if (inlineValue !== undefined) {
      if (inlineValue.trim().length === 0) {
        throw new BootstrapError("INVALID_ARGS", `Missing value for ${flagName}`);
      }
      if (inlineValue.startsWith("-")) {
        throw new BootstrapError("INVALID_ARGS", `Invalid value for ${flagName}`);
      }
      return inlineValue;
    }

    throw new BootstrapError("INVALID_ARGS", `Missing value for ${flagName}`);
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--password" || arg.startsWith("--password=") || arg === "-p") {
      throw new BootstrapError(
        "INVALID_ARGS",
        "Passwords must not be passed as command-line arguments. Use ADMIN_PASSWORD or interactive prompt."
      );
    }

    if (arg === "--business-id" || arg === "--email" || arg === "--name") {
      const next = argv[i + 1];
      if (next === undefined || next.trim().length === 0 || next.startsWith("-")) {
        throw new BootstrapError("INVALID_ARGS", `Missing or invalid value for ${arg}`);
      }
      const val = readFlagValue(arg, next);
      i++;
      if (arg === "--business-id") result.businessId = val;
      else if (arg === "--email") result.email = val;
      else result.name = val;
    } else if (arg.startsWith("--business-id=")) {
      result.businessId = readFlagValue("--business-id", arg.slice("--business-id=".length));
    } else if (arg.startsWith("--email=")) {
      result.email = readFlagValue("--email", arg.slice("--email=".length));
    } else if (arg.startsWith("--name=")) {
      result.name = readFlagValue("--name", arg.slice("--name=".length));
    } else {
      throw new BootstrapError("INVALID_ARGS", `Unknown argument: ${arg}`);
    }
  }

  return result;
}

function promptHiddenPassword(promptLabel: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new BootstrapError(
          "INVALID_INPUT",
          "ADMIN_PASSWORD environment variable is required in non-interactive mode."
        )
      );
      return;
    }

    process.stdout.write(promptLabel);
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    let settled = false;
    let value = "";

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.removeListener("error", onError);
      stdin.removeListener("end", onEnd);
      stdin.removeListener("close", onEnd);
      try {
        stdin.setRawMode(wasRaw);
      } catch {
        // Ignore if stream is already destroyed
      }
      stdin.pause();
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const finishResolve = (pw: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(pw);
    };

    const onError = (err: unknown) => {
      process.stdout.write("\n");
      finishReject(err);
    };

    const onEnd = () => {
      process.stdout.write("\n");
      finishReject(new BootstrapError("INVALID_INPUT", "Input stream closed before password entry completed."));
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          process.stdout.write("\n");
          finishResolve(value);
          return;
        } else if (ch === "\u0003") {
          process.stdout.write("\n");
          finishReject(new BootstrapError("INVALID_INPUT", "Aborted."));
          return;
        } else if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
        } else {
          value += ch;
        }
      }
    };

    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.on("error", onError);
    stdin.on("end", onEnd);
    stdin.on("close", onEnd);
  });
}

async function runCli(): Promise<void> {
  const args = parseCreateAdminArgs(process.argv.slice(2));
  const businessId = args.businessId ?? process.env.ADMIN_BUSINESS_ID ?? "";
  const email = args.email ?? process.env.ADMIN_EMAIL ?? "";
  const name = args.name ?? process.env.ADMIN_NAME ?? "";
  const password =
    process.env.ADMIN_PASSWORD ??
    (await promptHiddenPassword("Enter initial administrator password (min 12 chars): "));

  const created = await createInitialAdmin({ name, email, password, businessId });
  console.log(
    `Created initial ADMIN '${created.user.email}' (id=${created.user.id}) with ${created.membership.role} membership on business '${created.membership.businessId}'.`
  );
}

const isDirectExecution = (() => {
  try {
    const entry = process.argv[1];
    if (!entry) return false;
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : "Administrator bootstrap failed.");
    process.exit(1);
  });
}
