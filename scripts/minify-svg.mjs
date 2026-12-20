import { readFileSync, writeFileSync } from "node:fs";

const [src, dest] = process.argv.slice(2);
const tolerance = 0.1;

const tenths = (n) => Math.round(n * 10);
const num = (t) => {
  const s = String(t / 10);
  return s.replace(/^(-?)0\./, "$1.");
};

const join = (nums) =>
  nums.reduce((out, s) => {
    if (!out) return s;
    const glue =
      s[0] === "-" || (s[0] === "." && /\.\d*$/.test(out.split(/[ -]/).pop()))
        ? ""
        : " ";
    return out + glue + s;
  }, "");

function parse(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const subpaths = [];
  let i = 0,
    cmd,
    x = 0,
    y = 0,
    sub;
  const take = () => Number(tokens[i++]);
  const flag = () => {
    const t = tokens[i];
    if (t.length > 1 && /^[01]/.test(t)) {
      tokens[i] = t.slice(1);
      return Number(t[0]);
    }
    return take();
  };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0,
      oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case "M":
        x = ox + take();
        y = oy + take();
        sub = { start: [x, y], segs: [], closed: false };
        subpaths.push(sub);
        cmd = rel ? "l" : "L";
        break;
      case "L":
        x = ox + take();
        y = oy + take();
        sub.segs.push({ t: "L", p: [x, y] });
        break;
      case "H":
        x = (rel ? x : 0) + take();
        sub.segs.push({ t: "L", p: [x, y] });
        break;
      case "V":
        y = (rel ? y : 0) + take();
        sub.segs.push({ t: "L", p: [x, y] });
        break;
      case "C": {
        const c = [ox + take(), oy + take(), ox + take(), oy + take()];
        x = ox + take();
        y = oy + take();
        sub.segs.push({ t: "C", c, p: [x, y] });
        break;
      }
      case "S": {
        const c = [ox + take(), oy + take()];
        x = ox + take();
        y = oy + take();
        sub.segs.push({ t: "S", c, p: [x, y] });
        break;
      }
      case "A": {
        const a = [take(), take(), take(), flag(), flag()];
        x = ox + take();
        y = oy + take();
        sub.segs.push({ t: "A", a, p: [x, y] });
        break;
      }
      case "Z":
        sub.closed = true;
        [x, y] = sub.start;
        break;
    }
  }
  return subpaths;
}

function rdp(points) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0],
    [bx, by] = points.at(-1);
  const len = Math.hypot(bx - ax, by - ay);
  let worst = 0,
    at = 0;
  for (let k = 1; k < points.length - 1; k++) {
    const [px, py] = points[k];
    const dist = len
      ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len
      : Math.hypot(px - ax, py - ay);
    if (dist > worst) [worst, at] = [dist, k];
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [
    ...rdp(points.slice(0, at + 1)).slice(0, -1),
    ...rdp(points.slice(at)),
  ];
}

function simplify(sub) {
  const out = [];
  let run = [sub.start];
  const flush = () => {
    for (const p of rdp(run).slice(1)) out.push({ t: "L", p });
  };
  for (const seg of sub.segs) {
    if (seg.t === "L") run.push(seg.p);
    else {
      flush();
      out.push(seg);
      run = [seg.p];
    }
  }
  flush();
  return { ...sub, segs: out };
}

function quantise(sub) {
  const q = (p) => p.map(tenths);
  const segs = [];
  let prev = q(sub.start);
  for (const seg of sub.segs) {
    const p = q(seg.p);
    if (seg.t === "L" && p[0] === prev[0] && p[1] === prev[1]) continue;
    segs.push({
      ...seg,
      p,
      c: seg.c && q(seg.c),
      a: seg.a && [
        tenths(seg.a[0]),
        tenths(seg.a[1]),
        seg.a[2],
        seg.a[3],
        seg.a[4],
      ],
    });
    prev = p;
  }
  const start = q(sub.start);
  const last = segs.at(-1);
  if (
    sub.closed &&
    last?.t === "L" &&
    last.p[0] === start[0] &&
    last.p[1] === start[1]
  )
    segs.pop();
  return { start, segs, closed: sub.closed };
}

function emit(subpaths) {
  let out = "",
    last = "",
    cur = [0, 0];
  const put = (cmd, nums) => {
    const body = join(nums.map(num));
    const implicit =
      (cmd === last && cmd !== "m") || (cmd === "l" && last === "m");
    const glue = implicit
      ? body[0] === "-" ||
        (body[0] === "." && /\.\d*$/.test(out.split(/[a-zA-Z -]/).pop()))
        ? ""
        : " "
      : cmd;
    out += glue + body;
    last = cmd;
  };
  const seen = new Set();
  for (const sub of subpaths) {
    const key = JSON.stringify(sub);
    if (seen.has(key)) continue;
    seen.add(key);
    const [sx, sy] = sub.start;
    if (out) put("m", [sx - cur[0], sy - cur[1]]);
    else put("M", [sx, sy]);
    cur = sub.start;
    for (const seg of sub.segs) {
      const [dx, dy] = [seg.p[0] - cur[0], seg.p[1] - cur[1]];
      if (seg.t === "L")
        put(
          ...(dy === 0
            ? ["h", [dx]]
            : dx === 0
              ? ["v", [dy]]
              : ["l", [dx, dy]]),
        );
      else if (seg.t === "A")
        put("a", [
          ...seg.a.slice(0, 2),
          ...seg.a.slice(2).map((v) => v * 10),
          dx,
          dy,
        ]);
      else
        put(seg.t.toLowerCase(), [
          ...seg.c.map((v, k) => v - cur[k % 2]),
          dx,
          dy,
        ]);
      cur = seg.p;
    }
    if (sub.closed) {
      out += "z";
      last = "z";
      cur = sub.start;
    }
  }
  return out;
}

const attr = (s) =>
  Object.fromEntries(
    [...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
const value = (v) =>
  /^-?0?\.\d+$|^\d+(\.\d+)?$/.test(v) ? v.replace(/^(-?)0\./, "$1.") : v;
const tag = (name, attrs) =>
  `<${name}${Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${value(v)}"`)
    .join("")}`;

const nodes = [];
for (const m of readFileSync(src, "utf8").matchAll(
  /<(\/?)(\w+)([^>]*?)(\/?)>/g,
)) {
  const [, close, name, rest, self] = m;
  if (close) nodes.push({ close: name });
  else if (name === "path") {
    const { d, ...attrs } = attr(rest);
    nodes.push({ path: parse(d).map(simplify).map(quantise), attrs });
  } else {
    const attrs = attr(rest);
    if (name === "svg") {
      delete attrs.xmlns;
      delete attrs.width;
      delete attrs.height;
    }
    nodes.push({ open: name, attrs, self: Boolean(self) });
  }
}

const merged = [];
for (const n of nodes) {
  const prev = merged.at(-1);
  if (
    n.path &&
    prev?.path &&
    JSON.stringify(prev.attrs) === JSON.stringify(n.attrs)
  )
    prev.path.push(...n.path);
  else merged.push(n.path ? { ...n, path: [...n.path] } : n);
}

const out = merged
  .map((n) => {
    if (n.close) return `</${n.close}>`;
    if (n.path) return `${tag("path", { d: emit(n.path), ...n.attrs })}/>`;
    return `${tag(n.open, n.attrs)}${n.self ? "/" : ""}>`;
  })
  .join("");
writeFileSync(dest, out + "\n");
