import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { acquireWorktreeLock, releaseWorktreeLock } from "./worktree-lock.mjs";

// Thin wrapper around `npx playwright test` that takes the per-worktree lock,
// forwards CLI args (e.g. a single spec file), and never leaves handles or a
// lock file behind on Windows.
const LOCK_LABEL = "playwright-e2e";
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

const cliPath = ["node_modules/@playwright/test/cli.js", "node_modules/playwright/cli.js"]
  .map((candidate) => resolve(process.cwd(), candidate))
  .find((candidate) => existsSync(candidate));

if (!cliPath) {
  console.error(
    "Cannot find the Playwright CLI. Run `npm install` in this worktree first.",
  );
  process.exit(1);
}

let lockPath;
try {
  lockPath = acquireWorktreeLock(LOCK_LABEL);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

let child;
try {
  child = spawn(process.execPath, [cliPath, "test", ...process.argv.slice(2)], {
    // stdin is ignored so Playwright can never block on a piped console.
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
    env: process.env,
  });
} catch (error) {
  releaseWorktreeLock(lockPath);
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const signalHandlers = new Map();
for (const signal of FORWARDED_SIGNALS) {
  const handler = () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(signal);
    }
  };
  signalHandlers.set(signal, handler);
  process.on(signal, handler);
}

let exitCode = 1;
try {
  exitCode = await new Promise((resolveExit) => {
    child.once("error", (error) => {
      console.error(error instanceof Error ? error.message : error);
      resolveExit(1);
    });
    child.once("exit", (code, signal) => {
      resolveExit(signal ? 130 : (code ?? 1));
    });
  });
} finally {
  for (const [signal, handler] of signalHandlers) {
    process.off(signal, handler);
  }
  releaseWorktreeLock(lockPath);
}

process.exitCode = exitCode;
