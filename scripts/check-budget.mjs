import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = "dist";
const limit = 14000;
const lfsMagic = Buffer.from("version");
const external =
  /<link\b(?! rel="canonical")|<script[^>]+src=|<iframe|<use[^>]+href=["']?[^#"']|@import|@font-face/i;

const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".html"))
  .sort();

const pointers = readdirSync(join(root, "press"), {
  recursive: true,
  encoding: "utf8",
}).filter(
  (file) =>
    /\.(webp|mp4)$/.test(file) &&
    readFileSync(join(root, "press", file))
      .subarray(0, 7)
      .equals(lfsMagic),
);
if (pointers.length) {
  console.error(`Git LFS pointers instead of media: ${pointers.join(", ")}`);
  process.exit(1);
}

let failed = pages.length === 0;
const rows = pages.map((file) => {
  const html = readFileSync(join(root, file));
  const gzip = gzipSync(html, { level: 9 }).length;
  const brotli = brotliCompressSync(html, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
  const problems = [
    gzip > limit && `over ${limit} B gzip`,
    external.test(html.toString()) && "external resource",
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
