import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = "dist";
const limit = 14000;
const external = /<link[^>]+rel=["']?stylesheet|<script[^>]+src=/i;

const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".html"))
  .sort();

let failed = false;
const rows = pages.map((file) => {
  const html = readFileSync(join(root, file));
  const gzip = gzipSync(html, { level: 9 }).length;
  const brotli = brotliCompressSync(html, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
  const problems = [
    gzip > limit && `over ${limit} B gzip`,
    external.test(html.toString()) && "external CSS/JS",
  ].filter(Boolean);
  if (problems.length) failed = true;
  const route =
    "/" +
    relative(root, join(root, file))
      .replace(/(^|\/)index\.html$/, "")
      .replace(/\.html$/, "");
  return {
    route,
    raw: html.length,
    gzip,
    brotli,
    problems: problems.join(", ") || "ok",
  };
});

console.table(rows);
if (failed) {
  console.error(
    `Budget check failed: every page must be self-contained and at most ${limit} B gzip.`,
  );
  process.exit(1);
}
