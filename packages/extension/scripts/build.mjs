import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const outDir = resolve(root, "dist");
const common = { outDir, emptyOutDir: false, target: "chrome111" };
const config = {
  root,
  envDir: resolve(root, "../.."),
  publicDir: false,
  configFile: false,
  resolve: { tsconfigPaths: true },
};
await rm(outDir, { recursive: true, force: true });

for (const [name, path, format] of [
  ["background", "background/index.ts", "es"],
  ["content", "content/index.tsx", "iife"],
  ["wallet-bridge", "content/wallet-bridge.ts", "iife"],
]) {
  await build({
    ...config,
    plugins: [react()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      ...common,
      lib: { entry: resolve(root, "src", path), name: "Hover", formats: [format], fileName: () => `${name}.js` },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
}

await build({
  ...config,
  root: resolve(root, "src/popup"),
  base: "./",
  plugins: [react()],
  build: {
    ...common,
    rolldownOptions: {
      output: { entryFileNames: "popup.js", assetFileNames: "popup[extname]" },
    },
  },
});
await rename(resolve(outDir, "index.html"), resolve(outDir, "popup.html"));

const manifestPath = resolve(root, "public/manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
await mkdir(resolve(outDir, "icons"), { recursive: true });
let missing = false;
for (const [size, path] of Object.entries(manifest.icons)) {
  try {
    await copyFile(resolve(root, "../../brand", path), resolve(outDir, path));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    console.warn(`Warning: brand/${path} is missing. Omitting it from the built manifest.`);
    delete manifest.icons[size];
    delete manifest.action.default_icon[size];
    missing = true;
  }
}
if (Object.keys(manifest.icons).length === 0) {
  delete manifest.icons;
  delete manifest.action.default_icon;
}
const outputManifest = resolve(outDir, "manifest.json");
if (missing) await writeFile(outputManifest, JSON.stringify(manifest, null, 2) + "\n");
else await copyFile(manifestPath, outputManifest);
