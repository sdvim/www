import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const port = 4391;
const root = resolve(process.env.RIG_ROOT ?? "dist");
const device = process.env.RIG_DEVICE ?? "booted";
const shots = resolve(process.env.RIG_SHOTS ?? ".");
const timeout = +(process.env.RIG_TIMEOUT ?? 60000);
const mediaDelay = +(process.env.RIG_MEDIA_DELAY ?? 0);
const mediaKbps = +(process.env.RIG_MEDIA_KBPS ?? 0);
const mediaHold = !!process.env.RIG_MEDIA_HOLD;
const [start = "/", ...scenarios] = process.argv.slice(2);
const began = Date.now();
const since = () => `+${Date.now() - began}ms`;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

function client() {
  const params = new URLSearchParams(location.search);
  const name = params.get("rig");
  const errors = [];
  addEventListener("error", (event) => errors.push(String(event.message)));
  addEventListener("unhandledrejection", (event) =>
    errors.push("rejection " + String(event.reason)),
  );
  if (!name) return;
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const post = (path, body) =>
    fetch(path, { method: "POST", body: JSON.stringify(body) });
  const box = (element) => {
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height].map(Math.round);
  };
  const describe = (element) =>
    element
      ? element.localName +
        (element.id ? "#" + element.id : "") +
        ((element.className?.baseVal ?? element.className)
          ? "." +
            String(element.className?.baseVal ?? element.className)
              .trim()
              .replace(/\s+/g, ".")
          : "") +
        (element.getAttribute("href")
          ? `[href=${element.getAttribute("href")}]`
          : "")
      : null;
  const style = (element, properties) => {
    if (!element) return null;
    const computed = getComputedStyle(element);
    return Object.fromEntries(
      properties.map((property) => [
        property,
        computed.getPropertyValue(property),
      ]),
    );
  };
  const t = {
    log: (label, value) => post("/__rig/log", { name, label, value }),
    sleep,
    shot: (label) => post("/__rig/shot", { name, label }),
    hero: () => {
      const hero = document.querySelector(".hero");
      const video = hero?.querySelector(".video");
      const props = [
        "position",
        "overflow",
        "aspect-ratio",
        "opacity",
        "visibility",
        "width",
        "height",
        "transform",
        "translate",
        "animation-name",
        "contain",
      ];
      return {
        path: location.pathname,
        mains: document.querySelectorAll("main").length,
        navs: document.querySelectorAll("nav").length,
        inert: [...document.querySelectorAll("[inert]")].map(describe),
        pinned: [...document.querySelectorAll("[style*=fixed]")].map(describe),
        fly: hero?.dataset.fly ?? null,
        heroBox: box(hero),
        heroStyle: style(hero, props),
        heroInline: hero?.getAttribute("style"),
        videoBox: box(video),
        videoStyle: style(video, props),
        videoSrc: video?.currentSrc || null,
        videoState: video ? [video.readyState, video.currentTime] : null,
        heroImgOpacity: style(hero?.querySelector(":scope > img"), ["opacity"]),
        animations: document
          .getAnimations()
          .map((animation) => [
            describe(animation.effect?.target),
            animation.animationName ?? "waapi",
            animation.playState,
            Math.round(animation.currentTime ?? -1),
          ]),
        errors: errors.slice(),
      };
    },
    frames: (ms) =>
      new Promise((done) => {
        const times = [];
        const step = (now) => {
          times.push(now);
          if (now - times[0] < ms) requestAnimationFrame(step);
          else done(times.slice(1).map((time, i) => time - times[i]));
        };
        requestAnimationFrame(step);
      }),
    centre: (element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x + width / 2, y + height / 2];
    },
    tap: (selector) => {
      const element =
        typeof selector === "string"
          ? document.querySelector(selector)
          : selector;
      const [x, y] = t.centre(element);
      const hit = document.elementFromPoint(x, y) ?? element;
      const init = {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        view: window,
      };
      let touch;
      try {
        touch = new Touch({
          identifier: 1,
          target: hit,
          clientX: x,
          clientY: y,
          pageX: x + scrollX,
          pageY: y + scrollY,
        });
      } catch {}
      for (const type of ["touchstart", "touchend"]) {
        let event;
        try {
          event = new TouchEvent(type, {
            ...init,
            touches: type === "touchstart" && touch ? [touch] : [],
            targetTouches: [],
            changedTouches: touch ? [touch] : [],
          });
        } catch {
          event = new Event(type, init);
        }
        hit.dispatchEvent(event);
      }
      for (const type of ["pointerover", "pointerdown", "pointerup"])
        hit.dispatchEvent(
          new PointerEvent(type, {
            ...init,
            pointerType: "touch",
            isPrimary: true,
          }),
        );
      for (const type of ["mouseover", "mousedown", "mouseup", "click"])
        hit.dispatchEvent(new MouseEvent(type, { ...init, button: 0 }));
      return describe(hit);
    },
    hitTest: (elements) =>
      elements.map((element) => {
        const [x, y] = t.centre(element);
        const hit = document.elementFromPoint(x, y);
        return {
          link: describe(element),
          at: [Math.round(x), Math.round(y)],
          hit: describe(hit),
          ok: !!hit && (hit === element || element.contains(hit)),
        };
      }),
  };
  const scenario = window.rigScenarios?.[name];
  addEventListener("load", async () => {
    await sleep(+(params.get("delay") ?? 1500));
    try {
      if (!scenario) throw new Error("unknown scenario " + name);
      await scenario(t);
    } catch (error) {
      await t.log("scenario error", String(error?.stack ?? error));
    }
    await post("/__rig/done", { name, errors });
  });
}

