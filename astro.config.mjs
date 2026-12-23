import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { defineConfig } from "astro/config";

const renders = new URL("public/renders/", import.meta.url);
const hash = createHash("sha256");
for (const file of readdirSync(renders).sort()) {
  hash.update(file).update(readFileSync(new URL(file, renders)));
}

export default defineConfig({
  site: "https://stevedv.com",
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "always" },
  vite: {
    worker: { format: "es" },
    build: { assetsInlineLimit: () => true },
    define: { RENDERS_VERSION: JSON.stringify(hash.digest("hex").slice(0, 8)) },
  },
});
