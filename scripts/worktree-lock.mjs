import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// A single-writer lock for one worktree, so parallel agents (or a stray
// Playwright run) never share ports, state directories or test output.
const LOCK_FILENAME = ".worktree.lock";

function lockPathFor(cwd) {
  return resolve(cwd, LOCK_FILENAME);
}

function readLock(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return { exists: false, data: null };
    }
    throw error;
  }
  try {
    return { exists: true, data: JSON.parse(raw) };
  } catch {
    // Unparseable lock files are treated as stale.
    return { exists: true, data: null };
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return error.code === "EPERM";
  }
}

function describeHolder(lockPath, data) {
  const pid = data?.pid ?? "unknown";
  const label = data?.label ?? "unknown";
  const acquiredAt = data?.acquiredAt ?? "unknown";
  return `${lockPath} is held by PID ${pid} (label "${label}", acquired ${acquiredAt})`;
}

/**
 * Acquire the worktree lock. Throws if another live process holds it.
 * @param {string} label Human readable name for the current holder.
 * @param {string} [cwd] Directory containing the lock file (defaults to cwd).
 * @returns {string} Absolute path of the lock file.
 */
export function acquireWorktreeLock(label, cwd = process.cwd()) {
  const lockPath = lockPathFor(cwd);
  const payload = {
    pid: process.pid,
    label,
    acquiredAt: new Date().toISOString(),
  };
  const contents = `${JSON.stringify(payload, null, 2)}\n`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { exists, data } = readLock(lockPath);

    if (exists && data && isProcessAlive(data.pid)) {
      throw new Error(
        `Cannot acquire worktree lock: ${describeHolder(lockPath, data)}. ` +
          `Wait for it to finish, or delete the lock file if that process is gone.`,
      );
    }

    if (exists) {
      // Stale (or unreadable) lock: remove it and retry.
      try {
        unlinkSync(lockPath);
      } catch (error) {
        if (error.code !== "ENOENT") {
          throw error;
        }
      }
    }

    try {
      writeFileSync(lockPath, contents, { encoding: "utf8", flag: "wx" });
      return lockPath;
    } catch (error) {
      if (error.code !== "EEXIST") {
        throw error;
      }
      // Another process won the race; re-check it on the next attempt.
    }
  }

  throw new Error(
    `Cannot acquire worktree lock: ${lockPath} kept changing after 3 attempts.`,
  );
}

/**
 * Release a lock previously returned by acquireWorktreeLock().
 * Leaves locks owned by other live processes alone.
 * @param {string} lockPath Absolute path returned by acquireWorktreeLock().
 * @returns {boolean} true when the lock file was removed.
 */
export function releaseWorktreeLock(lockPath) {
  if (!lockPath) {
    return false;
  }
  try {
    const { exists, data } = readLock(lockPath);
    if (!exists) {
      return false;
    }
    if (data && data.pid !== process.pid) {
      return false;
    }
    unlinkSync(lockPath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

function isCli() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

async function runCli(argv) {
  const [mode, ...rest] = argv;
  const label = rest[0] || "manual";
  const lockPath = lockPathFor(process.cwd());

  if (mode === "--status") {
    const { exists, data } = readLock(lockPath);
    if (!exists) {
      console.log(`free: ${lockPath} does not exist`);
      return 0;
    }
    console.log(`held: ${describeHolder(lockPath, data)}`);
    return data && isProcessAlive(data.pid) ? 3 : 4;
  }

  if (mode === "--release") {
    const { exists } = readLock(lockPath);
    if (!exists) {
      console.log(`free: ${lockPath} does not exist`);
      return 0;
    }
    unlinkSync(lockPath);
    console.log(`released: ${lockPath}`);
    return 0;
  }

  if (mode === "--hold") {
    const held = acquireWorktreeLock(label);
    console.log(`acquired: ${held} (label "${label}", pid ${process.pid})`);
    console.log("holding until SIGINT/SIGTERM...");
    // Signal listeners alone do not keep the event loop alive, so hold it open
    // with a far-future timer until a signal arrives.
    const keepAlive = setTimeout(() => {}, 2 ** 31 - 1);
    try {
      await new Promise((resolveWait) => {
        process.once("SIGINT", resolveWait);
        process.once("SIGTERM", resolveWait);
      });
    } finally {
      clearTimeout(keepAlive);
      releaseWorktreeLock(held);
      console.log(`released: ${held}`);
    }
    return 0;
  }

  // Default: exercise the acquire/release cycle and exit, which doubles as a
  // smoke test for the lock itself.
  const held = acquireWorktreeLock(label);
  console.log(`acquired: ${held} (label "${label}", pid ${process.pid})`);
  releaseWorktreeLock(held);
  console.log(`released: ${held}`);
  return 0;
}

if (isCli()) {
  try {
    process.exitCode = await runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
