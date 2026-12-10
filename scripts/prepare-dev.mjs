import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

// Wrangler validates the assets binding even during local dev, so make sure the
// build output directory exists before the worker starts.
mkdirSync(resolve(process.cwd(), "dist", "client"), { recursive: true });

// Apply local D1 migrations so local dev needs zero Cloudflare account or login.
execSync("npx wrangler d1 migrations apply caravan-db --local", {
  stdio: "inherit",
  env: process.env,
});
