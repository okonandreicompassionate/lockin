import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "dist");
const supabaseUrl = process.env.SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !publishableKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY before building.");
}

let parsedUrl;
try {
  parsedUrl = new URL(supabaseUrl);
} catch {
  throw new Error("SUPABASE_URL must be a valid HTTPS URL.");
}
if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
  throw new Error("SUPABASE_URL must be an HTTPS URL without embedded credentials.");
}

const isPublishableKey = publishableKey.startsWith("sb_publishable_");
const isLegacyAnonKey = (() => {
  try {
    const payload = JSON.parse(
      Buffer.from(publishableKey.split(".")[1], "base64url").toString("utf8"),
    );
    return payload.role === "anon";
  } catch {
    return false;
  }
})();
if (!isPublishableKey && !isLegacyAnonKey) {
  throw new Error(
    "SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key or legacy anon key, never a secret/service-role key.",
  );
}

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

await writeFile(
  path.join(output, "config.js"),
  `window.CONFIG=${JSON.stringify({
    SUPABASE_URL: parsedUrl.toString().replace(/\/$/, ""),
    SUPABASE_KEY: publishableKey,
  })};\n`,
);