const scenarioSource = readFileSync(
  process.env.RIG_SCENARIOS ?? new URL("safari-scenarios.js", import.meta.url),
  "utf8",
);
const injected = `<script>${scenarioSource};(${client})()</script>`;

let finished = () => {};
let release = () => {};
let released = Promise.resolve();
if (mediaHold) released = new Promise((resolve) => (release = resolve));

async function send(response, body) {
  if (!mediaKbps) return response.end(body);
  const chunk = 16384;
  for (let at = 0; at < body.length; at += chunk) {
    response.write(body.subarray(at, at + chunk));
    await new Promise((r) => setTimeout(r, (chunk * 8) / mediaKbps));
  }
  response.end();
}
const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://localhost:${port}`);
  if (request.method === "POST") {
    let body = "";
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body || "{}");
    if (url.pathname === "/__rig/log")
      console.log(
        `[${message.name}] ${since()} ${message.label}:`,
        JSON.stringify(message.value, null, 1),
      );
    if (url.pathname === "/__rig/shot") {
      const file = join(shots, `${message.name}-${message.label}.png`);
      await run("xcrun", ["simctl", "io", device, "screenshot", file]);
      console.log(`[${message.name}] shot ${file}`);
    }
    if (url.pathname === "/__rig/release") {
      console.log(`[rig] ${since()} release held media`);
      release();
      released = new Promise((resolve) => (release = resolve));
    }
    if (url.pathname === "/__rig/done") {
      if (message.errors?.length)
        console.log(`[${message.name}] errors`, message.errors);
      finished();
    }
    response.writeHead(204).end();
    return;
  }
  const clean = decodeURIComponent(url.pathname).replace(/\/$/, "") || "/index";
  const file = [clean, `${clean}.html`, `${clean}/index.html`]
    .map((candidate) => join(root, candidate))
    .find(
      (candidate) =>
        candidate.startsWith(root) &&
        existsSync(candidate) &&
        statSync(candidate).isFile(),
    );
  const status = file ? 200 : 404;
  const served = file ?? join(root, "404.html");
  const type = types[extname(served)] ?? "application/octet-stream";
  let body = readFileSync(served);
  if (type.startsWith("text/html"))
    body = body.toString().replace("<head>", `<head>${injected}`);
  response.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
  });
  if (!type.startsWith("video/")) return response.end(body);
  console.log(`[rig] ${since()} media request ${url.pathname}`);
  if (mediaHold) await released;
  await new Promise((r) => setTimeout(r, mediaDelay));
  await send(response, body);
  console.log(`[rig] ${since()} media sent ${url.pathname} ${body.length} B`);
});

await new Promise((listening) => server.listen(port, listening));
console.log(`serving ${root} on http://localhost:${port}`);
for (const scenario of scenarios) {
  const done = new Promise((resolve) => (finished = resolve));
  const separator = start.includes("?") ? "&" : "?";
  await run("xcrun", [
    "simctl",
    "openurl",
    device,
    `http://localhost:${port}${start}${separator}rig=${scenario}`,
  ]);
  const ended = await Promise.race([
    done.then(() => true),
    new Promise((r) => setTimeout(r, timeout, false)),
  ]);
  if (!ended) console.log(`[${scenario}] timed out`);
}
if (scenarios.length) process.exit(0);
