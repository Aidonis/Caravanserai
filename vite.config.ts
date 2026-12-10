import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const clientRoot = fileURLToPath(new URL("./src/client", import.meta.url));
const publicDir = fileURLToPath(new URL("./public", import.meta.url));
const outDir = fileURLToPath(new URL("./dist/client", import.meta.url));

const vitePort = Number(process.env.VITE_PORT || 5173);
const workerPort = Number(process.env.WORKER_PORT || 8787);

export default defineConfig({
  root: clientRoot,
  publicDir,
  server: {
    host: "127.0.0.1",
    port: vitePort,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${workerPort}` },
      "/parties": { target: `http://127.0.0.1:${workerPort}`, ws: true },
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
  },
});
