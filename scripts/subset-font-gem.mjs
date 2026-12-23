import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeFont, shrink, Source } from "./subset-font-woff2.mjs";

process.env.LC_ALL = "en_US.UTF-8";
const screens = new URL("../src/screens/", import.meta.url);
const release =
  "https://raw.githubusercontent.com/google/fonts/fa826bb2a3e26df8c1bee99351fc0d039aeed7d2/ofl/googlesansflex/GoogleSansFlex%5BROND,opsz,slnt,wdth,wght%5D.ttf";
const SHRUNK_BY = 4;
const SILKA_SIZED_EM = 510;
const text = "ROND=0,slnt=0,opsz=12,wdth=100";
const instances = {
  regular: `${text},wght=340`,
  semibold: `${text},wght=600`,
  clock: "ROND=0,slnt=0,opsz=18,wdth=125,wght=900",
};

const digits = [..."0123456789"];
const capitals = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const characters = [
  ...` !#$%&'()*+,-./:;?@’”…${digits.join("")}${capitals}${capitals.toLowerCase()}`,
].sort();
const quoted = ["gem/content.ts", "player.ts"].flatMap((file) =>
  readFileSync(new URL(file, screens), "utf8").match(/"[^"\n]*\w[^"\n]*"/g),
);
const dates = Array.from({ length: 365 }, (_, i) => new Date(2027, 0, i + 1));
const format = (date, options) => date.toLocaleDateString("en-US", options);
const lines = [
  ...quoted.map((line) =>
    [...line].filter((character) => characters.includes(character)).join(""),
  ),
  ...dates.flatMap((date) => [
    format(date, { month: "long", day: "numeric" }),
    format(date, { month: "short", year: "numeric" }),
    format(date, { weekday: "long" }),
    format(date, { weekday: "short" }).toUpperCase(),
  ]),
  "Spotify Camera Mail Calendar Instagram Essential Inbox",
  "LTE+ JIO Yes No Maybe No events All clean!",
  "Messages Message from Visitor now Aa ABC",
  "PANO PHOTO VIDEO SLOMO TIMELAPSE No camera 1x",
];

const response = await fetch(release);
if (!response.ok) throw new Error(`${response.status} for ${release}`);
const folder = mkdtempSync(join(tmpdir(), "subset-font-"));
const whole = join(folder, "whole.ttf");
writeFileSync(whole, Buffer.from(await response.arrayBuffer()));
const fonts = {};
for (const [name, variations] of Object.entries(instances)) {
  const file = join(folder, `${name}.ttf`);
  execFileSync("hb-subset", [
    whole,
    `--text=${characters.join("")}`,
    "--layout-features=kern,ss01",
    `--variations=${variations}`,
    `--output-file=${file}`,
  ]);
  fonts[name] = new Source(readFileSync(file));
}
const shape = (features, input) =>
  execFileSync(
    "hb-shape",
    [
      "--no-glyph-names",
      "--output-format=json",
      `--features=ss01,${features}`,
      join(folder, "regular.ttf"),
    ],
    {
      input: input.join("\n"),
      encoding: "utf8",
    },
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const encoded = shape("-kern", characters).map(([{ g }], i) => [
  characters[i],
  g,
]);
const idOf = new Map(encoded);
const kerning = new Map();
const plain = shape("-kern", lines);
shape("kern", lines).forEach((line, row) =>
  line.forEach(({ g: id, ax }, i) => {
    const kern = Math.round((ax - plain[row][i].ax) / SHRUNK_BY);
    if (!kern) return;
    if (!kerning.has(id)) kerning.set(id, new Map());
    kerning.get(id).set(line[i + 1].g, kern);
  }),
);
rmSync(folder, { recursive: true });

const draw = (name, id) => shrink(fonts[name].glyph(id), SHRUNK_BY);
const blend = (from, to, amount) => {
  const mix = (a, b) => Math.round(a + (b - a) * amount);
  return {
    advance: mix(from.advance, to.advance),
    points: from.points.map((point, i) => ({
      ...point,
      x: mix(point.x, to.points[i].x),
      y: mix(point.y, to.points[i].y),
    })),
  };
};
const asWideAsZero = (name, id) => {
  const { advance } = draw(name, idOf.get("0"));
  const glyph = draw(name, id);
  const shift = Math.round((advance - glyph.advance) / 2);
  return {
    ...glyph,
    advance,
    points: glyph.points.map((point) => ({ ...point, x: point.x + shift })),
  };
};
const glyphs = encoded.map(([character, id]) => {
  const regular = draw("regular", id);
  const semibold = draw("semibold", id);
  if (!digits.includes(character))
    return { ...regular, masters: [blend(regular, semibold, 2)] };
  const clock = asWideAsZero("clock", id);
  const halfway = blend(regular, clock, 0.5);
  return {
    ...regular,
    masters: [
      clock,
      {
        advance: regular.advance + semibold.advance - halfway.advance,
        points: regular.points.map((point, i) => ({
          ...point,
          x: point.x + semibold.points[i].x - halfway.points[i].x,
          y: point.y + semibold.points[i].y - halfway.points[i].y,
        })),
      },
    ],
  };
});
const tabular = digits.map((digit) => ({
  ...asWideAsZero("regular", idOf.get(digit)),
  masters: [],
}));
const notdef = { advance: 300, ends: [], points: [], masters: [] };

const woff2 = encodeFont({
  tables: fonts.semibold.tables,
  shrunkBy: SHRUNK_BY,
  unitsPerEm: SILKA_SIZED_EM,
  ids: [0, ...idOf.values(), ...digits],
  glyphs: [notdef, ...glyphs, ...tabular],
  encoded,
  kerning,
  swaps: { tnum: digits.map((digit) => [idOf.get(digit), digit]) },
  heaviest: 800,
  peaks: [1, 0.5],
  middle: 0.5,
  copyright:
    "Copyright 2015 The Google Sans Flex Authors (https://github.com/googlefonts/googlesans-flex)",
});
writeFileSync(new URL("gem/google-sans-flex.woff2", screens), woff2);
console.log(`${woff2.length} bytes, ${encoded.length} characters`);
