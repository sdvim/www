import { brotliCompressSync, constants } from "node:zlib";

export const upTo = (last) => Array.from({ length: last + 1 }, (_, i) => i);

const u16 = (...values) => {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, i) => bytes.writeUInt16BE(value & 0xffff, i * 2));
  return bytes;
};
const u32 = (...values) =>
  u16(...values.flatMap((value) => [value >>> 16, value]));
const base128 = (value) =>
  Buffer.from(
    value < 128
      ? [value]
      : value < 16384
        ? [(value >> 7) | 128, value & 127]
        : [(value >> 14) | 128, ((value >> 7) & 127) | 128, value & 127],
  );
const withOffsets = (start, parts) => {
  let end = start + parts.length * 2;
  return Buffer.concat([
    u16(...parts.map((part) => (end += part.length) - part.length)),
    ...parts,
  ]);
};

export class Source {
  constructor(bytes) {
    this.tables = {};
    for (let at = 12; at < 12 + bytes.readUInt16BE(4) * 16; at += 16) {
      const start = bytes.readUInt32BE(at + 8);
      this.tables[bytes.toString("latin1", at, at + 4)] = bytes.subarray(
        start,
        start + bytes.readUInt32BE(at + 12),
      );
    }
  }

  glyph(id) {
    const { head, loca, glyf, hmtx } = this.tables;
    const offset = (index) =>
      head.readUInt16BE(50)
        ? loca.readUInt32BE(index * 4)
        : loca.readUInt16BE(index * 2) * 2;
    const advance = hmtx.readUInt16BE(id * 4);
    const data = glyf.subarray(offset(id), offset(id + 1));
    if (!data.length) return { advance, ends: [], points: [] };
    const contours = data.readInt16BE(0);
    if (contours < 0) return { advance, ...this.#flatten(data.subarray(10)) };
    const ends = upTo(contours - 1).map((i) => data.readUInt16BE(10 + i * 2));
    let at = 10 + contours * 2;
    at += 2 + data.readUInt16BE(at);
    const flags = [];
    while (flags.length <= ends.at(-1)) {
      const flag = data[at++];
      const repeats = flag & 8 ? data[at++] : 0;
      flags.push(...Array(repeats + 1).fill(flag));
    }
    const readAxis = (short, sameOrPositive) => {
      let value = 0;
      return flags.map((flag) => {
        if (flag & short)
          value += flag & sameOrPositive ? data[at++] : -data[at++];
        else if (!(flag & sameOrPositive)) {
          value += data.readInt16BE(at);
          at += 2;
        }
        return value;
      });
    };
    const xs = readAxis(2, 16);
    const ys = readAxis(4, 32);
    const points = flags.map((flag, i) => ({
      x: xs[i],
      y: ys[i],
      onCurve: flag & 1,
    }));
    return { advance, ends, points };
  }

  #flatten(components) {
    const ends = [];
    const points = [];
    for (let at = 0, flags = 32; flags & 32;) {
      flags = components.readUInt16BE(at);
      if (flags & 0b11001000) throw new Error("Scaled component");
      const part = this.glyph(components.readUInt16BE(at + 2));
      const [x, y] =
        flags & 1
          ? [components.readInt16BE(at + 4), components.readInt16BE(at + 6)]
          : [components.readInt8(at + 4), components.readInt8(at + 5)];
      at += flags & 1 ? 8 : 6;
      ends.push(...part.ends.map((end) => end + points.length));
      points.push(
        ...part.points.map((p) => ({ ...p, x: p.x + x, y: p.y + y })),
      );
    }
    return { ends, points };
  }
}

