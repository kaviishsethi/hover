// Builds the X theme test harness into sandbox-dist/ as a classic script, so index.html also opens from file://.
// dist/ stays the Chrome MV3 extension only.
import { copyFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const outDir = resolve(root, "sandbox-dist");
await rm(outDir, { recursive: true, force: true });

await build({
  root,
  configFile: false,
  publicDir: false,
  resolve: { tsconfigPaths: true },
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir,
    emptyOutDir: false,
    target: "chrome111",
    lib: { entry: resolve(root, "sandbox/main.tsx"), name: "HoverSandbox", formats: ["iife"], fileName: () => "sandbox.js" },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
await copyFile(resolve(root, "sandbox/index.html"), resolve(outDir, "index.html"));
console.log(`Sandbox ready: ${resolve(outDir, "index.html")}`);
