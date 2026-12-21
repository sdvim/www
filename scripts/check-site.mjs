import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "astro";

const port = 4391;
const debugPort = 9333;
const base = `http://localhost:${port}`;
const chromePath =
  process.env.CHROME ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const gem = "/at/essential/gem";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const failures = [];
const expect = (label, actual, wanted) => {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  if (!ok) failures.push(label);
  console.log(
    ok ? "ok  " : "FAIL",
    label,
    ok ? "" : `got ${JSON.stringify(actual)} want ${JSON.stringify(wanted)}`,
  );
};

const server = await preview({ server: { port }, logLevel: "error" });
const profile = mkdtempSync(join(tmpdir(), "check-site-"));
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--hide-scrollbars",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const until = async (probe) => {
  for (let i = 0; i < 100; i++) {
    const value = await probe().catch(() => undefined);
    if (value) return value;
    await sleep(100);
  }
  throw new Error("timed out");
};

let socket;
try {
  await until(() => fetch(base).then((r) => r.ok));
  const targets = await until(() =>
    fetch(`http://127.0.0.1:${debugPort}/json`).then((r) => r.json()),
  );
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((open) =>
    socket.addEventListener("open", open, { once: true }),
  );
  let id = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)(message);
    if (message.method === "Runtime.exceptionThrown")
      errors.push(message.params.exceptionDetails.text);
  });
  const send = (method, params = {}) =>
    new Promise((done) => {
      pending.set(++id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expression) => {
    const { result } = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.text + " " + expression);
    return result.result.value;
  };
  const view = (width, height) =>
    send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: width < 600,
    });
  const load = async (path) => {
    await send("Page.navigate", { url: base + path });
    await until(() => run(`document.readyState === "complete"`));
    await sleep(900);
  };
  const click = async (selector) => {
    const [x, y] = await run(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
  };
  const press = async (key, code, keyCode) => {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        ...(key === "Enter" ? { text: "\r" } : {}),
      });
  };
  await send("Page.enable");
  await send("Runtime.enable");

  const state = `JSON.stringify({ marker: window.marker ?? null, path: location.pathname, title: document.title, focus: document.activeElement.tagName })`;
  const fingerprint = `JSON.stringify({
    path: location.pathname,
    title: document.title,
    panels: [...document.querySelectorAll(".panels > [id]")].map((p) => p.id + ":" + p.hidden),
    controls: [...document.querySelectorAll("a[aria-controls]")].map((a) => a.getAttribute("href") + ":" + a.ariaExpanded),
    overview: getComputedStyle(document.querySelector("dl")).opacity,
    cloud: getComputedStyle(document.querySelector(".cloud")).backgroundPositionX,
    current: document.querySelector("[aria-current]").getAttribute("href"),
  })`;
  const sampler = `window.copies = []; window.videoFrames = []; window.sample = (page) => {
    window.videoFrames.push(0);
    const seen = (e) => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity < 0.02) return false; } return true; };
    const t0 = performance.now();
    const frame = () => {
      const cells = [...document.querySelectorAll('.grid a[href="' + page + '"] .diagram')].filter(seen).length;
      const layers = [...document.querySelectorAll(".hero")].flatMap((h) => [...h.querySelectorAll(":scope > .diagram, :scope > img, video")]).filter((e) => seen(e) && (e.localName !== "video" || e.readyState >= 2)).map((e) => e.localName);
      if (layers.includes("video")) window.videoFrames[window.videoFrames.length - 1]++;
      const handoff = !!document.querySelector(".hero.landed");
      if (!handoff && (cells + layers.length > 2 || (cells && layers.length) || (layers.includes("video") && layers.length > 1))) window.copies.push(Math.round(performance.now() - t0) + "ms " + cells + " cell + " + layers);
      if (performance.now() - t0 < 1300) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }`;

  const navState = `JSON.stringify({
    opacity: getComputedStyle(document.querySelector("nav")).opacity,
    visibility: getComputedStyle(document.querySelector("nav")).visibility,
    links: [...document.querySelectorAll("nav a")].map((a) => (a.getAttribute("href") ?? "none") + (a.ariaCurrent ? ":current" : "")),
    running: document.querySelector("nav").getAnimations({ subtree: true }).length,
  })`;
  const tops = `JSON.stringify(["h1", ".intro", "main > .list", ".grid", "nav"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)))`;
  const homeNav = {
    opacity: "1",
    visibility: "visible",
    links: ["/:current", "none"],
    running: 0,
  };

  await view(1470, 800);
  await load("/");
  const freshTops = await run(tops);
  expect("fresh home hides the nav", JSON.parse(await run(navState)), {
    ...homeNav,
    opacity: "0",
    visibility: "hidden",
  });
  await run(`window.marker = 1; ${sampler}`);
  const steps = [
    ["home -> gem", () => click(`.grid a[href="${gem}"]`), gem],
    [
      "gem -> light stage",
      () => click(`nav a[href="/at/google/light-stage"]`),
      "/at/google/light-stage",
    ],
    ["light stage -> gem", () => click(`nav a[href="${gem}"]`), gem],
    ["gem -> home", () => click(".home-link"), "/"],
    ["back", () => run("history.back()"), gem],
    ["back", () => run("history.back()"), "/at/google/light-stage"],
    ["forward", () => run("history.forward()"), gem],
    ["forward", () => run("history.forward()"), "/"],
  ];
  const titles = {
    "/": "Steve Della Valentina",
    [gem]: "Steve at Essential: GEM Prototype",
    "/at/google/light-stage": "Steve at Google: Light Stage",
  };
  for (const [label, act, path] of steps) {
    if (label === "home -> gem" || label === "gem -> home")
      await run(`sample(${JSON.stringify(gem)})`);
    await act();
    await sleep(1500);
    if (label === "gem -> home")
      expect(
        "home keeps the nav after a project",
        JSON.parse(await run(navState)),
        homeNav,
      );
    expect(`router ${label}`, JSON.parse(await run(state)), {
      marker: 1,
      path,
      title: titles[path],
      focus: "H1",
    });
  }
  expect(
    "one artwork per frame during both GEM flights",
    await run("window.copies"),
    [],
  );
  expect(
    "both GEM turns play the preloaded clip",
    (await run("window.videoFrames")).map((frames) => frames > 40),
    [true, true],
  );
  const { identifier } = (
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `new MutationObserver((records, observer) => { const nav = document.querySelector("nav"); if (nav) { window.parsedNav = getComputedStyle(nav).opacity; observer.disconnect(); } }).observe(document, { childList: true, subtree: true })`,
    })
  ).result;
  await load("/");
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  expect(
    "reloaded home shows the nav from first paint",
    [await run("window.parsedNav"), JSON.parse(await run(navState))],
    ["1", homeNav],
  );
  expect("nav reserves its space on home", await run(tops), freshTops);

  await view(392, 844);
  await load("/");
  await run(sampler);
  const hits = `JSON.stringify([...document.querySelectorAll("a[href]")].filter((a) => a.getBoundingClientRect().width).flatMap((a) => { const r = a.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return hit && a.contains(hit) ? [] : [a.getAttribute("href") + " under " + hit?.localName]; }))`;
  expect(
    "every home link takes its tap at 392px",
    JSON.parse(await run(hits)),
    [],
  );
  await run(`sample(${JSON.stringify(gem)})`);
  await click(`.grid a[href="${gem}"]`);
  await sleep(1500);
  expect(
    "every GEM link takes its tap at 392px",
    JSON.parse(await run(hits)),
    [],
  );
  await run(`sample(${JSON.stringify(gem)})`);
  await click(".home-link");
  await sleep(1500);
  expect(
    "one artwork per frame during both GEM flights at 392px",
    [await run("location.pathname"), await run("window.copies")],
    ["/", []],
  );

  // Verify consistent text styles between Home and Project details on mobile & desktop, plus tap-highlight
  const textStyles = `JSON.stringify(["h1", "p"].map((sel) => { const s = getComputedStyle(document.querySelector(sel)); return [s.fontSize, s.lineHeight, s.fontWeight, s.color]; }))`;
  for (const width of [392, 1470]) {
    await view(width, 844);
    await load("/");
    const homeText = await run(textStyles);
    const tapHL = await run(
      `getComputedStyle(document.querySelector(".grid a")).webkitTapHighlightColor`,
    );
    await load(gem);
    const gemText = await run(textStyles);
    expect(
      `text styles match home vs project at ${width}px`,
      gemText,
      homeText,
    );
    expect(`tap highlight removed at ${width}px`, tapHL, "rgba(0, 0, 0, 0)");
  }
  await load("/at/google/light-stage");
  for (const [w, h] of [
    [1470, 800],
    [392, 844],
  ]) {
    await view(w, h);
    await load("/at/google/light-stage");
    expect(
      `light-stage hero fits stage at ${w}x${h}`,
      await run(
        `(() => { const s = document.querySelector(".stage").getBoundingClientRect(); const r = document.querySelector(".hero").getBoundingClientRect(); return r.height <= s.height + 1 && r.width <= s.width + 1 && r.bottom <= innerHeight; })()`,
      ),
      true,
    );
  }
  await view(1470, 800);
  await load("/at/google/nest-hub-aqi");
  expect(
    "expanded user count on Nest Hub AQI",
    await run(
      `[...document.querySelectorAll("dd")].map((d) => d.textContent).includes("10,000,000+")`,
    ),
    true,
  );
  expect(
    "Focus and Platform hidden in overview",
    await run(`[...document.querySelectorAll("dt")].map((d) => d.textContent)`),
    ["Timeline", "Status", "Output", "Users", "Title", "Role"],
  );
  await load(gem);
  const labelStyle = (sel) =>
    `(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return [s.fontSize, s.lineHeight, s.fontWeight, s.color]; })()`;
  expect(
    "overview dt matches team/timeline label style",
    await run(labelStyle("dt")),
    await run(labelStyle("#team span")),
  );
  for (const [w, h, p] of [
    [392, 844, "/"],
    [392, 844, gem],
    [392, 844, `${gem}/team`],
    [1280, 620, `${gem}/team`],
    [1470, 800, `${gem}/team`],
  ]) {
    await view(w, h);
    await load(p);
    expect(
      `vertical scroll disabled on ${p} at ${w}x${h}`,
      await run(
        `[getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.body).overflowY, document.documentElement.scrollHeight <= innerHeight]`,
      ),
      ["hidden", "hidden", true],
    );
  }

  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await load("/");
  await click(`.grid a[href="${gem}"]`);
  await sleep(1500);
  expect(
    "reduced motion fetches no clips",
    [
      await run("location.pathname"),
      await run(
        `performance.getEntriesByType("resource").filter((e) => e.name.includes("transition")).length`,
      ),
    ],
    [gem, 0],
  );
  await send("Emulation.setEmulatedMedia", { features: [] });

  for (const width of [1470, 392]) {
    await view(width, 844);
    await load(gem);
    const rows = `JSON.stringify([...document.querySelectorAll("dl > div")].map((d) => Math.round(d.getBoundingClientRect().top - document.querySelector("dl").getBoundingClientRect().top)))`;
    const before = await run(rows);
    await click('[aria-controls="team"]');
    await sleep(80);
    const during = await run(rows);
    await sleep(500);
    const open = await run(rows);
    await click('[aria-controls="team"]');
    await sleep(500);
    expect(
      `overview rows unmoved by Team at ${width}px`,
      [during, open, await run(rows)],
      [before, before, before],
    );
  }

  await view(1470, 800);
  await load(gem);
  await run("window.marker = 1; scrollTo(0, 0)");
  const visited = [];
  const record = async (label, path) => {
    await sleep(900);
    const print = JSON.parse(await run(fingerprint));
    visited.push(print);
    expect(
      `section ${label}`,
      [
        print.path,
        await run("window.marker"),
        await run("document.querySelectorAll('main').length"),
        await run("scrollY"),
      ],
      [path, 1, 1, 0],
    );
    return print;
  };
  await record("start", gem);
  await click('[aria-controls="team"]');
  const team = await record("team", `${gem}/team`);
  expect(
    "team open, overview hidden, focus on control",
    [
      team.panels,
      team.overview,
      await run("document.activeElement.getAttribute('aria-controls')"),
    ],
    [["thoughts:true", "team:false", "timeline:true"], "0", "team"],
  );
  await click('[aria-controls="timeline"]');
  await record("timeline", `${gem}/timeline`);
  await click('nav [aria-controls="thoughts"]');
  const thoughts = await record("thoughts", `${gem}/thoughts`);
  expect("cloud at the X", thoughts.cloud, "100%");
  await click('nav [aria-controls="thoughts"]');
  expect(
    "thoughts closed, cloud back",
    (await record("active control closes", gem)).cloud,
    "50%",
  );
  await click('[aria-controls="team"]');
  await record("team again", `${gem}/team`);
  await press("Escape", "Escape", 27);
  await record("escape", gem);
  const forwardTrail = visited.slice();
  for (let i = forwardTrail.length - 2; i >= 0; i--) {
    await run("history.back()");
    await sleep(900);
    expect(
      `back restores ${forwardTrail[i].path}`,
      JSON.parse(await run(fingerprint)),
      forwardTrail[i],
    );
  }
  for (let i = 1; i < forwardTrail.length; i++) {
    await run("history.forward()");
    await sleep(900);
    expect(
      `forward restores ${forwardTrail[i].path}`,
      JSON.parse(await run(fingerprint)),
      forwardTrail[i],
    );
  }
  for (const print of forwardTrail.slice(1, 4)) {
    await load(print.path);
    expect(
      `direct load equals in-app ${print.path}`,
      JSON.parse(await run(fingerprint)),
      print,
    );
  }

  await load(gem);
  await run(`document.querySelector('[aria-controls="team"]').focus()`);
  await press("Enter", "Enter", 13);
  await sleep(600);
  const keyed = [await run("location.pathname")];
  await press("Tab", "Tab", 9);
  await press("Enter", "Enter", 13);
  await sleep(600);
  keyed.push(await run("location.pathname"));
  await run(`document.querySelector('nav [aria-controls="thoughts"]').focus()`);
  await press("Enter", "Enter", 13);
  await sleep(600);
  keyed.push(await run("location.pathname"));
  await press("Enter", "Enter", 13);
  await sleep(600);
  keyed.push(await run("location.pathname"));
  expect("keyboard Enter and Tab drive sections", keyed, [
    `${gem}/team`,
    `${gem}/timeline`,
    `${gem}/thoughts`,
    gem,
  ]);
  expect("no script errors", errors, []);
} catch (error) {
  failures.push(String(error));
  console.error(error);
} finally {
  socket?.close();
  const exited = once(chrome, "exit");
  chrome.kill("SIGKILL");
  await exited;
  await server.stop();
  rmSync(profile, { recursive: true, force: true });
}

console.log(
  failures.length
    ? `${failures.length} check(s) failed`
    : "All site checks passed",
);
process.exit(failures.length ? 1 : 0);
