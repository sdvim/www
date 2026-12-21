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
    panels: [...document.querySelectorAll(".o > [id]")].map((p) => p.id + ":" + p.hidden),
    controls: [...document.querySelectorAll("a[aria-controls]")].map((a) => a.getAttribute("href") + ":" + a.ariaExpanded),
    overview: getComputedStyle(document.querySelector("dl")).opacity,
    cloud: getComputedStyle(document.querySelector(".c")).getPropertyValue("--frame"),
    current: document.querySelector("[aria-current]").getAttribute("href"),
  })`;
  const sampler = `window.copies = []; window.sample = (page) => {
    const seen = (e) => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity < 0.02) return false; } return true; };
    const t0 = performance.now();
    const frame = () => {
      const cells = [...document.querySelectorAll('.g a[href="' + page + '"] svg')].filter(seen).length;
      const layers = [...document.querySelectorAll(".h")].flatMap((h) => [...h.querySelectorAll(":scope > svg, :scope > img, .u")]).filter(seen).map((e) => e.localName);
      if (cells + layers.length > 2 || (cells && layers.length) || (layers.includes("svg") && layers.includes("b"))) window.copies.push(Math.round(performance.now() - t0) + "ms " + cells + " cell + " + layers);
      if (performance.now() - t0 < 1300) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }`;

  await view(1470, 800);
  await load("/");
  await run(`window.marker = 1; ${sampler}`);
  const steps = [
    ["home -> gem", () => click(`.g a[href="${gem}"]`), gem],
    [
      "gem -> light stage",
      () => click(`nav a[href="/at/google/light-stage"]`),
      "/at/google/light-stage",
    ],
    ["light stage -> gem", () => click(`nav a[href="${gem}"]`), gem],
    ["gem -> home", () => click(".H"), "/"],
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

  for (const width of [1470, 392]) {
    await view(width, 844);
    await load(gem);
    const tops = `JSON.stringify([...document.querySelectorAll("dl > div")].map((d) => Math.round(d.getBoundingClientRect().top - document.querySelector("dl").getBoundingClientRect().top)))`;
    const before = await run(tops);
    await click('[aria-controls="team"]');
    await sleep(80);
    const during = await run(tops);
    await sleep(500);
    const open = await run(tops);
    await click('[aria-controls="team"]');
    await sleep(500);
    expect(
      `overview rows unmoved by Team at ${width}px`,
      [during, open, await run(tops)],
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
  expect("cloud at the X", thoughts.cloud, "8");
  await click('nav [aria-controls="thoughts"]');
  expect(
    "thoughts closed, cloud back",
    (await record("active control closes", gem)).cloud,
    "4",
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
