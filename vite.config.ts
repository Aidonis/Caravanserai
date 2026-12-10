import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const clientRoot = fileURLToPath(new URL("./src/client", import.meta.url));
const publicDir = fileURLToPath(new URL("./public", import.meta.url));
const outDir = fileURLToPath(new URL("./dist/client", import.meta.url));

export default defineConfig({
  root: clientRoot,
  publicDir,
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8787" },
      "/parties": { target: "http://127.0.0.1:8787", ws: true },
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
  },
});
