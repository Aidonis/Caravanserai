import { spawn } from "node:child_process";

const vitePort = process.env.VITE_PORT || "5173";
const workerPort = process.env.WORKER_PORT || "8787";

const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const cmd = `${npxCmd} concurrently -k -s first -n worker,vite -c yellow,cyan "${npxCmd} wrangler dev --port ${workerPort} --ip 127.0.0.1" "${npxCmd} vite --port ${vitePort}"`;

const child = spawn(cmd, {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    VITE_PORT: vitePort,
    WORKER_PORT: workerPort,
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
