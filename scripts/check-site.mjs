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
      const handoff = !!document.querySelector("[data-fly] video")?.getAnimations().length;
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
  const tops = `JSON.stringify(["h1", ".intro", "main > dl", ".grid", "nav"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)))`;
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

  const fetched = `[...new Set(performance.getEntriesByType("resource").map((e) => e.name.match(/[\\w-]+-transition|\\/(?:courtyard|essential|google)\\/.*|gem-(?:800|1600)/)?.[0]).filter(Boolean))].sort()`;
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
    (await run(fetched)).map((name) => name.replace(/-(800|1600)$/, "-hero")),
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
        [step.inside <= 600, step.outside <= 1],
        [true, true],
      );
    }
  }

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
    const r = document.querySelector(".reader");
    const box = r.getBoundingClientRect();
    return { open: r.open, modal: r.matches(":modal"), article: r.dataset.article, top: Math.round(r.querySelector(".page").scrollTop), box: [box.left, box.top, innerWidth - box.right, innerHeight - box.bottom].map(Math.round) };
  })()`;
  for (const path of [lookAndTalk, gem]) {
    await view(1470, 800);
    await load(path);
    const slugs = await run(
      `[...document.querySelectorAll("[data-reader]")].map((a) => a.dataset.reader)`,
    );
    for (const slug of slugs) {
      const link = `[data-reader="${slug}"]`;
      await hover(link);
      await sleep(500);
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
          await run(`document.activeElement.closest(".reader") === null`),
        ],
        [true, false, slug, 0, true, true, true, true],
      );
      const broken = await run(`(async () => {
        const images = [...document.querySelectorAll(".page img")];
        images.forEach((image) => (image.loading = "eager"));
        await Promise.all(images.map((image) => image.decode().catch(() => {})));
        const clips = await Promise.all([...document.querySelectorAll(".page video")].map(async (v) => [v.src, (await fetch(v.src)).headers.get("content-type")]));
        return [...images.filter((i) => !i.naturalWidth).map((i) => i.src), ...clips.filter(([, type]) => type !== "video/mp4").map(([src]) => src)];
      })()`);
      expect(`${slug} media loads`, broken, []);
    }
    await hover(".page");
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
    await hover("[data-reader]");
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
    await click("[data-reader]");
    await sleep(500);
    const popup = await run(reader);
    expect(
      `${path} reader fills the phone on tap`,
      [popup.open, popup.modal, popup.box, await run("location.pathname")],
      [true, true, [6, 6, 6, 6], path],
    );
    await click(".reader button");
    await sleep(400);
    expect(
      `${path} reader closes on its button`,
      (await run(reader)).open,
      false,
    );
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  }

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
  await hover('[data-reader="/press/gem-the-verge"]');
  await sleep(600);
  const playing = `!document.querySelector(".page video").paused`;
  const clip = [await run(playing)];
  await run(
    `document.querySelector(".page video").scrollIntoView({ block: "center" })`,
  );
  await sleep(700);
  clip.push(await run(playing));
  await run(`document.querySelector(".page").scrollTop = 0`);
  await sleep(300);
  clip.push(await run(playing));
  expect("reader video plays only in view", clip, [false, true, false]);
  await hover("h1");
  const fade = await run(`(async () => {
    const reader = document.querySelector(".reader");
    while (!reader.matches(".away")) await new Promise(requestAnimationFrame);
    await new Promise((done) => setTimeout(done, 60));
    const { opacity, display } = getComputedStyle(reader);
    await new Promise((done) => setTimeout(done, 300));
    return [opacity > 0 && opacity < 1, display, getComputedStyle(reader).display];
  })()`);
  expect("reader fades out", fade, [true, "flex", "none"]);
  await hover("[data-reader]");
  await sleep(500);
  await hover("h1");
  await run(`(async () => {
    const reader = document.querySelector(".reader");
    while (!reader.matches(".away")) await new Promise(requestAnimationFrame);
    document.querySelector("[data-reader]").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await new Promise((done) => setTimeout(done, 700));
  })()`);
  expect(
    "returning to the link mid-fade keeps the reader open",
    await run(
      `[document.querySelector(".reader").open, getComputedStyle(document.querySelector(".reader")).opacity]`,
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
        const reader = document.querySelector(".reader");
        while (!(reader.open && reader.dataset.article === "/press/${slug}")) await new Promise(requestAnimationFrame);
        const { bottom } = reader.getBoundingClientRect();
        const images = [...reader.querySelectorAll(".page img")].filter((img) => img.getBoundingClientRect().top < bottom);
        const loaded = images.map((img) => img.complete && img.naturalWidth > 0);
        const opacity = +getComputedStyle(reader).opacity;
        await new Promise((done) => setTimeout(done, 400));
        return [loaded.length > 0 && loaded.every(Boolean), opacity < 1, getComputedStyle(reader).opacity];
      })(); 0`);
      const link = `[data-reader="/press/${slug}"]`;
      await (width < 900 ? click(link) : hover(link));
      expect(
        `${slug} fades in with its images loaded at ${width}px`,
        await run("window.entry"),
        [true, true, "1"],
      );
      if (width < 900) await click(".reader button");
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
  await send("Emulation.setEmulatedMedia", { features: [] });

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
