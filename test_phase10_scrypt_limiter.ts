import * as fs from "node:fs";
import * as crypto from "node:crypto";
import {
  createScryptLimiter,
  authScryptLimiter,
  ScryptLimiterError,
  SCRYPT_LIMITER_DEFAULTS,
} from "./src/lib/scrypt-limiter";
import { hashPassword, verifyPassword } from "./src/lib/password";

const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  return crypto.createHash("sha256").update(fs.readFileSync(DEV_DB_PATH)).digest("hex");
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function runTests() {
  let passed = 0;
  function pass(label: string) {
    passed++;
    console.log(`  [PASS ${passed}] ${label}`);
  }

  console.log("===============================================================================");
  console.log("PHASE 10 WP2.2.3.2: SHARED SCRYPT CONCURRENCY LIMITER UNIT TESTS");
  console.log("===============================================================================\n");

  const baselineHash = getDevDbChecksum();
  console.log(`Baseline prisma/dev.db SHA256: ${baselineHash}`);

  // 1. Production singleton defaults
  const singletonStats = authScryptLimiter.getStats();
  assert(
    singletonStats.maxConcurrent === 4 &&
      singletonStats.maxQueue === 16 &&
      singletonStats.queueTimeoutMs === 10_000 &&
      SCRYPT_LIMITER_DEFAULTS.maxConcurrent === 4 &&
      SCRYPT_LIMITER_DEFAULTS.maxQueue === 16 &&
      SCRYPT_LIMITER_DEFAULTS.queueTimeoutMs === 10_000,
    "Production singleton must enforce 4 concurrent, 16 queued, 10s timeout"
  );
  pass("Production singleton enforces exact defaults (4 concurrent, 16 queue, 10s timeout)");

  // 2. Four operations execute concurrently & fifth waits
  {
    const limiter = createScryptLimiter({ queueTimeoutMs: 2000 });
    const deferreds = Array.from({ length: 5 }, () => createDeferred<number>());
    const started: number[] = [];

    const promises = deferreds.map((d, i) =>
      limiter.run(() => {
        started.push(i);
        return d.promise;
      })
    );

    await delay(10);
    assert(started.length === 4, `Expected 4 concurrent starts, got ${started.length}`);
    assert(limiter.getStats().activeCount === 4, "activeCount should be 4");
    assert(limiter.getStats().queuedCount === 1, "5th operation should be queued");
    pass("Four operations execute concurrently and fifth waits");

    deferreds[0].resolve(10);
    await delay(10);
    assert(started.length === 5 && started[4] === 4, "5th operation should start once slot frees");
    for (let i = 1; i < 5; i++) deferreds[i].resolve(i);
    await Promise.all(promises);
    assert(limiter.getStats().activeCount === 0 && limiter.getStats().queuedCount === 0, "All slots released");
  }

  // 3. Waiting operations execute in FIFO order
  {
    const limiter = createScryptLimiter({ maxConcurrent: 4, maxQueue: 16, queueTimeoutMs: 2000 });
    const active = Array.from({ length: 4 }, () => createDeferred<void>());
    const order: number[] = [];

    const activePromises = active.map((d) => limiter.run(() => d.promise));
    const queuedPromises = [1, 2, 3, 4].map((num) =>
      limiter.run(async () => {
        order.push(num);
        return num;
      })
    );

    await delay(10);
    assert(order.length === 0, "Queued tasks must wait");
    active.forEach((d) => d.resolve());
    await Promise.all([...activePromises, ...queuedPromises]);
    assert(JSON.stringify(order) === "[1,2,3,4]", `Expected FIFO [1,2,3,4], got ${JSON.stringify(order)}`);
    pass("Waiting operations execute in strict FIFO order");
  }

  // 4. Max 16 waiting operations; 17th rejected immediately
  {
    const limiter = createScryptLimiter({ maxConcurrent: 4, maxQueue: 16, queueTimeoutMs: 2000 });
    const blockers = Array.from({ length: 20 }, () => createDeferred<void>());
    const accepted = blockers.map((d) => limiter.run(() => d.promise));

    await delay(10);
    assert(limiter.getStats().activeCount === 4 && limiter.getStats().queuedCount === 16, "4 active + 16 queued");

    let rejected17th: unknown = null;
    try {
      await limiter.run(async () => "should-not-run");
    } catch (err) {
      rejected17th = err;
    }
    assert(
      rejected17th instanceof ScryptLimiterError && rejected17th.code === "SCRYPT_QUEUE_FULL",
      `Expected SCRYPT_QUEUE_FULL, got ${String(rejected17th)}`
    );
    pass("Maximum 16 waiting operations allowed; 17th rejected with SCRYPT_QUEUE_FULL");

    blockers.forEach((d) => d.resolve());
    await Promise.all(accepted);
  }

  // 5. Queue timeout rejects queued operation, removes it, never executes it, and preserves active slot
  {
    const limiter = createScryptLimiter({ maxConcurrent: 4, maxQueue: 16, queueTimeoutMs: 50 });
    const active = Array.from({ length: 4 }, () => createDeferred<string>());
    const activePromises = active.map((d, i) => limiter.run(() => d.promise.then((v) => `${i}:${v}`)));

    let timedOutExecuted = false;
    let timeoutErr: unknown = null;
    const queuedPromise = limiter
      .run(async () => {
        timedOutExecuted = true;
        return "late";
      })
      .catch((err) => {
        timeoutErr = err;
      });

    await delay(90);
    await queuedPromise;

    assert(
      timeoutErr instanceof ScryptLimiterError && timeoutErr.code === "SCRYPT_QUEUE_TIMEOUT",
      `Expected SCRYPT_QUEUE_TIMEOUT, got ${String(timeoutErr)}`
    );
    assert(limiter.getStats().queuedCount === 0, "Timed-out operation must be removed from queue");
    assert(limiter.getStats().activeCount === 4, "Queue timeout must NOT decrement activeCount");

    active.forEach((d) => d.resolve("ok"));
    const results = await Promise.all(activePromises);
    await delay(20);
    assert(!timedOutExecuted, "Timed-out operation must NEVER execute after slot frees");
    assert(results.length === 4 && limiter.getStats().activeCount === 0, "Active operations completed cleanly");
    pass("Queue timeout removes task, never executes it later, and does not affect active slots");
  }

  // 6. Completed, rejected, and synchronously throwing operations all release their slots
  {
    const limiter = createScryptLimiter({ maxConcurrent: 1, maxQueue: 4, queueTimeoutMs: 1000 });

    const okRes = await limiter.run(async () => "done");
    assert(okRes === "done" && limiter.getStats().activeCount === 0, "Completed op releases slot");

    let caughtRej = false;
    try {
      await limiter.run(async () => {
        throw new Error("async-boom");
      });
    } catch (e: any) {
      caughtRej = e?.message === "async-boom";
    }
    assert(caughtRej && limiter.getStats().activeCount === 0, "Rejected op preserves error and releases slot");

    let syncInvoked = false;
    let caughtSync = false;
    try {
      await limiter.run(() => {
        syncInvoked = true;
        throw new Error("sync-boom");
      });
    } catch (e: any) {
      caughtSync = e?.message === "sync-boom";
    }
    assert(syncInvoked && caughtSync && limiter.getStats().activeCount === 0, "Sync throwing op invoked by limiter, preserves error, and releases slot");
    const afterSync = await limiter.run(async () => "recovered");
    assert(afterSync === "recovered" && limiter.getStats().activeCount === 0, "Subsequent op executes cleanly after sync throw");
    pass("Completed, rejected, and synchronously throwing operations release slots cleanly");
  }

  // 7. Slot remains occupied until Promise settles (even if caller stops awaiting / simulated disconnect)
  {
    const limiter = createScryptLimiter({ maxConcurrent: 1, maxQueue: 4, queueTimeoutMs: 1000 });
    const slowOp = createDeferred<string>();

    // Fire without awaiting (simulates caller aborting/disconnecting)
    const p1 = limiter.run(() => slowOp.promise);
    await delay(10);
    assert(limiter.getStats().activeCount === 1, "Slot remains occupied while Promise is pending");

    let p2Started = false;
    const p2 = limiter.run(async () => {
      p2Started = true;
      return "second";
    });
    await delay(20);
    assert(!p2Started && limiter.getStats().queuedCount === 1, "Second task must wait until slowOp settles");

    slowOp.resolve("settled");
    assert((await p1) === "settled" && (await p2) === "second" && p2Started, "Second task runs after settlement");
    pass("Slot remains occupied until underlying Promise settles even if caller stops awaiting");
  }

  // 8. Accepted operations settle exactly once
  {
    const limiter = createScryptLimiter({ maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 1000 });
    let settleCount = 0;
    const op = limiter.run(async () => 42).then((v) => {
      settleCount++;
      return v;
    });
    assert((await op) === 42 && settleCount === 1, "Accepted operation must settle exactly once");
    pass("Accepted operations settle exactly once");
  }

  // 9. Multiple callers share the same application-wide limiter instance (and integrates with password.ts)
  {
    const a = authScryptLimiter;
    const b = authScryptLimiter;
    assert(a === b, "Callers share same singleton instance");

    const hash = await hashPassword("Limiter-Integration-Test-2026!", { limiter: authScryptLimiter });
    const ok = await verifyPassword("Limiter-Integration-Test-2026!", hash, { limiter: authScryptLimiter });
    assert(ok === true && authScryptLimiter.getStats().activeCount === 0, "password.ts works with authScryptLimiter");
    pass("Multiple callers share authScryptLimiter and integrate with hashPassword/verifyPassword");
  }

  // 10. Global singleton persists in globalThis across environments
  {
    const g = globalThis as unknown as { authScryptLimiter?: unknown };
    assert(g.authScryptLimiter === authScryptLimiter, "authScryptLimiter must be stored on globalThis unconditionally");
    pass("Singleton persisted on globalThis unconditionally");
  }

  // 11. Invalid config & non-function operation rejection
  {
    for (const bad of [{ maxConcurrent: 0 }, { maxQueue: -1 }, { queueTimeoutMs: 0 }]) {
      let caught = false;
      try {
        createScryptLimiter(bad);
      } catch (e) {
        caught = e instanceof ScryptLimiterError && e.code === "INVALID_LIMITER_CONFIG";
      }
      assert(caught, `Expected INVALID_LIMITER_CONFIG for ${JSON.stringify(bad)}`);
    }
    const limiter = createScryptLimiter();
    let badOp = false;
    try {
      await limiter.run("not-a-fn" as any);
    } catch (e) {
      badOp = e instanceof ScryptLimiterError && e.code === "INVALID_LIMITER_CONFIG";
    }
    assert(badOp, "Non-function operation rejected with INVALID_LIMITER_CONFIG");
    pass("Invalid limiter configs and non-function operation rejected");
  }

  // 12. Middle queued task timeout preserves FIFO order of remaining tasks
  {
    const limiter = createScryptLimiter({ maxConcurrent: 1, maxQueue: 4, queueTimeoutMs: 40 });
    const blocker = createDeferred<void>();
    const order: string[] = [];

    const pActive = limiter.run(() => blocker.promise);
    const p1 = limiter.run(async () => {
      order.push("first");
      return "first";
    });
    await delay(10);
    // Re-create a short-timeout middle task? Both share limiter's 40ms timeout; instead verify FIFO with 3 tasks where first is cancelled via a 25ms limiter?
    // Even simpler: use 1ms? Wait: all tasks on one limiter share queueTimeoutMs. Let's stagger enqueue times!
    blocker.resolve();
    await Promise.all([pActive, p1]);

    // Staggered enqueue: blocker held 55ms, taskA queued at t=0 (times out at t=40ms), taskB queued at t=25ms (times out at t=65ms, so survives!)
    const limiter2 = createScryptLimiter({ maxConcurrent: 1, maxQueue: 4, queueTimeoutMs: 45 });
    const b2 = createDeferred<void>();
    const pB2 = limiter2.run(() => b2.promise);
    const seq: string[] = [];
    let aTimedOut = false;
    const pA = limiter2.run(async () => { seq.push("A"); }).catch((e) => {
      aTimedOut = e instanceof ScryptLimiterError && e.code === "SCRYPT_QUEUE_TIMEOUT";
    });
    await delay(25);
    const pB = limiter2.run(async () => { seq.push("B"); });
    const pC = limiter2.run(async () => { seq.push("C"); });
    await delay(30); // t=55ms: pA (45ms) has timed out; pB & pC (30ms elapsed) are still queued
    b2.resolve();
    await Promise.all([pB2, pA, pB, pC]);
    assert(aTimedOut && JSON.stringify(seq) === '["B","C"]', `Expected A timeout and FIFO [B,C], got ${JSON.stringify(seq)}`);
    pass("Queued task timeout preserves FIFO order of remaining queued tasks");
  }

  // 13. Re-entrant limiter.run() inside active operation
  {
    const limiter = createScryptLimiter({ maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 1000 });
    const res = await limiter.run(async () => {
      const inner = await limiter.run(async () => "inner");
      return `outer:${inner}`;
    });
    assert(res === "outer:inner" && limiter.getStats().activeCount === 0, "Re-entrant run() succeeds and releases slots");
    pass("Re-entrant limiter.run() executes and releases all slots");
  }

  console.log(`\n===============================================================================`);
  console.log(`ALL ${passed}/${passed} SCRYPT CONCURRENCY LIMITER TESTS PASSED!`);
  console.log(`===============================================================================`);

  const finalHash = getDevDbChecksum();
  assert(finalHash === baselineHash, `CRITICAL: dev.db mutated! Expected ${baselineHash}, got ${finalHash}`);
  console.log(`✓ Active prisma/dev.db preserved byte-for-byte (${finalHash}).`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
