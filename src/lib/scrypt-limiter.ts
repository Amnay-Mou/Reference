import type { ScryptLimiter } from "@/lib/password";

export const SCRYPT_LIMITER_DEFAULTS = {
  maxConcurrent: 4,
  maxQueue: 16,
  queueTimeoutMs: 10_000,
} as const;

export type ScryptLimiterErrorCode =
  | "SCRYPT_QUEUE_FULL"
  | "SCRYPT_QUEUE_TIMEOUT"
  | "INVALID_LIMITER_CONFIG";

export class ScryptLimiterError extends Error {
  readonly code: ScryptLimiterErrorCode;

  constructor(code: ScryptLimiterErrorCode, message: string) {
    super(message);
    this.name = "ScryptLimiterError";
    this.code = code;
  }
}

export interface ScryptLimiterConfig {
  maxConcurrent: number;
  maxQueue: number;
  queueTimeoutMs: number;
}

export interface ScryptLimiterStats {
  readonly activeCount: number;
  readonly queuedCount: number;
  readonly maxConcurrent: number;
  readonly maxQueue: number;
  readonly queueTimeoutMs: number;
}

export interface ManagedScryptLimiter extends ScryptLimiter {
  getStats(): ScryptLimiterStats;
}

interface QueuedTask<T> {
  operation: () => Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout> | null;
  started: boolean;
  settled: boolean;
}

function validateConfig(config: ScryptLimiterConfig): void {
  if (!Number.isInteger(config.maxConcurrent) || config.maxConcurrent < 1) {
    throw new ScryptLimiterError(
      "INVALID_LIMITER_CONFIG",
      "maxConcurrent must be a positive integer."
    );
  }
  if (!Number.isInteger(config.maxQueue) || config.maxQueue < 0) {
    throw new ScryptLimiterError(
      "INVALID_LIMITER_CONFIG",
      "maxQueue must be a non-negative integer."
    );
  }
  if (!Number.isFinite(config.queueTimeoutMs) || config.queueTimeoutMs < 1) {
    throw new ScryptLimiterError(
      "INVALID_LIMITER_CONFIG",
      "queueTimeoutMs must be a positive finite number."
    );
  }
}

/**
 * Creates a bounded FIFO concurrency limiter for asynchronous scrypt operations.
 *
 * Integration note: Authentication services (login, password change, provisioning)
 * must pass the shared `authScryptLimiter` singleton explicitly via
 * `hashPassword(pw, { limiter: authScryptLimiter })` and
 * `verifyPassword(pw, hash, { limiter: authScryptLimiter })`.
 *
 * Node.js crypto.scrypt cannot be cancelled once dispatched to libuv; slots are
 * held strictly until the dispatched operation Promise settles.
 */
export function createScryptLimiter(
  overrides?: Partial<ScryptLimiterConfig>
): ManagedScryptLimiter {
  const config: ScryptLimiterConfig = {
    maxConcurrent: overrides?.maxConcurrent ?? SCRYPT_LIMITER_DEFAULTS.maxConcurrent,
    maxQueue: overrides?.maxQueue ?? SCRYPT_LIMITER_DEFAULTS.maxQueue,
    queueTimeoutMs: overrides?.queueTimeoutMs ?? SCRYPT_LIMITER_DEFAULTS.queueTimeoutMs,
  };
  validateConfig(config);

  let activeCount = 0;
  const queue: QueuedTask<any>[] = [];

  function dispatchNext(): void {
    while (activeCount < config.maxConcurrent && queue.length > 0) {
      const next = queue.shift()!;
      if (next.started || next.settled) {
        continue;
      }
      if (next.timer !== null) {
        clearTimeout(next.timer);
        next.timer = null;
      }
      next.started = true;
      activeCount++;
      executeTask(next);
    }
  }

  async function executeTask<T>(task: QueuedTask<T>): Promise<void> {
    let result!: T;
    let failed = false;
    let failureReason: unknown;

    try {
      result = await task.operation();
    } catch (err) {
      failed = true;
      failureReason = err;
    } finally {
      activeCount--;
      dispatchNext();
    }

    if (!task.settled) {
      task.settled = true;
      if (failed) {
        task.reject(failureReason);
      } else {
        task.resolve(result);
      }
    }
  }

  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      if (typeof operation !== "function") {
        return Promise.reject(
          new ScryptLimiterError(
            "INVALID_LIMITER_CONFIG",
            "Limiter operation must be a function."
          )
        );
      }

      if (activeCount < config.maxConcurrent) {
        return new Promise<T>((resolve, reject) => {
          activeCount++;
          executeTask<T>({
            operation,
            resolve,
            reject,
            timer: null,
            started: true,
            settled: false,
          });
        });
      }

      if (queue.length >= config.maxQueue) {
        return Promise.reject(
          new ScryptLimiterError(
            "SCRYPT_QUEUE_FULL",
            "Authentication verification queue is full. Please try again shortly."
          )
        );
      }

      return new Promise<T>((resolve, reject) => {
        const task: QueuedTask<T> = {
          operation,
          resolve,
          reject,
          timer: null,
          started: false,
          settled: false,
        };

        task.timer = setTimeout(() => {
          task.timer = null;
          if (task.started || task.settled) {
            return;
          }
          task.settled = true;
          const idx = queue.indexOf(task);
          if (idx !== -1) {
            queue.splice(idx, 1);
          }
          reject(
            new ScryptLimiterError(
              "SCRYPT_QUEUE_TIMEOUT",
              "Authentication verification timed out while waiting in queue."
            )
          );
        }, config.queueTimeoutMs);

        queue.push(task);
      });
    },

    getStats(): ScryptLimiterStats {
      return {
        activeCount,
        queuedCount: queue.length,
        maxConcurrent: config.maxConcurrent,
        maxQueue: config.maxQueue,
        queueTimeoutMs: config.queueTimeoutMs,
      };
    },
  };
}

const globalForScryptLimiter = globalThis as unknown as {
  authScryptLimiter: ManagedScryptLimiter | undefined;
};

/**
 * Shared process-wide scrypt concurrency limiter with production settings:
 * maxConcurrent = 4, maxQueue = 16, queueTimeoutMs = 10_000.
 */
export const authScryptLimiter: ManagedScryptLimiter =
  globalForScryptLimiter.authScryptLimiter ?? createScryptLimiter();

globalForScryptLimiter.authScryptLimiter = authScryptLimiter;
