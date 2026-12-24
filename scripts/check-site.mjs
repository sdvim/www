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
const gem = "/essential/gem";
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
  let painted = [];
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)(message);
    if (message.method === "Page.screencastFrame") {
      if (message.params.data !== painted.at(-1))
        painted.push(message.params.data);
      send("Page.screencastFrameAck", { sessionId: message.params.sessionId });
    }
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
  const centre = (selector) =>
    run(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
  const hover = async (selector) => {
    const [x, y] = await centre(selector);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  };
  const click = async (selector) => {
    await hover(selector);
    await sleep(250);
    const [x, y] = await centre(selector);
    for (const type of ["mousePressed", "mouseReleased"])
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
  const lastPaintedStep = async (region, act) => {
    await send("Animation.enable");
    await send("Animation.setPlaybackRate", { playbackRate: 0.25 });
    painted = [];
    await send("Page.startScreencast", { format: "png" });
    await act();
    await sleep(6000);
    await send("Page.stopScreencast");
    await send("Animation.setPlaybackRate", { playbackRate: 1 });
    await send("Animation.disable");
    return run(`(async () => {
      const box = document.querySelector(${JSON.stringify(region)}).getBoundingClientRect();
      const read = async (data) => {
        const bitmap = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
        const context = new OffscreenCanvas(innerWidth, innerHeight).getContext("2d");
        context.drawImage(bitmap, 0, 0, innerWidth, innerHeight);
        return context.getImageData(0, 0, innerWidth, innerHeight).data;
      };
      const frames = ${JSON.stringify(painted.slice(-30))};
      let after = await read(frames.pop());
      while (frames.length) {
        const before = await read(frames.pop());
        let visible = false, inside = 0, outside = 0;
        for (let i = 0; i < after.length; i += 4) {
          const change = Math.abs(after[i + 1] - before[i + 1]);
          if (change > 8) visible = true;
          if (change <= 24) continue;
          const x = (i / 4) % innerWidth, y = Math.floor(i / 4 / innerWidth);
          if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) inside++;
          else outside++;
        }
        if (visible) return { inside, outside };
        after = before;
      }
      return { inside: 0, outside: 0 };
    })()`);
  };
  const useDefaultMedia = () =>
    send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "light" }],
    });
  await useDefaultMedia();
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
      const layers = [...document.querySelectorAll(".hero")].flatMap((h) => [...h.querySelectorAll(":scope > .diagram, :scope > .render, .video")]).filter((e) => seen(e) && (e.localName !== "video" || e.readyState >= 2)).map((e) => e.localName);
      if (layers.includes("video")) window.videoFrames[window.videoFrames.length - 1]++;
      const handoff = !!document.querySelector("[data-fly] .video")?.getAnimations().length;
      if (!handoff && (cells + layers.length > 2 || (cells && layers.length) || (layers.includes("video") && layers.length > 1))) window.copies.push(Math.round(performance.now() - t0) + "ms " + cells + " cell + " + layers);
      if (performance.now() - t0 < 2000) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }`;

  const navState = `JSON.stringify({
    opacity: getComputedStyle(document.querySelector("nav")).opacity,
    visibility: getComputedStyle(document.querySelector("nav")).visibility,
    links: [...document.querySelectorAll("nav a")].map((a) => (a.getAttribute("href") ?? "none") + (a.ariaCurrent ? ":current" : "")),
    running: document.querySelector("nav").getAnimations({ subtree: true }).length,
  })`;
  const tops = `JSON.stringify(["h1", "h1 + p", "main > dl", ".grid", "nav"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)))`;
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
      () => click(`nav a[href="/google/light-stage"]`),
      "/google/light-stage",
    ],
    ["light stage -> gem", () => click(`nav a[href="${gem}"]`), gem],
    ["gem -> home", () => click(".home-link"), "/"],
    ["back", () => run("history.back()"), gem],
    ["back", () => run("history.back()"), "/google/light-stage"],
    ["forward", () => run("history.forward()"), gem],
    ["forward", () => run("history.forward()"), "/"],
  ];
  const titles = {
    "/": "Steve Della Valentina",
    [gem]: "Steve at Essential: GEM Prototype",
    "/google/light-stage": "Steve at Google: Light Stage",
  };
  const shared = [];
  for (const [label, act, path] of steps) {
    if (label === "home -> gem" || label === "gem -> home")
      await run(`sample(${JSON.stringify(gem)})`);
    await act();
    await sleep(2200);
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
    shared.push(
      await run(
        `[...document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')].map((tag) => new URL(tag.href ?? tag.content).pathname)`,
      ),
    );
  }
  expect(
    "canonical and preview URLs follow the page",
    shared,
    steps.map(([, , path]) => [path, path]),
  );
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
  await load("/");
  const raced = await run(`(async () => {
    const slab = "/courtyard/slab";
    const { decode } = HTMLImageElement.prototype;
    HTMLImageElement.prototype.decode = async function () {
      await new Promise((done) => setTimeout(done, 300));
      return decode.call(this);
    };
    document.querySelector('.grid a[href="${gem}"]').click();
    await new Promise((done) => setTimeout(done, 100));
    document.querySelector('.grid a[href="' + slab + '"]').click();
    await new Promise((done) => setTimeout(done, 2500));
    return [location.pathname, document.querySelector("h1").textContent, document.querySelectorAll(".flight, .hero").length];
  })()`);
  expect("the last of two quick clicks wins", raced, [
    "/courtyard/slab",
    "Steve at Courtyard: Graded Slab",
    1,
  ]);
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

  const fetched = `[...new Set(performance.getEntriesByType("resource").map((e) => e.name.match(/[\\w-]+-transition|\\/(?:courtyard|essential|google)\\/.*|gem(?:-dark)?-(?:800|1600)/)?.[0]).filter(Boolean))].sort()`;
  await view(1470, 800);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await load("/");
  await sleep(1000);
  await hover(".grid a:nth-child(1)");
  await hover(".grid a:nth-child(2)");
  await hover("h1");
  await sleep(500);
  expect("desktop home preloads nothing unhovered", await run(fetched), []);
  await hover(`.grid a[href="${gem}"]`);
  await sleep(800);
  expect(
    "hovering GEM preloads its page, hero and clip",
    (await run(fetched)).map((name) =>
      name.replace(/(-dark)?-(800|1600)$/, "-hero"),
    ),
    [gem, "gem-hero", "gem-transition"],
  );
  await view(392, 844);
  await send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 5,
  });
  await load("/");
  await sleep(1500);
  expect("phone home preloads all six clips", (await run(fetched)).length, 6);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });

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
  await sleep(2200);
  expect(
    "every GEM link takes its tap at 392px",
    JSON.parse(await run(hits)),
    [],
  );
  await run(`sample(${JSON.stringify(gem)})`);
  await click(".home-link");
  await sleep(2200);
  expect(
    "one artwork per frame during both GEM flights at 392px",
    [await run("location.pathname"), await run("window.copies")],
    ["/", []],
  );

  for (const width of [1470, 392]) {
    await view(width, 844);
    await load("/");
    const turns = await run(
      `[...document.querySelectorAll(".grid a[data-clip]")].map((a) => a.getAttribute("href"))`,
    );
    for (const path of turns) {
      await load("/");
      await sleep(1500);
      await run(sampler);
      for (const selector of [`.grid a[href="${path}"]`, ".home-link"]) {
        await run(`sample(${JSON.stringify(path)})`);
        await click(selector);
        await sleep(2200);
      }
      const tiers = await run(
        `[...new Set(performance.getEntriesByType("resource").filter((e) => e.name.includes("-transition")).map((e) => e.name.includes("-transition-sm")))]`,
      );
      expect(
        `${path} flies both ways with one artwork at ${width}px`,
        [await run("location.pathname"), await run("window.copies"), tiers],
        ["/", [], [width < 900]],
      );
    }
  }

  await view(1470, 800);
  for (const path of [gem, "/courtyard/slab", "/google/light-stage"]) {
    await load("/");
    const cell = `.grid a[href="${path}"]`;
    for (const [label, region, selector] of [
      ["project", ".stage", cell],
      ["home", cell, ".home-link"],
    ]) {
      const step = await lastPaintedStep(region, () => click(selector));
      expect(
        `${path} lands on ${label} without a painted jump`,
        [step.inside <= 1800, step.outside <= 1],
        [true, true],
      );
    }
  }

  await load(gem);
  const pages = await run(
    `[...document.querySelectorAll("nav div a")].map((a) => a.pathname)`,
  );
  for (const scheme of ["light", "dark"]) {
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    for (const path of pages) {
      await load(path);
      const [hasDark, src, width] = await run(
        `(() => { const img = document.querySelector(".render img"); return [img.previousElementSibling !== null, img.currentSrc, img.naturalWidth]; })()`,
      );
      expect(
        `${path} shows its ${scheme} hero`,
        [src.includes("-dark-"), width > 0],
        [scheme === "dark" && hasDark, true],
      );
    }
  }
  await useDefaultMedia();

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
  await load("/google/light-stage");
  for (const [w, h] of [
    [1470, 800],
    [392, 844],
  ]) {
    await view(w, h);
    await load("/google/light-stage");
    expect(
      `light-stage hero fits stage at ${w}x${h}`,
      await run(
        `(() => { const s = document.querySelector(".stage").getBoundingClientRect(); const r = document.querySelector(".hero").getBoundingClientRect(); return r.height <= s.height + 1 && r.width <= s.width + 1 && r.bottom <= innerHeight; })()`,
      ),
      true,
    );
  }
  await view(1470, 800);
  await load("/google/nest-hub-aqi");
  expect(
    "expanded user count on Nest Hub AQI",
    await run(
      `[...document.querySelectorAll("dd")].map((d) => d.textContent).includes("10,000,000+")`,
    ),
    true,
  );
  await load(gem);
  const labelStyle = (sel) =>
    `(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return [s.fontSize, s.lineHeight, s.fontWeight, s.color]; })()`;
  expect(
    "overview dt matches team/timeline label style",
    await run(labelStyle("dt")),
    await run(labelStyle("#timeline span")),
  );
  const valueStyle = await run(labelStyle(".overview dd"));
  expect(
    "team and timeline values match overview values",
    [
      await run(labelStyle("#team dd")),
      await run(labelStyle("#timeline li:nth-child(2) b")),
    ],
    [valueStyle, valueStyle],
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

  const lookAndTalk = "/google/look-and-talk";
  await view(1470, 800);
  await load("/");
  expect(
    "Look and Talk is off home",
    await run(
      `document.querySelectorAll('.grid a').length + ":" + document.querySelectorAll('.grid a[href="${lookAndTalk}"]').length`,
    ),
    "6:0",
  );
  await load(gem);
  expect(
    "dock puts Look and Talk between Nest Hub and GEM",
    await run(
      `[...document.querySelectorAll("nav div a")].slice(-3).map((a) => a.getAttribute("href"))`,
    ),
    ["/google/nest-hub-aqi", lookAndTalk, gem],
  );

  const reader = `(() => {
    const r = document.querySelector(".popup");
    const box = r.getBoundingClientRect();
    const page = document.getElementById(r.querySelector("[aria-selected=true]")?.getAttribute("aria-controls"));
    return { open: r.open && !r.matches(".away"), modal: r.matches(":modal"), article: page?.id.slice(5), top: Math.round(page?.scrollTop), box: [box.left, box.top, innerWidth - box.right, innerHeight - box.bottom].map(Math.round) };
  })()`;
  for (const path of [lookAndTalk, gem]) {
    await view(1470, 800);
    await load(path);
    const slugs = await run(
      `[...document.querySelectorAll(".press a")].map((a) => a.id)`,
    );
    for (const slug of slugs) {
      const link = `#${slug}`;
      await hover(link);
      await sleep(900);
      const opened = await run(reader);
      await run(
        `addEventListener("wheel", (e) => { window.wheeled = e.deltaY; }, { once: true })`,
      );
      const [x, y] = await centre(link);
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: 0,
        deltaY: 300,
      });
      await sleep(200);
      expect(
        `${slug} opens on hover over the media and scrolls from the link`,
        [
          opened.open,
          opened.modal,
          opened.article,
          opened.top,
          opened.box[0] >= 590,
          (await run(`window.wheeled`)) > 0,
          (await run(reader)).top === (await run(`window.wheeled`)),
          await run(`document.activeElement.closest(".popup") === null`),
        ],
        [true, false, slug, 0, true, true, true, true],
      );
      const broken = await run(`(async () => {
        const images = [...document.querySelectorAll("#page-${slug} img")];
        images.forEach((image) => (image.loading = "eager"));
        await Promise.all(images.map((image) => image.decode().catch(() => {})));
        const clips = await Promise.all([...document.querySelectorAll("#page-${slug} video")].map(async (v) => [v.src, (await fetch(v.src)).headers.get("content-type")]));
        return [...images.filter((i) => !i.naturalWidth).map((i) => i.src), ...clips.filter(([, type]) => type !== "video/mp4").map(([src]) => src)];
      })()`);
      expect(`${slug} media loads`, broken, []);
    }
    await hover(".track");
    await sleep(500);
    expect(
      `${path} reader stays open under the pointer`,
      (await run(reader)).open,
      true,
    );
    await press("Escape", "Escape", 27);
    await sleep(400);
    expect(
      `${path} reader closes on Escape`,
      [(await run(reader)).open, await run("location.pathname")],
      [false, path],
    );
    await hover("h1");
    await hover(".press a");
    await sleep(500);
    await hover("h1");
    await sleep(700);
    expect(`${path} reader closes on leave`, (await run(reader)).open, false);

    await view(392, 844);
    await send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 5,
    });
    await load(path);
    await click(".press a");
    await sleep(500);
    const popup = await run(reader);
    expect(
      `${path} reader fills the phone on tap`,
      [popup.open, popup.modal, popup.box, await run("location.pathname")],
      [true, true, [12, 6, 12, 6], path],
    );
    await click(".popup form button");
    await sleep(400);
    expect(
      `${path} reader closes on its button`,
      (await run(reader)).open,
      false,
    );
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  }

  const browser = `(() => {
    const dialog = document.querySelector(".popup");
    const tab = dialog.querySelector("[aria-selected=true]");
    return [dialog.open && !dialog.matches(".away"), tab?.textContent.trim(), dialog.querySelector(".site").textContent, history.state?.popup ?? null, history.length];
  })()`;
  const barColours = `[getComputedStyle(document.documentElement).backgroundColor, [...document.querySelectorAll("meta[name=theme-color]")].find((meta) => matchMedia(meta.media).matches).content].map((colour) => {
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
  })`;
  const touch = (type, x, y) =>
    send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  const drag = async (from, to, atEnd) => {
    await touch("touchStart", ...from);
    for (let i = 1; i <= 20; i++) {
      const at = (axis) => from[axis] + ((to[axis] - from[axis]) * i) / 20;
      await touch("touchMove", at(0), at(1));
      await sleep(16);
    }
    const held = await atEnd?.();
    await touch("touchEnd");
    return held;
  };
  const notches = async (point, deltas, deltaY = 0) => {
    for (const deltaX of deltas) {
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: point[0],
        y: point[1],
        deltaX,
        deltaY,
        modifiers: 8,
      });
      await sleep(16);
    }
    await sleep(900);
  };
  const verge = ["The Verge", "theverge.com", "gem-the-verge"];
  const wired = ["Wired", "wired.com", "gem-wired"];
  const techCrunch = ["TechCrunch", "techcrunch.com", "gem-techcrunch"];

  await view(1470, 800);
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await load(gem);
  const idle = await run("history.length");
  const inWindow = ([name, host]) => [true, name, host, null, idle];
  const icons = `[performance.getEntriesByType("resource").filter(({ name }) => name.endsWith("/icon.webp")).length, [...document.querySelectorAll("[role=tab] img")].filter((icon) => icon.complete && icon.naturalWidth).length]`;
  expect("tab icons wait for the window", await run(icons), [0, 0]);
  await send("Network.setCacheDisabled", { cacheDisabled: false });
  await run(`{
    const dialog = document.querySelector(".popup");
    new MutationObserver((_, observer) => {
      if (dialog.matches(".away")) return;
      window.iconsAtOpen = ${icons};
      observer.disconnect();
    }).observe(dialog, { attributes: true });
  }`);
  await hover("#gem-the-verge");
  await sleep(900);
  expect("hover opens the link's tab", await run(browser), inWindow(verge));
  const origin = await run(`(async () => {
    await Promise.all(document.querySelector(".popup").getAnimations().map(({ finished }) => finished));
    const dialog = document.querySelector(".popup").getBoundingClientRect();
    const link = document.querySelector("#gem-the-verge").getBoundingClientRect();
    const [x, y] = getComputedStyle(document.querySelector(".popup")).transformOrigin.split(" ").map(parseFloat);
    return [dialog.x + x - link.x - link.width / 2, dialog.y + y - link.y - link.height / 2].map(Math.round).map(Math.abs);
  })()`);
  expect("window grows from its link", origin, [0, 0]);
  const address = `document.querySelector(".address").innerText`;
  expect(
    "a wide address bar shows the full address",
    await run(address),
    "reader:" + (await run(`document.querySelector("#gem-the-verge").href`)),
  );
  expect(
    "tab icons are decoded before the window shows",
    await run("window.iconsAtOpen"),
    [3, 3],
  );
  const momentum = Array.from({ length: 50 }, (_, i) =>
    Math.ceil(90 * 0.92 ** i),
  );
  const onLink = await centre("#gem-the-verge");
  await notches(onLink, momentum);
  expect(
    "shift+scroll on the link swipes one tab despite momentum",
    await run(browser),
    inWindow(wired),
  );
  const onPage = await centre(".track");
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: onPage[0],
    y: onPage[1],
  });
  await notches(onPage, [120]);
  expect(
    "one shifted wheel notch swipes one tab",
    await run(browser),
    inWindow(techCrunch),
  );
  await notches(onPage, [-120]);
  await notches(onPage, [1], -60);
  expect("shift+scroll swipes back", await run(browser), inWindow(verge));
  expect(
    "a tab click jumps within one frame",
    await run(`(async () => {
      document.querySelector("[role=tab]:nth-child(2) img").click();
      await new Promise(requestAnimationFrame);
      const track = document.querySelector(".track");
      return [track.scrollLeft - document.querySelector("#page-gem-wired").offsetLeft, document.querySelector("[role=tablist]").style.getPropertyValue("--at"), document.querySelector("[aria-selected=true]").textContent.trim()];
    })()`),
    [0, "0.5", "Wired"],
  );
  await click("[role=tab]:nth-child(3)");
  await sleep(900);
  const tabbed = [await run(browser)];
  for (const [key, code] of [
    ["ArrowLeft", 37],
    ["Home", 36],
    ["ArrowLeft", 37],
    ["ArrowRight", 39],
  ]) {
    await press(key, key, code);
    await sleep(900);
    tabbed.push(await run(browser));
  }
  expect(
    "tabs follow clicks and arrow keys",
    tabbed,
    [techCrunch, wired, verge, techCrunch, verge].map(inWindow),
  );
  expect(
    "one tab and its page are in the tab order",
    await run(
      `[...document.querySelectorAll("[role=tab]")].map((tab) => [tab.tabIndex, tab === document.activeElement, document.getElementById(tab.getAttribute("aria-controls")).inert])`,
    ),
    [
      [0, true, false],
      [-1, false, true],
      [-1, false, true],
    ],
  );
  await hover("h1");
  await sleep(900);

  for (const [scheme, open, closed] of [
    ["light", "146,146,147", "244,244,245"],
    ["dark", "13,13,14", "22,22,24"],
  ]) {
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    await view(392, 844);
    await send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 5,
    });
    await load(gem);
    const tints = [await run(barColours)];
    await click("#gem-wired");
    await sleep(900);
    tints.push(await run(barColours));
    await click(".popup form button");
    await sleep(700);
    tints.push(await run(barColours));
    tints.push(
      await run(`document.querySelectorAll("meta[name=theme-color]").length`),
    );
    expect(`browser bars match the dimmed page in ${scheme}`, tints, [
      [closed, closed],
      [open, open],
      [closed, closed],
      2,
    ]);
  }
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "light" }],
  });

  await load("/");
  await send("Page.resetNavigationHistory");
  await click(`.grid a[href="${gem}"]`);
  await sleep(2600);
  const start = await run("history.length");
  const inPopup = ([name, host, id]) => [true, name, host, id, start + 1];
  const shut = async () => {
    const [open, , , state, length] = await run(browser);
    return [open, state, length, await run("location.pathname")];
  };
  const isShut = [false, null, start + 1, gem];
  await click("#gem-the-verge");
  await sleep(900);
  expect("tap adds one history entry", await run(browser), inPopup(verge));
  expect(
    "a narrow address bar shows the site",
    await run(address),
    "theverge.com",
  );
  await click("[role=tab]:nth-child(3)");
  await sleep(900);
  expect("a tab adds none", await run(browser), inPopup(techCrunch));
  await send("Input.synthesizeScrollGesture", {
    x: 100,
    y: 500,
    xDistance: 220,
    yDistance: 0,
    gestureSourceType: "touch",
  });
  await sleep(900);
  expect("touch swipes one tab", await run(browser), inPopup(wired));

  const slid = await drag([300, 500], [200, 500], () =>
    run(`(() => {
      const { scrollLeft, scrollWidth, clientWidth } = document.querySelector(".track");
      const at = Number(getComputedStyle(document.querySelector("[role=tablist]")).getPropertyValue("--at"));
      return [at > 0.55 && at < 0.95, Math.abs(at - scrollLeft / (scrollWidth - clientWidth)) < 0.01];
    })()`),
  );
  await sleep(900);
  expect("the tab highlight slides with the finger", slid, [true, true]);
  await click("[role=tab]:nth-child(2)");
  await sleep(300);

  const pulled = `[new DOMMatrix(getComputedStyle(document.querySelector(".popup")).transform).f !== 0, getComputedStyle(document.documentElement).backgroundColor !== "color(srgb 0.574118 0.574118 0.576471)"]`;
  const short = await drag([200, 300], [200, 360], () => run(pulled));
  await sleep(600);
  expect(
    "a short pull follows the finger and springs back",
    [short, await run(pulled), await run(browser)],
    [[true, true], [false, false], inPopup(wired)],
  );
  await run(`document.querySelector("#page-gem-wired").scrollTop = 400`);
  const scrolled = await drag([200, 300], [200, 500], () => run(pulled));
  await sleep(600);
  expect(
    "dragging a scrolled article down only scrolls it",
    [scrolled, (await run(reader)).open, (await run(reader)).top < 400],
    [[false, false], true, true],
  );
  const watchClose = (id) =>
    run(`{
      const dialog = document.querySelector(".popup");
      const link = document.querySelector("#${id}").getBoundingClientRect();
      window.closing = [];
      void (async () => {
        while (!dialog.matches(".away")) await new Promise(requestAnimationFrame);
        const misses = [];
        const pulls = [];
        while (dialog.open) {
          const { a: scale, f } = new DOMMatrix(getComputedStyle(dialog).transform);
          const box = dialog.getBoundingClientRect();
          if (scale < 0.95) {
            const x = (box.x - scale * dialog.offsetLeft) / (1 - scale);
            const y = (box.y - scale * dialog.offsetTop - f) / (1 - scale);
            misses.push(Math.hypot(x - link.x - link.width / 2, y - link.y - link.height / 2));
            pulls.push(f / scale);
          }
          await new Promise(requestAnimationFrame);
        }
        window.closing = [misses.length > 2, Math.max(...misses) < 1, pulls.every((pull) => Math.abs(pull - pulls[0]) < 1), pulls[0] > 50, dialog.style.transformOrigin + document.documentElement.style.getPropertyValue("--pull")];
      })();
    }`);
  await watchClose("gem-the-verge");
  await drag([150, 30], [150, 300]);
  await sleep(600);
  expect("pulling the header down closes", await shut(), isShut);
  expect(
    "a pulled window shrinks from the finger into the link that opened it",
    await run("window.closing"),
    [true, true, true, true, ""],
  );
  await run("history.forward()");
  await sleep(900);
  expect("forward reopens on its tab", await run(browser), inPopup(wired));
  await run("history.back()");
  await sleep(600);
  expect("back closes", await shut(), isShut);
  await run("history.forward()");
  await sleep(900);
  await run("location.reload()");
  await sleep(2500);
  expect("reload reopens on its tab", await run(browser), inPopup(wired));
  await run("history.back()");
  await sleep(600);
  await click("#gem-the-verge");
  await sleep(900);
  await press("Escape", "Escape", 27);
  await sleep(700);
  expect("Escape closes", await shut(), isShut);
  await click("#gem-the-verge");
  await sleep(900);
  await click("[role=tab]:nth-child(3)");
  await watchClose("gem-the-verge");
  await click(".popup form button");
  await sleep(700);
  expect("the button closes", await shut(), isShut);
  expect(
    "after a tab change the window still shrinks into the link that opened it",
    await run("window.closing"),
    [true, true, true, false, ""],
  );
  await run("history.back()");
  await sleep(2500);
  expect("closing leaves no dead entry", await run("location.pathname"), "/");
  await load(gem);
  await click("#gem-the-verge");
  await sleep(900);
  expect(
    "a back swipe the browser animated closes at once",
    await run(`(async () => {
      history.replaceState(null, "");
      dispatchEvent(new PopStateEvent("popstate", { hasUAVisualTransition: true }));
      await new Promise(requestAnimationFrame);
      return [document.querySelector(".popup").open, getComputedStyle(document.documentElement).backgroundColor];
    })()`),
    [false, "color(srgb 0.956863 0.956863 0.960784)"],
  );
  await load(gem);
  await run(`{
    const { fetch } = window;
    window.fetch = async (url, init) => {
      if (!String(url).endsWith("gem-wired")) return fetch(url, init);
      await new Promise((done) => setTimeout(done, 900));
      return new Response("", { status: 500 });
    };
  }`);
  await click("#gem-wired");
  await click("#gem-the-verge");
  await sleep(2000);
  expect(
    "an article that fails after a newer tap changes nothing",
    [await run("location.pathname"), (await run(browser)).slice(0, 2)],
    [gem, [true, "The Verge"]],
  );

  const bottomEdge = async () => {
    const { result } = await send("Page.captureScreenshot", {
      clip: { x: 0, y: 804, width: 40, height: 40, scale: 1 },
    });
    return run(`(async () => {
      const context = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      const read = () => [...context.getImageData(0, 0, 1, 1).data];
      const bitmap = await createImageBitmap(await (await fetch("data:image/png;base64,${result.data}")).blob());
      context.drawImage(bitmap, -4, 1 - bitmap.height);
      const page = read();
      context.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const isPinned = (e) => getComputedStyle(e).position === "fixed" && e.getBoundingClientRect().bottom >= innerHeight;
      return [read().every((value, i) => Math.abs(value - page[i]) <= 1), [...document.querySelectorAll("body *")].filter(isPinned).length];
    })()`);
  };
  for (const scheme of ["light", "dark"]) {
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    await load(gem);
    const edges = [];
    for (const y of [140, 300, 500, 800]) {
      await click("#gem-the-verge");
      await sleep(900);
      edges.push(await bottomEdge());
      edges.push(await drag([200, 30], [200, y], bottomEdge));
      await sleep(600);
      edges.push(await bottomEdge());
      if ((await run(browser))[0]) await click(".popup form button");
      await sleep(600);
    }
    expect(
      `the bottom edge matches the root at every pull in ${scheme}`,
      edges,
      edges.map(() => [true, 0]),
    );
  }

  const scaleAfterPinch = async () => {
    await send("Input.synthesizePinchGesture", {
      x: 200,
      y: 300,
      scaleFactor: 2,
      gestureSourceType: "touch",
    });
    return run("visualViewport.scale");
  };
  await load(gem);
  const scales = [await scaleAfterPinch()];
  await click("#gem-the-verge");
  await sleep(900);
  scales.push(await scaleAfterPinch());
  expect("a pinch zooms neither the page nor the popup", scales, [1, 1]);
  const zoom = `(() => {
    const text = [...document.querySelectorAll("#page-gem-the-verge p")].at(-1).getBoundingClientRect();
    const track = document.querySelector(".track");
    return [Number(track.style.getPropertyValue("--zoom")) > 1.5, text.right <= innerWidth, track.scrollLeft];
  })()`;
  expect("a pinch enlarges the article and reflows it", await run(zoom), [
    true,
    true,
    0,
  ]);
  await drag([300, 500], [80, 500]);
  await sleep(900);
  expect(
    "a swipe still changes tabs in an enlarged article",
    (await run(browser)).slice(0, 2),
    [true, "Wired"],
  );

  const pressCode = `performance.getEntriesByType("resource").filter(({ name }) => name.includes("/press-window-"))`;
  await load(gem);
  expect(
    "press code stays out of the document and loads after it",
    await run(`(async () => {
      const html = await (await fetch(location.pathname)).text();
      const [{ loadEventStart }] = performance.getEntriesByType("navigation");
      return [html.includes("customElements"), html.includes("--scrim"), ${pressCode}.map(({ startTime }) => startTime >= loadEventStart)];
    })()`),
    [false, false, [true]],
  );
  const fetches = [];
  for (const path of ["/", "/courtyard/slab"]) {
    await load(path);
    fetches.push(await run(`${pressCode}.length`));
  }
  await click(`nav a[href="${gem}"]`);
  await sleep(2600);
  fetches.push(await run(`${pressCode}.length`));
  expect("only pages with press fetch its code", fetches, [0, 0, 1]);

  await send("Network.setCacheDisabled", { cacheDisabled: true });
  let paused = [];
  socket.addEventListener("message", ({ data }) => {
    const { method, params } = JSON.parse(data);
    if (method === "Fetch.requestPaused") paused.push(params);
  });
  await send("Fetch.enable", {
    patterns: [{ urlPattern: "*/_astro/*" }, { urlPattern: "*theverge.com/*" }],
  });
  await load(gem);
  await click("#gem-the-verge");
  await sleep(500);
  const early = [(await run(browser))[0], await run("location.pathname")];
  await send("Fetch.continueRequest", { requestId: paused[0].requestId });
  await sleep(1200);
  expect(
    "a tap before the press code arrives opens the popup once it does",
    [early, (await run(browser)).slice(0, 2)],
    [
      [false, gem],
      [true, "The Verge"],
    ],
  );
  paused = [];
  await load(gem);
  const target = await run(`document.querySelector("#gem-the-verge").href`);
  await click("#gem-the-verge");
  for (let i = 0; i < paused.length; i++) {
    const { requestId, request } = paused[i];
    const responseCode = request.url === target ? 204 : 404;
    await send("Fetch.fulfillRequest", { requestId, responseCode });
    await sleep(500);
  }
  expect(
    "a tap follows its link when the press code is gone",
    paused.at(-1).request.url,
    target,
  );
  await send("Fetch.disable");
  await send("Network.setCacheDisabled", { cacheDisabled: false });
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await useDefaultMedia();

  await view(1470, 800);
  await load(gem);
  const panel = `JSON.stringify([location.pathname, ...["team", "timeline"].map((id) => !document.getElementById(id).hidden)])`;
  const hovered = [];
  for (const selector of [
    'p [aria-controls="team"]',
    "#team",
    'p [aria-controls="timeline"]',
    "h1",
  ]) {
    await hover(selector);
    await sleep(700);
    hovered.push(JSON.parse(await run(panel)));
  }
  expect("hovering Team and Timeline previews their panels", hovered, [
    [gem, true, false],
    [gem, true, false],
    [gem, false, true],
    [gem, false, false],
  ]);
  await click('p [aria-controls="timeline"]');
  await hover('p [aria-controls="team"]');
  await sleep(500);
  const previewed = JSON.parse(await run(panel));
  await hover("h1");
  await sleep(700);
  expect(
    "a preview gives way to the open section",
    [previewed, JSON.parse(await run(panel))],
    [
      [`${gem}/timeline`, true, false],
      [`${gem}/timeline`, false, true],
    ],
  );

  await load(gem);
  await hover("#gem-the-verge");
  await sleep(600);
  const playing = `!document.querySelector(".page video").paused`;
  const clip = [await run(playing)];
  await run(
    `document.querySelector(".page video").scrollIntoView({ block: "center" })`,
  );
  await sleep(700);
  clip.push(await run(playing));
  await run(`document.querySelector("#page-gem-the-verge").scrollTop = 0`);
  await sleep(300);
  clip.push(await run(playing));
  expect("reader video plays only in view", clip, [false, true, false]);
  const controls = `document.querySelector(".page video").controls`;
  const bare = [await run(controls)];
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await load(gem);
  await hover("#gem-the-verge");
  await sleep(600);
  await run(
    `document.querySelector(".page video").scrollIntoView({ block: "center" })`,
  );
  await sleep(500);
  bare.push(await run(controls), await run(playing));
  expect("only a clip that does not autoplay has controls", bare, [
    false,
    true,
    false,
  ]);
  await useDefaultMedia();
  await load(gem);
  await hover("#gem-the-verge");
  await sleep(600);
  await hover("h1");
  const fade = await run(`(async () => {
    const reader = document.querySelector(".popup");
    while (!reader.matches(".away")) await new Promise(requestAnimationFrame);
    await new Promise((done) => setTimeout(done, 60));
    const { opacity, display } = getComputedStyle(reader);
    await new Promise((done) => setTimeout(done, 400));
    return [opacity > 0 && opacity < 1, display, getComputedStyle(reader).display];
  })()`);
  expect("reader fades out", fade, [true, "flex", "none"]);
  await hover(".press a");
  await sleep(500);
  await hover("h1");
  await run(`(async () => {
    const reader = document.querySelector(".popup");
    while (!reader.matches(".away")) await new Promise(requestAnimationFrame);
    document.querySelector(".press a").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await new Promise((done) => setTimeout(done, 700));
  })()`);
  expect(
    "returning to the link mid-fade keeps the reader open",
    await run(
      `[document.querySelector(".popup").open, getComputedStyle(document.querySelector(".popup")).opacity]`,
    ),
    [true, "1"],
  );

  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  for (const width of [1470, 392]) {
    await view(width, 844);
    await send("Emulation.setTouchEmulationEnabled", {
      enabled: width < 900,
      maxTouchPoints: 5,
    });
    await load(gem);
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 250,
      downloadThroughput: 400000,
      uploadThroughput: 400000,
    });
    for (const slug of ["gem-wired", "gem-techcrunch"]) {
      await run(`window.entry = (async () => {
        const reader = document.querySelector(".popup");
        while (!(reader.open)) await new Promise(requestAnimationFrame);
        const { bottom } = reader.getBoundingClientRect();
        const images = [...reader.querySelectorAll("#page-${slug} img")].filter((img) => img.getBoundingClientRect().top < bottom);
        const loaded = images.map((img) => img.complete && img.naturalWidth > 0);
        const opacity = +getComputedStyle(reader).opacity;
        await new Promise((done) => setTimeout(done, 400));
        return [loaded.length > 0 && loaded.every(Boolean), opacity < 1, getComputedStyle(reader).opacity];
      })(); 0`);
      const link = `#${slug}`;
      await (width < 900 ? click(link) : hover(link));
      expect(
        `${slug} fades in with its images loaded at ${width}px`,
        await run("window.entry"),
        [true, true, "1"],
      );
      if (width < 900) await click(".popup form button");
      else await hover("h1");
      await sleep(700);
    }
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await send("Network.setCacheDisabled", { cacheDisabled: false });

  for (const width of [1470, 392, 375]) {
    await view(width, 844);
    const heights = [];
    for (const path of [lookAndTalk, "/google/nest-hub-aqi", gem]) {
      await load(path);
      heights.push(
        await run(
          `[...document.querySelectorAll("main > p:not(.press)")].map((p) => p.offsetHeight)`,
        ),
      );
    }
    expect(
      `blurbs keep one height across projects at ${width}px`,
      heights,
      Array(3).fill(heights[1]),
    );
  }

  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await load("/");
  await click(`.grid a[href="${gem}"]`);
  await sleep(2200);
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
  await useDefaultMedia();

  for (const width of [1470, 392]) {
    await view(width, 844);
    await load(gem);
    const rows = `JSON.stringify([...document.querySelectorAll(".overview > div")].map((d) => Math.round(d.getBoundingClientRect().top - document.querySelector("dl").getBoundingClientRect().top)))`;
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

  for (const [width, height] of [
    [392, 844],
    [402, 714],
    [375, 553],
    [340, 640],
  ]) {
    await view(width, height);
    const artFirst = `document.querySelector(".media").getBoundingClientRect().bottom <= document.querySelector("h1").getBoundingClientRect().top`;
    await load("/");
    expect(
      `art above the name at ${width}x${height}`,
      await run(artFirst),
      true,
    );
    const rows = `[".media", "h1", "h1 + p", "main dl", "nav"].map((s) => document.querySelector(s).getBoundingClientRect().top)`;
    const rowTop = (selector) =>
      `document.querySelector("${selector}").getBoundingClientRect().top`;
    const homeRows = [await run(rows), await run(rowTop("h1 + p + p"))];
    await load(gem);
    const gemRows = [await run(rows), await run(rowTop(".press"))];
    const paths = await run(
      `[...document.querySelectorAll("nav div a")].map((a) => a.pathname)`,
    );
    const layouts = [];
    for (const path of [...paths, `${gem}/team`, `${gem}/timeline`]) {
      await load(path);
      layouts.push(
        await run(
          `[${artFirst}, ...[".stage", "h1", ".panels", "nav"].map((s) => document.querySelector(s).getBoundingClientRect().top)]`,
        ),
      );
    }
    expect(
      `home and project rows line up at ${width}x${height}`,
      homeRows,
      gemRows,
    );
    expect(
      `art above the title and one layout on every project at ${width}x${height}`,
      layouts,
      layouts.map(() => [true, ...layouts[0].slice(1)]),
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
    [["team:false", "timeline:true"], "0", "team"],
  );
  await click('[aria-controls="timeline"]');
  await record("timeline", `${gem}/timeline`);
  await click('[aria-controls="timeline"]');
  await record("active control closes", gem);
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
  await press("Enter", "Enter", 13);
  await sleep(600);
  keyed.push(await run("location.pathname"));
  expect("keyboard Enter and Tab drive sections", keyed, [
    `${gem}/team`,
    `${gem}/timeline`,
    gem,
  ]);
  for (const width of [390, 393, 1470]) {
    await view(width, 800);
    await load("/google/light-stage");
    expect(
      `nav icons sit on whole pixels at ${width}px`,
      await run(
        `[...document.querySelectorAll("nav svg")].map((icon) => icon.getBoundingClientRect()).filter(({ width }) => width).filter(({ x, y, width }) => width !== 24 || x % 1 || y % 1).length`,
      ),
      0,
    );
  }

  const room = `(() => {
    const { ariaChecked } = document.querySelector("[role=switch]");
    const bulb = getComputedStyle(document.querySelector(".bulb")).backgroundPositionX;
    const image = document.querySelector(".render img").currentSrc.includes("-dark");
    const { backgroundColor, colorScheme } = getComputedStyle(document.documentElement);
    const { content } = [...document.querySelectorAll("meta[name=theme-color]")].find(({ media }) => matchMedia(media).matches);
    return [ariaChecked, bulb, image, backgroundColor, colorScheme, content];
  })()`;
  const lightsOff = ["false", "50%", true, "rgb(0, 0, 0)", "dark", "#000"];
  const lightsOn = [
    "true",
    "100%",
    false,
    "rgb(244, 244, 245)",
    "light",
    "#F4F4F5",
  ];
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "dark" }],
  });
  await view(392, 844);
  await load("/google/light-stage");
  expect(
    "the light and its bulb switch at once",
    await run(`(() => {
      const shown = () => [
        getComputedStyle(document.documentElement).backgroundColor,
        getComputedStyle(document.querySelector(".bulb")).backgroundPositionX,
        document.getAnimations().filter(({ playState }) => playState === "running").length,
      ];
      const seen = [];
      for (let i = 0; i < 2; i++) {
        document.querySelector("[role=switch]").click();
        seen.push(shown());
      }
      return seen;
    })()`),
    [
      ["rgb(244, 244, 245)", "100%", 0],
      ["rgb(0, 0, 0)", "50%", 0],
    ],
  );
  const loop = `(() => {
    const lights = document.querySelector("stage-lights");
    const video = lights.querySelector("video");
    return [lights.checkVisibility({ opacityProperty: true }), Boolean(video && !video.paused)];
  })()`;
  const loops = [];
  for (const _ of ["dark", "light", "dark"]) {
    await sleep(900);
    loops.push(await run(loop));
    await click("[role=switch]");
  }
  await click("[role=switch]");
  expect("the light sequence runs in the dark only", loops, [
    [true, true],
    [false, false],
    [true, true],
  ]);
  await sleep(900);
  const rooms = [await run(room)];
  await click("[role=switch]");
  await sleep(900);
  rooms.push(await run(room));
  await press(" ", "Space", 32);
  await sleep(900);
  rooms.push(await run(room));
  await click("[role=switch]");
  await sleep(900);
  expect("the bulb switches the room light", rooms, [
    lightsOff,
    lightsOn,
    lightsOff,
  ]);
  await click(".home-link");
  await sleep(2600);
  expect(
    "the light stays on when home opens",
    await run(
      `[getComputedStyle(document.documentElement).backgroundColor, [...document.querySelectorAll(".grid img")].some(({ currentSrc }) => currentSrc.includes("-dark")), document.querySelector("[role=switch]")]`,
    ),
    ["rgb(244, 244, 245)", false, null],
  );
  await click('.grid a[href="/google/light-stage"]');
  await sleep(2600);
  expect("the light stays on on the way back", await run(room), lightsOn);

  const hub = "/google/nest-hub-aqi";
  const hubState = `(() => {
    const { dataset, classList } = document.querySelector("nest-hub-aqi-screen");
    return [classList.contains("ready"), dataset.mode, dataset.view];
  })()`;
  await view(1470, 800);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await load(hub);
  expect(
    "the live screen loads only after the page",
    await run(
      `performance.getEntriesByType("resource").filter(({ name }) => /hub-[^/]+js|\\/nearby-air$/.test(name)).map(({ startTime }) => startTime >= performance.getEntriesByType("navigation")[0].loadEventEnd)`,
    ),
    [true, true, true],
  );
  expect("the live screen idles first", await run(hubState), [
    true,
    "idle",
    "ambient",
  ]);
  await sleep(6800);
  expect("the live screen demos itself", await run(hubState), [
    true,
    "demo",
    "report",
  ]);
  await click(".reading .back");
  await sleep(500);
  expect("a visitor takes over the live screen", await run(hubState), [
    true,
    "user",
    "ambient",
  ]);
  const dragMouse = async (from, to) => {
    const mouse = (type, { x, y }) =>
      send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    await mouse("mousePressed", from);
    for (let i = 1; i <= 5; i++)
      await mouse("mouseMoved", {
        x: from.x + ((to.x - from.x) * i) / 5,
        y: from.y,
      });
    await mouse("mouseReleased", to);
    await sleep(500);
  };
  const across = (selector, share) =>
    run(`(() => {
      const { x, y, width, height } = document.querySelector("${selector}").getBoundingClientRect();
      return { x: x + width * ${share}, y: y + height / 2 };
    })()`);
  const range = ".aqi-slider input";
  await dragMouse(await across(range, 0.5), await across(range, 0.05));
  const reading = `[document.querySelector(".badge").textContent, document.querySelector(".alert strong").textContent]`;
  const [lowBadge, lowTier] = await run(reading);
  expect(
    "the slider lowers the reading",
    [parseInt(lowBadge) <= 50, lowTier],
    [true, "Good"],
  );
  await dragMouse(await across(range, 0.05), await across(range, 0.95));
  const [highBadge, highTier] = await run(reading);
  expect(
    "the pointer stays within the scale's rounded end",
    await run(`(() => {
      const pointer = document.querySelector(".pointer b").getBoundingClientRect();
      const scale = document.querySelector(".alert .scale").getBoundingClientRect();
      return pointer.top + pointer.height / 2 > scale.top + scale.width / 3;
    })()`),
    true,
  );
  expect(
    "the slider raises the reading",
    [parseInt(highBadge) > 300, highTier],
    [true, "Hazardous"],
  );
  const alerting = `document.querySelector(".lcd").matches(".alerting")`;
  const alertStates = [await run(alerting)];
  await dragMouse(await across(".alert", 0.2), await across(".alert", 0.8));
  alertStates.push(await run(alerting), await run(hubState));
  await dragMouse(await across(range, 0.95), await across(range, 0.7));
  alertStates.push(await run(alerting));
  await dragMouse(await across(range, 0.7), await across(range, 0.05));
  await dragMouse(await across(range, 0.05), await across(range, 0.7));
  alertStates.push(await run(alerting));
  await dragMouse(await across(range, 0.7), await across(range, 0.95));
  alertStates.push(await run(alerting));
  expect(
    "a swipe dismisses the air quality card until the air has been fine",
    alertStates,
    [true, false, [true, "user", "ambient"], false, true, true],
  );
  await click(".weather");
  await sleep(500);
  const swiped = [await run(hubState)];
  await dragMouse(
    await across(".forecast", 0.03),
    await across(".forecast", 0.6),
  );
  swiped.push(await run(hubState));
  await dragMouse(
    await across(".ambient", 0.97),
    await across(".ambient", 0.4),
  );
  swiped.push(await run(hubState));
  await dragMouse(await across(".home", 0.03), await across(".home", 0.6));
  swiped.push(await run(hubState));
  expect(
    "the weather opens the forecast, a swipe goes back, the photo's edge opens home",
    swiped,
    ["forecast", "ambient", "home", "ambient"].map((view) => [
      true,
      "user",
      view,
    ]),
  );
  await click(".badge");
  await sleep(500);
  expect("the badge opens the report", await run(hubState), [
    true,
    "user",
    "report",
  ]);
  expect(
    "the report fills the display",
    await run(`document.querySelector(".lcd").scrollLeft`),
    0,
  );
  await click(".stations details:nth-child(2) summary");
  await sleep(300);
  expect(
    "a station opens its advice and its pin",
    await run(
      `[[...document.querySelectorAll(".stations details")].map(({ open }) => open), document.querySelector(".pins .picked").textContent === document.querySelector(".stations [open] b").textContent]`,
    ),
    [[false, true, false], true],
  );
  await dragMouse(await across(".report", 0.05), await across(".report", 0.6));
  expect("a swipe from the left closes the report", await run(hubState), [
    true,
    "user",
    "ambient",
  ]);
  await click(".ambient .cover");
  await sleep(500);
  const roomLight = `[document.querySelector("nest-hub-aqi-screen [role=switch]").ariaChecked, getComputedStyle(document.documentElement).colorScheme]`;
  const litRoom = await run(roomLight);
  await click(".light-card");
  await sleep(200);
  const unlitRoom = await run(roomLight);
  await load(hub);
  const reloadedRoom = await run(roomLight);
  await click(".ambient .cover");
  await sleep(500);
  await click(".light-card");
  await sleep(200);
  expect(
    "the hub's light switch works the room and survives a reload",
    [litRoom, unlitRoom, reloadedRoom, await run(roomLight)],
    [
      ["true", "light"],
      ["false", "dark"],
      ["false", "dark"],
      ["true", "light"],
    ],
  );
  await click(".song-card [data-play=toggle]");
  await sleep(1300);
  await click(`nav a[href="${gem}"]`);
  await sleep(2600);
  expect(
    "the hub's song plays on in GEM",
    await run(
      `[document.querySelector("gem-screen [data-play=toggle]").ariaLabel, document.querySelector("gem-screen [data-text=track]").textContent, document.querySelector("gem-screen [data-text=elapsed]").textContent !== "0:00"]`,
    ),
    ["Pause", "Somewhere in Between", true],
  );
  const playLabel = `document.querySelector("gem-screen [data-play=toggle]").ariaLabel`;
  const homeLook = `JSON.stringify([...document.querySelectorAll("gem-screen .lcd *")].map((element) => { const { color, backgroundColor, fontSize, padding, position } = getComputedStyle(element); return [element.className.baseVal ?? element.className, color, backgroundColor, fontSize, padding, position]; }))`;
  const lookAfterHub = await run(homeLook);
  await load(gem);
  expect(
    "no song plays on its own after a reload",
    await run(playLabel),
    "Play",
  );
  expect(
    "GEM looks the same after a hub page as on its own",
    lookAfterHub === (await run(homeLook)),
    true,
  );
  await run("localStorage.clear()");
  await load(lookAndTalk);
  await until(() => run(`!!document.querySelector(".screen.ready")`));
  await run(`document.querySelector('nav a[href="${hub}"]').click()`);
  expect(
    "a page change fades the old screen on its own layer and hides the new one",
    await until(() =>
      run(`(() => {
        const layers = document.getAnimations().map(({ effect }) => effect.pseudoElement);
        const screen = document.querySelector("nest-hub-aqi-screen");
        return layers.includes("::view-transition-old(screen-out)") && screen && getComputedStyle(screen).opacity;
      })()`),
    ),
    "0",
  );
  await load(lookAndTalk);
  const talk = `(() => {
    const { stage, view } = document.querySelector("look-and-talk-screen").dataset;
    return [stage, view, document.querySelector("[data-text=words]").textContent];
  })()`;
  expect("Look and Talk waits, ready", await run(talk), [
    "ready",
    "ambient",
    "",
  ]);
  await run(`{
    const screen = document.querySelector("look-and-talk-screen");
    const plate = screen.querySelector(".plate p");
    window.said = [];
    new MutationObserver(() => {
      const line = screen.dataset.stage + ": " + plate.textContent.trim();
      if (window.said.at(-1) !== line) window.said.push(line);
    }).observe(screen, { attributes: true, childList: true, subtree: true });
  }`);
  const box = (selector) =>
    `document.querySelector("look-and-talk-screen ${selector}").getBoundingClientRect()`;
  await click(".talk");
  await sleep(2800);
  expect(
    "the voice bar spans the display",
    await run(`${box(".plate")}.width / ${box(".lcd")}.width > 0.95`),
    true,
  );
  const plateColours = [];
  for (const value of ["light", "dark"]) {
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value }],
    });
    plateColours.push(
      await run(
        `getComputedStyle(document.querySelector(".plate")).backgroundColor`,
      ),
    );
  }
  await useDefaultMedia();
  expect("the voice bar follows the theme", plateColours, [
    "rgb(255, 255, 255)",
    "rgb(48, 49, 52)",
  ]);
  await sleep(2200);
  expect(
    "Look and Talk listens, writes the words as they come, thinks, answers",
    [await run("window.said"), await run(`${talk}[1]`)],
    [
      [
        "ready: ",
        "listening: ",
        "transcribing: What’s",
        "transcribing: What’s the",
        "transcribing: What’s the weather",
        "processing: What’s the weather",
        "answering: What’s the weather",
      ],
      "forecast",
    ],
  );
  await load(lookAndTalk);
  await click(".ambient .cover");
  await sleep(700);
  expect(
    "on home the dots and the avatar sit in the bar, beside the tabs and the time",
    await run(`[
      getComputedStyle(document.querySelector(".plate")).backgroundColor,
      ${box(".dots")}.right < ${box(".tabs strong")}.left,
      ${box(".face")}.left > ${box(".tabs time")}.right,
    ]`),
    ["rgba(0, 0, 0, 0)", true, true],
  );
  await click(".weather-card");
  await sleep(500);
  const fromCard = await run(`${talk}[1]`);
  await click(".forecast .cover");
  await sleep(500);
  expect(
    "the weather card opens the forecast and comes back home",
    [fromCard, await run(`${talk}[1]`)],
    ["forecast", "home"],
  );
  for (const path of [lookAndTalk, hub, gem]) {
    await load(path);
    expect(
      `${path} loads its render for the other light in the background`,
      await until(() =>
        run(
          `performance.getEntriesByType("resource").some(({ name }) => /-dark-\\d+\\.webp/.test(name))`,
        ),
      ),
      true,
    );
  }
  await load(hub);
  await click('a[href="/google/nest-hub-aqi/sources"]');
  await sleep(500);
  expect(
    "live local air quality opens the sources",
    await run(
      `[location.pathname, document.querySelector("#sources").checkVisibility({ opacityProperty: true })]`,
    ),
    ["/google/nest-hub-aqi/sources", true],
  );

  const gemState = `(() => {
    const { dataset, classList } = document.querySelector("gem-screen");
    return [classList.contains("ready"), dataset.mode, dataset.view];
  })()`;
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await load("/");
  await run(`localStorage.removeItem("player")`);
  const toOnePm = 13 - new Date().getUTCHours();
  await send("Emulation.setTimezoneOverride", {
    timezoneId: `Etc/GMT${toOnePm > 0 ? "-" : "+"}${Math.abs(toOnePm)}`,
  });
  await load(gem);
  await run(`(() => {
    window.streams = [];
    window.hasCamera = true;
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d");
      streams.push(canvas.captureStream());
      if (!hasCamera) throw new Error("refused");
      return streams.at(-1);
    };
  })()`);
  expect(
    "the GEM screen loads only after the page",
    await run(
      `performance.getEntriesByType("resource").filter(({ name }) => /gem-[^/]+js$/.test(name)).map(({ startTime }) => startTime >= performance.getEntriesByType("navigation")[0].loadEventEnd)`,
    ),
    [true],
  );
  expect("the GEM screen idles on the lock", await run(gemState), [
    true,
    "idle",
    "lock",
  ]);
  expect(
    "the GEM clock shows 12 hours",
    await run(
      `document.querySelector("gem-screen [data-text=digits]").textContent.slice(0, 2)`,
    ),
    "01",
  );
  await sleep(6800);
  expect("the GEM screen demos itself", await run(gemState), [
    true,
    "demo",
    "home",
  ]);
  const gemReaches = (condition, ms) =>
    run(`new Promise((done, fail) => {
      setTimeout(fail, ${ms}, "the GEM never reached: ${condition}");
      setInterval(() => (${condition}) && done(), 50);
    })`);
  await gemReaches(
    `document.querySelector('gem-screen').dataset.view === 'spotify'`,
    20000,
  );
  await gemReaches(
    `document.querySelector('gem-screen').dataset.view === 'asleep'`,
    9000,
  );
  const demoTouched = `[localStorage.player ?? "no music", streams.length]`;
  expect(
    "the GEM idle demo leaves music and camera alone",
    await run(demoTouched),
    ["no music", 0],
  );
  const bubbles = `[...document.querySelectorAll("gem-screen .bubble")].map(({ textContent }) => textContent)`;
  await run(
    `document.querySelector("gem-screen").dispatchEvent(new Event("think"))`,
  );
  await sleep(2000);
  expect(
    "a text arrives on the GEM lock screen",
    await run(
      `[document.querySelector("gem-screen").dataset.view, document.querySelector(".notification").checkVisibility()]`,
    ),
    ["lock", true],
  );
  await gemReaches(
    `document.querySelectorAll('gem-screen .bubble').length === 4`,
    30000,
  );
  expect("the GEM keyboard types and sends the reply", await run(bubbles), [
    "What was this for?",
    "We honestly never knew.",
    "Really?",
    "It was fun to make but it really had no direction.",
  ]);
  await gemReaches(
    `document.querySelector('gem-screen').dataset.view === 'lock'`,
    6000,
  );
  expect(
    "the GEM talk demo leaves music and camera alone",
    await run(demoTouched),
    ["no music", 0],
  );
  await click(".power");
  await click(".lock .cover");
  await click(".lock .cover");
  await sleep(1500);
  await click(".tile [data-open=messages]");
  await sleep(600);
  for (const key of ["h", "i", "o"]) await click(`[data-key=${key}]`);
  await click("[data-do=erase]");
  await click("[data-do=switch]");
  await click('[data-key="!"]');
  const draft = await run(
    `document.querySelector("[data-text=draft]").textContent`,
  );
  await click(".compose [data-do=send]");
  await sleep(2200);
  expect(
    "typing on the GEM by hand sends and gets an answer",
    [draft, ...(await run(bubbles))],
    ["Hi!", "What was this for?", "Hi!", "Ha, love it!"],
  );
  const pull = async () => {
    const from = await across(".pull", 0.5);
    await dragMouse(from, { x: from.x - 90, y: from.y });
  };
  await pull();
  expect("a pull from the edge goes home", await run(gemState), [
    true,
    "user",
    "home",
  ]);
  await dragMouse(await across(".tiles", 0.8), await across(".tiles", 0.1));
  expect(
    "dragging the tiles scrolls and opens nothing",
    [
      (await run(`document.querySelector(".tiles").scrollLeft`)) > 300,
      ...(await run(gemState)),
    ],
    [true, true, "user", "home"],
  );
  await click(".tile [data-open=calendar]");
  await sleep(300);
  await click(".days button:nth-child(2)");
  await sleep(300);
  expect(
    "the calendar opens tomorrow",
    await run(
      `[document.querySelector("gem-screen").dataset.view, document.querySelector(".days [aria-current] strong").textContent === String(new Date(Date.now() + 864e5).getDate())]`,
    ),
    ["calendar", true],
  );
  await click(".pull");
  await sleep(300);
  await run(`document.querySelector(".tiles").scrollLeft = 0`);
  await click(".spotify-tile [data-play=toggle]");
  await sleep(1300);
  expect(
    "the Spotify tile plays without opening",
    await run(
      `[document.querySelector("gem-screen").dataset.view, document.querySelector(".spotify-tile [data-play=toggle]").ariaLabel, document.querySelector("[data-text=elapsed]").textContent !== "0:00"]`,
    ),
    ["home", "Pause", true],
  );
  await click(".power");
  const views = [await run(gemState)];
  for (let i = 0; i < 2; i++) {
    await sleep(500);
    await click(".lock .cover");
    views.push(await run(gemState));
  }
  expect(
    "the power button sleeps, a tap wakes, a tap unlocks",
    views.map(([, , view]) => view),
    ["asleep", "lock", "home"],
  );
  const camera = `[
    document.querySelector("gem-screen").dataset.view,
    document.querySelector(".camera .preview p")?.checkVisibility({ visibilityProperty: true }),
    streams.map((stream) => stream.active),
  ]`;
  await click(".power");
  await click(".lock .cover");
  await sleep(500);
  await click(".shortcut");
  await sleep(800);
  const opened = await run(camera);
  await click(".pull");
  await sleep(800);
  expect(
    "the GEM lock screen opens the camera, and closing it stops the stream",
    [opened, await run(camera)],
    [
      ["camera", false, [true]],
      ["home", null, [false]],
    ],
  );
  await run(`(() => {
    hasCamera = false;
    const tiles = document.querySelector(".tiles");
    tiles.scrollLeft = document.querySelector(".camera-tile").offsetLeft - 200;
  })()`);
  await click(".tile [data-open=camera]");
  await sleep(800);
  expect(
    "the GEM camera tile opens an empty state without a camera",
    (await run(camera)).slice(0, 2),
    ["camera", true],
  );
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
