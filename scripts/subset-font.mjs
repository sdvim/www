import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tiers } from "../src/screens/air.ts";
import { encodeFont, shrink, Source, upTo } from "./subset-font-woff2.mjs";

const release =
  "https://fonts.gstatic.com/s/googlesans/v77/4Ua_rENHsxJlGDuGo1OIlJfC6l_24rlCK1Yo_Iqcsih3SAyH6cAwhX9RFD48TE63OOYKtr";
const sources = { 400: "wEIKli.ttf", 500: "w2IKli.ttf", 600: "zaJ6li.ttf" };
const MEDIUM_BETWEEN_MASTERS = 0.66;

const halve = (value) => Math.round(value / 2);
const pad = (number) => `${number}`.padStart(2, "0");
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const subsets = {
  "hub/google-sans": [
    {
      weight: 500,
      lines: [
        "Air quality",
        "Near you",
        "From airnow.gov",
        "From Open-Meteo",
        "Simulated",
        "© OpenStreetMap",
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        "abcdefghijklmnopqrstuvwxyz",
        "0123456789 .,-/&'()#",
        ...tiers.flatMap(({ name, advice }) => [name, advice]),
        ...days.flatMap((day) => months.map((month) => `${day}, ${month} 1`)),
        ...months.flatMap((month) =>
          upTo(31).map((date) => `${month} ${date}`),
        ),
      ],
    },
    {
      weight: 400,
      lines: upTo(130).flatMap((degrees) => [`${degrees}°`, `-${degrees}°`]),
    },
    { weight: 400, tabular: true, lines: upTo(59).map((m) => `12:${pad(m)}`) },
    { weight: 500, tabular: true, lines: ["0123456789"] },
    { weight: 600, tabular: true, lines: ["0123456789 AQI"] },
  ],
  "look-and-talk/google-sans-regular": [
    {
      weight: 400,
      lines: [
        "Partly cloudy",
        "↑ ↓",
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        "abcdefghijklmnopqrstuvwxyz",
        "0123456789 .,-?!’°",
      ],
    },
  ],
};
const subset = process.argv[2];
const uses = subsets[subset];
const output = new URL(`../src/screens/${subset}.woff2`, import.meta.url);

const folder = mkdtempSync(join(tmpdir(), "subset-font-"));
const fonts = {};
for (const [weight, file] of Object.entries(sources)) {
  const response = await fetch(release + file);
  if (!response.ok) throw new Error(`${response.status} for weight ${weight}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  writeFileSync(join(folder, `${weight}.ttf`), bytes);
  fonts[weight] = new Source(bytes);
}

const shape = (weight, features, lines) =>
  execFileSync(
    "hb-shape",
    [
      "--no-glyph-names",
      "--output-format=json",
      `--features=${features}`,
      join(folder, `${weight}.ttf`),
    ],
    {
      input: lines.join("\n"),
      env: { ...process.env, LC_ALL: "en_US.UTF-8" },
      encoding: "utf8",
    },
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const characters = new Map();
const tabular = new Map();
const weights = new Map();
const kerning = new Map();
for (const { weight, tabular: isTabular, lines } of uses) {
  const tnum = isTabular ? "tnum,-calt" : "-tnum";
  const plain = shape(weight, `${tnum},-kern`, lines);
  shape(weight, tnum, lines).forEach((line, row) =>
    line.forEach(({ g: id, cl, ax }, i) => {
      const character = lines[row][cl];
      if (!characters.has(character)) characters.set(character, id);
      if (characters.get(character) !== id)
        tabular.set(characters.get(character), id);
      weights.set(id, (weights.get(id) ?? new Set()).add(weight));
      const kern = halve(ax - plain[row][i].ax);
      const next = line[i + 1]?.g;
      if (!kern) return;
      if (!kerning.has(id)) kerning.set(id, new Map());
      if (!kerning.get(id).has(next)) kerning.get(id).set(next, kern);
    }),
  );
}
const raisedColon = shape(400, "tnum", ["12:58"])[0][2].g;
weights.set(raisedColon, new Set([400]));
rmSync(folder, { recursive: true });

const encoded = [...characters].sort(([a], [b]) => (a < b ? -1 : 1));
const ids = [
  0,
  ...encoded.map(([, id]) => id),
  ...tabular.values(),
  raisedColon,
];
const glyphs = ids.map((id) => {
  if (!id) return { advance: 300, ends: [], points: [], masters: [] };
  const [weight, ...others] = weights.get(id);
  const outline = shrink(fonts[others.length ? 400 : weight].glyph(id), 2);
  const masters = others.length ? [shrink(fonts[600].glyph(id), 2)] : [];
  return { ...outline, masters };
});

const woff2 = encodeFont({
  tables: fonts[500].tables,
  shrunkBy: 2,
  unitsPerEm: 500,
  ids,
  glyphs,
  encoded,
  kerning,
  swaps: {
    calt: [[characters.get(":"), raisedColon]],
    tnum: [...tabular],
  },
  heaviest: 600,
  peaks: [1],
  middle: MEDIUM_BETWEEN_MASTERS,
  copyright:
    "Copyright 2025 The Google Sans Project Authors (github.com/googlefonts/googlesans)",
});
writeFileSync(output, woff2);
console.log(`${woff2.length} bytes, ${glyphs.length} glyphs`);
