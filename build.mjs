import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "dist");

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const name of await readdir(root)) {
  if (
    ["index.html", "manifest.json", "sw.js", "apple-touch-icon.png", "favicon.png",
      "icon-192.png", "icon-512.png"].includes(name)
  ) {
    await cp(path.join(root, name), path.join(output, name));
  }
}
