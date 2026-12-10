import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const vitePort = process.env.VITE_PORT || "5173";
const workerPort = process.env.WORKER_PORT || "8787";
const persistTo =
  process.env.WRANGLER_PERSIST_TO || `.wrangler/state-${vitePort}`;

// Wrangler validates the assets binding even during local dev, so make sure the
// build output directory exists before the worker starts.
mkdirSync(resolve(process.cwd(), "dist", "client"), { recursive: true });

// Apply local D1 migrations so local dev needs zero Cloudflare account or login.
// Persist into the same per-port state directory wrangler dev uses, otherwise
// parallel worktrees on different ports would share (and race on) one database.
execSync(
  `npx wrangler d1 migrations apply caravan-db --local --persist-to "${persistTo}"`,
  {
    stdio: "inherit",
    env: process.env,
  },
);

console.log(
  `[prepare-dev] local D1 ready (vite :${vitePort}, worker :${workerPort}, persist-to ${persistTo})`,
);