export const shrink = ({ advance, ends, points }, by) => ({
  advance: Math.round(advance / by),
  ends,
  points: points.map((p) => ({
    ...p,
    x: Math.round(p.x / by),
    y: Math.round(p.y / by),
  })),
});
const withoutImpliedPoints = (glyph) => {
  const outlines = [glyph, ...glyph.masters];
  const isImplied = (_, i) => {
    const contour = glyph.ends.findIndex((end) => i <= end);
    const [start, end] = [
      (glyph.ends[contour - 1] ?? -1) + 1,
      glyph.ends[contour],
    ];
    return outlines.every(({ points }) => {
      const before = points[i === start ? end : i - 1];
      const after = points[i === end ? start : i + 1];
      const isMidway = (axis) =>
        Math.abs((before[axis] + after[axis]) / 2 - points[i][axis]) <= 0.5;
      return (
        points[i].onCurve &&
        !before.onCurve &&
        !after.onCurve &&
        isMidway("x") &&
        isMidway("y")
      );
    });
  };
  const implied = glyph.points.map(isImplied);
  const prune = (points) => points.filter((_, i) => !implied[i]);
  return {
    ...glyph,
    ends: glyph.ends.map(
      (end) => end - implied.slice(0, end + 1).filter(Boolean).length,
    ),
    points: prune(glyph.points),
    masters: glyph.masters.map((master) => ({
      ...master,
      points: prune(master.points),
    })),
  };
};
const sizeOf = (delta) =>
  delta === 0 ? 0 : delta === (delta << 24) >> 24 ? 1 : 2;
const encodeDeltas = (deltas) => {
  const parts = [];
  for (let at = 0; at < deltas.length;) {
    const size = sizeOf(deltas[at]);
    let end = at;
    while (end < deltas.length && end - at < 64 && sizeOf(deltas[end]) === size)
      end++;
    const run = deltas.slice(at, end);
    parts.push(Buffer.from([[128, 0, 64][size] + run.length - 1]));
    if (size === 1) parts.push(Buffer.from(run.map((delta) => delta & 255)));
    if (size === 2) parts.push(u16(...run));
    at = end;
  }
  return Buffer.concat(parts);
};

export const encodeFont = ({
  tables,
  shrunkBy,
  unitsPerEm,
  ids,
  glyphs: drawn,
  encoded,
  kerning,
  swaps,
  heaviest,
  peaks,
  middle,
  copyright,
}) => {
  const glyphs = drawn.map(withoutImpliedPoints);
  const indexOf = (id) => ids.indexOf(id);
  const encodeGlyf = () => {
    const [contours, counts, flags, coordinates] = [[], [], [], []];
    for (const { ends, points } of glyphs) {
      contours.push(u16(ends.length));
      if (!ends.length) continue;
      counts.push(...ends.map((end, i) => end - (ends[i - 1] ?? -1)));
      points.forEach(({ x, y, onCurve }, i) => {
        const dx = x - (points[i - 1]?.x ?? 0);
        const dy = y - (points[i - 1]?.y ?? 0);
        const [width, height] = [Math.abs(dx), Math.abs(dy)];
        const signs = (dx < 0 ? 0 : 1) + (dy < 0 ? 0 : 2);
        const offCurve = onCurve ? 0 : 128;
        if (!dx) {
          flags.push(offCurve + ((height >> 8) << 1) + (signs >> 1));
          coordinates.push(height & 255);
        } else if (!dy) {
          flags.push(offCurve + 10 + ((width >> 8) << 1) + (signs & 1));
          coordinates.push(width & 255);
        } else if (width <= 64 && height <= 64) {
          const [w, h] = [width - 1, height - 1];
          flags.push(offCurve + 20 + (w & 48) + ((h & 48) >> 2) + signs);
          coordinates.push(((w & 15) << 4) | (h & 15));
        } else {
          const [w, h] = [width - 1, height - 1];
          flags.push(offCurve + 84 + 12 * (w >> 8) + ((h >> 8) << 2) + signs);
          coordinates.push(w & 255, h & 255);
        }
      });
      coordinates.push(0);
    }
    const streams = [
      Buffer.concat(contours),
      Buffer.from(counts),
      Buffer.from(flags),
      Buffer.from(coordinates),
      Buffer.alloc(0),
      Buffer.alloc(4 * Math.ceil(glyphs.length / 32)),
      Buffer.alloc(0),
    ];
    return Buffer.concat([
      u16(0, 0, glyphs.length, 0),
      u32(...streams.map(({ length }) => length)),
      ...streams,
    ]);
  };

  const encodeGvar = () => {
    const variations = glyphs.map(({ advance, points, masters }) => {
      if (!masters.length) return Buffer.alloc(0);
      const tuples = masters.map((master) => {
        const deltas = (axis) =>
          points.map((p, i) => master.points[i][axis] - p[axis]);
        return Buffer.concat([
          Buffer.from([0]),
          encodeDeltas([...deltas("x"), 0, master.advance - advance, 0, 0]),
          encodeDeltas([...deltas("y"), 0, 0, 0, 0]),
        ]);
      });
      const data = Buffer.concat([
        u16(tuples.length, 4 + tuples.length * 4),
        ...tuples.map(({ length }, i) => u16(length, 0x2000 + i)),
        ...tuples,
      ]);
      return Buffer.concat([data, Buffer.alloc(data.length % 2)]);
    });
    let end = 0;
    const offsets = u16(
      0,
      ...variations.map(({ length }) => (end += length) / 2),
    );
    const tuples = 20 + offsets.length;
    return Buffer.concat([
      u16(1, 0, 1, peaks.length),
      u32(tuples),
      u16(glyphs.length, 0),
      u32(tuples + peaks.length * 2),
      offsets,
      u16(...peaks.map((peak) => peak * 0x4000)),
      ...variations,
    ]);
  };

  const encodeCmap = () => {
    const segments = [];
    encoded.forEach(([character], i) => {
      const code = character.codePointAt(0);
      const last = segments.at(-1);
      if (last?.end === code - 1) last.end = code;
      else segments.push({ start: code, end: code, delta: i + 1 - code });
    });
    segments.push({ start: 0xffff, end: 0xffff, delta: 1 });
    const power = Math.floor(Math.log2(segments.length));
    const range = 2 ** (power + 1);
    return Buffer.concat([
      u16(0, 1, 3, 1, 0, 12),
      u16(4, 16 + segments.length * 8, 0, segments.length * 2),
      u16(range, power, segments.length * 2 - range),
      u16(...segments.map(({ end }) => end), 0),
      u16(...segments.map(({ start }) => start)),
      u16(...segments.map(({ delta }) => delta)),
      u16(...segments.map(() => 0)),
    ]);
  };

  const encodeLayout = (type, features) => {
    const tags = Object.keys(features);
    const lookups = Object.values(features).map((subtable) =>
      Buffer.concat([u16(type, 0, 1, 8), subtable]),
    );
    const featuresAt = 28 + tags.length * 2;
    return Buffer.concat([
      u16(1, 0, 10, featuresAt, featuresAt + 2 + tags.length * 12),
      u16(1),
      Buffer.from("DFLT"),
      u16(8, 4, 0, 0, 0xffff, tags.length, ...tags.keys()),
      u16(tags.length),
      ...tags.flatMap((tag, i) => [
        Buffer.from(tag),
        u16(2 + tags.length * 6 + i * 6),
      ]),
      ...tags.map((_, i) => u16(0, 1, i)),
      u16(tags.length),
      withOffsets(2, lookups),
    ]);
  };

  const encodeKerning = () => {
    const firsts = [...kerning].sort(([a], [b]) => indexOf(a) - indexOf(b));
    const coverage = u16(
      1,
      firsts.length,
      ...firsts.map(([id]) => indexOf(id)),
    );
    const pairs = firsts.map(([, seconds]) => {
      const sorted = [...seconds].sort(([a], [b]) => indexOf(a) - indexOf(b));
      return u16(
        sorted.length,
        ...sorted.flatMap(([id, k]) => [indexOf(id), k]),
      );
    });
    const header = 10 + firsts.length * 2;
    const sets = withOffsets(
      header - firsts.length * 2 + coverage.length,
      pairs,
    );
    return Buffer.concat([
      u16(1, header, 4, 0, firsts.length),
      sets.subarray(0, firsts.length * 2),
      coverage,
      sets.subarray(firsts.length * 2),
    ]);
  };

  const encodeSwaps = (pairs) => {
    const sorted = pairs.sort(([a], [b]) => indexOf(a) - indexOf(b));
    const count = sorted.length;
    return Buffer.concat([
      u16(2, 6 + count * 2, count, ...sorted.map(([, to]) => indexOf(to))),
      u16(1, count, ...sorted.map(([from]) => indexOf(from))),
    ]);
  };

  const encodeNames = () => {
    const names = [
      [0, copyright],
      [14, "https://openfontlicense.org"],
    ];
    const texts = names.map(([, text]) =>
      Buffer.from(text, "utf16le").swap16(),
    );
    let end = 0;
    const records = names.map(([id], i) =>
      u16(
        3,
        1,
        0x409,
        id,
        texts[i].length,
        (end += texts[i].length) - texts[i].length,
      ),
    );
    return Buffer.concat([
      u16(0, names.length, 6 + names.length * 12),
      ...records,
      ...texts,
    ]);
  };

  const { head, hhea, maxp, post, "OS/2": os2 } = tables;
  const patch = (table, length, measures, edits) => {
    const copy = Buffer.from(table.subarray(0, length));
    for (const at of measures)
      copy.writeInt16BE(Math.round(copy.readInt16BE(at) / shrunkBy), at);
    for (const [at, value] of edits) copy.writeUInt16BE(value, at);
    return copy;
  };
  const os2Measures = [
    2, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 68, 70, 72, 74, 76, 86, 88,
  ];
  const advances = u16(...glyphs.map(({ advance }) => advance));
  const outlineBytes = glyphs.reduce(
    (sum, { ends, points }) => sum + 16 + ends.length * 2 + points.length * 5,
    0,
  );
  const packed = [
    { tag: 0, data: encodeCmap() },
    {
      tag: 1,
      data: patch(
        head,
        54,
        [36, 38, 40, 42],
        [
          [18, unitsPerEm],
          [50, 0],
        ],
      ),
    },
    {
      tag: 2,
      data: patch(hhea, 36, [4, 6, 8, 10, 12, 14, 16], [[34, glyphs.length]]),
    },
    { tag: 4, data: patch(maxp, 32, [], [[4, glyphs.length]]) },
    { tag: 5, data: encodeNames() },
    { tag: 6, data: patch(os2, os2.length, os2Measures, []) },
    { tag: 7, data: patch(post, 32, [8, 10], [[0, 3]]) },
    { tag: 10, data: encodeGlyf(), decoded: outlineBytes },
    { tag: 11, data: Buffer.alloc(0), decoded: (glyphs.length + 1) * 2 },
    {
      tag: 3 | (1 << 6),
      data: Buffer.concat([Buffer.from([1]), advances]),
      decoded: glyphs.length * 4,
    },
    { tag: 27, data: encodeLayout(2, { kern: encodeKerning() }) },
    {
      tag: 28,
      data: encodeLayout(
        1,
        Object.fromEntries(
          Object.entries(swaps).map(([tag, pairs]) => [
            tag,
            encodeSwaps(pairs),
          ]),
        ),
      ),
    },
    {
      tag: 39,
      data: Buffer.concat([
        u16(1, 0, 0, 1, 4),
        ...[-1, 0, 0.5, 1].map((at) =>
          u16(at * 0x4000, (at === 0.5 ? middle : at) * 0x4000),
        ),
      ]),
    },
    {
      tag: 47,
      data: Buffer.concat([
        u16(1, 0, 16, 2, 1, 20, 0, 8),
        Buffer.from("wght"),
        u16(400, 0, 400, 0, heaviest, 0, 0, 2),
      ]),
    },
    { tag: 48, data: encodeGvar() },
    {
      tag: 63,
      name: "STAT",
      data: Buffer.concat([
        u16(1, 1, 8, 1, 0, 20, 0, 0, 0, 2),
        Buffer.from("wght"),
        u16(2, 0),
      ]),
    },
  ];

  const directory = Buffer.concat(
    packed.flatMap(({ tag, name = "", data, decoded }) => [
      Buffer.from([tag]),
      Buffer.from(name),
      base128(decoded ?? data.length),
      ...(decoded === undefined ? [] : [base128(data.length)]),
    ]),
  );
  const compressed = brotliCompressSync(
    Buffer.concat(packed.map(({ data }) => data)),
    {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
        [constants.BROTLI_PARAM_QUALITY]: 11,
      },
    },
  );
  const padding = Buffer.alloc(-(directory.length + compressed.length) & 3);
  const length = 48 + directory.length + compressed.length + padding.length;
  const sfntSize = packed.reduce(
    (sum, { data, decoded }) =>
      sum + 16 + (((decoded ?? data.length) + 3) & ~3),
    12,
  );
  return Buffer.concat([
    Buffer.from("wOF2"),
    u32(0x10000, length),
    u16(packed.length, 0),
    u32(sfntSize, compressed.length),
    Buffer.alloc(24),
    directory,
    compressed,
    padding,
  ]);
};
