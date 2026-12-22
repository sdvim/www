import {
  isSection,
  sectionTitle,
  toggleHref,
  type Section,
} from "../data/sections";
import { fadeOut } from "./fade";
import { onHover } from "./hover";
import { closeReader, installReader } from "./reader";
import { findInternalLink, isMetered, onLinkIntent } from "./link-intent";

type Place = { page: string; section?: Section };
type Box = { x: number; y: number; width: number };

const BACKDROP_EXIT_MS = 220;
const CLIP_GRACE_MS = 150;
const FIRST_FRAME_TIMEOUT_MS = 450;
const BACKDROP_ENTER_MS = 500;
const BACKDROP_LEAVE_MS = 300;
const SETTLE_MS = 80;
const PIN_PROPERTIES = ["position", "left", "top", "width", "height", "margin"];

const prefers = (query: string) => matchMedia(`(prefers-${query})`).matches;
const allowsMotion = () => prefers("reduced-motion: no-preference");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const settle = (element: Element, opacity: [number, number]) =>
  element
    .animate({ opacity }, { duration: SETTLE_MS, fill: "forwards" })
    .finished.catch(() => {});

const cssAnimationEnds = (name: string) =>
  document
    .getAnimations()
    .filter((a) => (a as CSSAnimation).animationName === name)
    .map((a) => a.finished);

const pageCache = new Map<string, Promise<string>>();
function fetchPage(path: string): Promise<string> {
  let pending = pageCache.get(path);
  if (!pending) {
    pending = fetch(path).then((response) =>
      response.ok ? response.text() : Promise.reject(response.status),
    );
    pageCache.set(path, pending);
  }
  return pending;
}

function parseRoute(path: string): Place {
  const slashIndex = path.lastIndexOf("/");
  const tail = path.slice(slashIndex + 1);
  if (isSection(tail)) {
    return { page: path.slice(0, slashIndex), section: tail };
  }
  return { page: path };
}

let currentPath = location.pathname;
let navigationId = 0;
let cancelActiveTransition = () => {};

function revealHero(root: ParentNode) {
  const hero = root.querySelector<HTMLElement>(".hero");
  const img = hero?.querySelector<HTMLImageElement>(":scope > img");
  if (!hero || !img) return;
  if (img.complete && img.naturalWidth) {
    hero.classList.add("ready");
  } else {
    img.addEventListener("load", () => hero.classList.add("ready"), {
      once: true,
    });
  }
}

function showSection(section?: Section) {
  const visible = document.querySelector<HTMLElement>(
    ".panels > [id]:not(.away)",
  );
  if (visible?.id === section) return;
  for (const control of document.querySelectorAll("a[aria-controls]")) {
    const name = control.getAttribute("aria-controls");
    control.ariaExpanded = String(name === section);
  }
  document.querySelector<HTMLElement>(".panels")!.dataset.from =
    visible?.id ?? "";
  if (visible) void fadeOut(visible, () => (visible.hidden = true));
  if (section) {
    const panel = document.getElementById(section)!;
    panel.hidden = false;
    panel.classList.remove("away");
  }
}

function switchSection({ page, section }: Place) {
  const controls =
    document.querySelectorAll<HTMLAnchorElement>("a[aria-controls]");
  for (const control of controls) {
    const name = control.getAttribute("aria-controls") as Section;
    control.href = toggleHref(page, name, section);
  }
  showSection(section);
  document.title = sectionTitle(
    document.querySelector("h1")!.textContent!,
    section,
  );
}

const shouldPreloadClips = () => allowsMotion() && !isMetered();

function getClipUrl(holder: HTMLElement): string {
  const tier = matchMedia("(width < 56.25em)").matches ? "-sm" : "";
  const theme = prefers("color-scheme: dark") ? "-dark" : "";
  const direction = holder.matches(".hero") ? "-rev" : "";
  const format = navigator.vendor === "Apple Computer, Inc." ? "mp4" : "webm";
  const [path, version] = holder.dataset.clip!.split("?");
  return `${path}${tier}${theme}${direction}.${format}?${version}`;
}

const clipCache = new Map<string, Promise<string>>();
function fetchClip(
  url: string,
  priority: RequestPriority = "auto",
): Promise<string> {
  let pending = clipCache.get(url);
  if (!pending) {
    pending = fetch(url, { priority })
      .then((response) =>
        response.ok ? response.blob() : Promise.reject(response.status),
      )
      .then((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        const warmer = document.createElement("video");
        warmer.muted = true;
        warmer.playsInline = true;
        warmer.src = objectUrl;
        void warmer.play().then(
          () => warmer.pause(),
          () => {},
        );
        return objectUrl;
      });
    clipCache.set(url, pending);
  }
  return pending;
}

function findClipHolder(main: Element, targetPath: string) {
  const selector =
    targetPath === "/"
      ? ".hero[data-clip]"
      : `.grid a[href="${targetPath}"][data-clip]`;
  return main.querySelector<HTMLElement>(selector);
}

async function preloadClips() {
  const selector = matchMedia("(hover: hover)").matches
    ? ".hero[data-clip]"
    : "main [data-clip]";
  for (const holder of document.querySelectorAll<HTMLElement>(selector)) {
    if (!holder.isConnected || !shouldPreloadClips()) return;
    const src = await fetchClip(getClipUrl(holder), "low").catch(() => "");
    const exitVideo = holder.querySelector("video");
    if (src && exitVideo && holder.dataset.fly !== "back") exitVideo.src = src;
  }
}

async function preloadImages(path: string) {
  const html = await fetchPage(path);
  const page = new DOMParser().parseFromString(html, "text/html");
  const main = document.importNode(page.querySelector("main")!, true);
  await Promise.all([...main.querySelectorAll("img")].map((i) => i.decode()));
}

const preloadedPages = new Set<string>();
function preloadPage(path: string) {
  const { page } = parseRoute(path);
  if (page === parseRoute(currentPath).page) return;
  const holder = findClipHolder(document.querySelector("main")!, page);
  if (holder && shouldPreloadClips()) {
    fetchClip(getClipUrl(holder)).catch(() => {});
  }
  if (preloadedPages.has(path)) return;
  preloadedPages.add(path);
  preloadImages(path).catch(() => {});
}

function schedulePreload() {
  const schedule = window.requestIdleCallback ?? setTimeout;
  schedule(() => void preloadClips());
}

async function waitForFirstVideoFrame(
  video: HTMLVideoElement,
  src: string,
): Promise<number> {
  if (video.src !== src) video.src = src;
  video.muted = true;
  try {
    return await Promise.race([
      video
        .play()
        .then(
          () =>
            new Promise<number>((resolve) =>
              video.requestVideoFrameCallback((_, { mediaTime }) =>
                resolve(mediaTime * 1000),
              ),
            ),
        ),
      sleep(FIRST_FRAME_TIMEOUT_MS).then(() => -1),
    ]);
  } catch {
    return -1;
  }
}

function resumeFlightAt(hero: HTMLElement, timeMs: number) {
  for (const animation of hero.getAnimations()) {
    animation.currentTime = timeMs;
    animation.play();
  }
}

function waitForVideoEnd(video: HTMLVideoElement) {
  return new Promise((done) => {
    video.addEventListener("ended", done, { once: true });
    video.addEventListener("error", done, { once: true });
  });
}

function measureArtBox(owner: Element): Box {
  const img = owner.querySelector<HTMLImageElement>(".diagram img")!;
  const rect = img.getBoundingClientRect();
  const intrinsicWidth = img.naturalWidth || Number(img.getAttribute("width"));
  const intrinsicHeight =
    img.naturalHeight || Number(img.getAttribute("height"));
  const fit = Math.min(
    rect.width / intrinsicWidth,
    rect.height / intrinsicHeight,
  );
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
    width: intrinsicWidth * fit,
  };
}

function setFlightTransform(hero: HTMLElement, from: Box, to: Box) {
  const rect = hero.getBoundingClientRect();
  const scale = to.width / from.width;
  const x = to.x - rect.x - scale * (from.x - rect.x);
  const y = to.y - rect.y - scale * (from.y - rect.y);
  hero.style.setProperty("--fly-scale", `${scale}`);
  hero.style.setProperty("--from", `translate(${x}px,${y}px) scale(${scale})`);
}

function pinToRect(element: HTMLElement, rect: DOMRect) {
  const values = [
    "fixed",
    `${rect.x}px`,
    `${rect.y}px`,
    `${rect.width}px`,
    `${rect.height}px`,
    "0",
  ];
  PIN_PROPERTIES.forEach((prop, i) =>
    element.style.setProperty(prop, values[i]!),
  );
}

function clearPin(element: HTMLElement) {
  for (const prop of [...PIN_PROPERTIES, "--from", "--fly-scale"]) {
    element.style.removeProperty(prop);
  }
}

function syncAttributes(target: Element, source: Element) {
  for (const { name } of [...target.attributes]) {
    if (!source.hasAttribute(name)) target.removeAttribute(name);
  }
  for (const { name, value } of source.attributes) {
    target.setAttribute(name, value);
  }
}

function enableNav() {
  document.documentElement.classList.add("has-nav");
  sessionStorage.nav = "1";
}

function syncNav(nav: Element, incoming: Element) {
  syncAttributes(nav.firstElementChild!, incoming.firstElementChild!);
  syncAttributes(nav.lastElementChild!, incoming.lastElementChild!);
  const dock = nav.querySelector("div")!;
  const newDock = incoming.querySelector("div")!;
  if (dock.children.length !== newDock.children.length) {
    dock.replaceWith(document.importNode(newDock, true));
  } else {
    [...dock.children].forEach((link, i) =>
      syncAttributes(link, newDock.children[i]!),
    );
  }
}

function focusHeading() {
  const heading = document.querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

async function changePage(doc: Document, fromPage: string, toPage: string) {
  const oldMain = document.querySelector("main")!;
  // WebKit never paints a <video> created by DOMParser unless imported into the active document.
  const newMain = document.importNode(doc.querySelector("main")!, true);
  const incomingNav = doc.querySelector("nav")!;
  const showNav = incomingNav.querySelector("div a") !== null;
  const nav = document.querySelector("nav")!;
  const newHero = newMain.querySelector<HTMLElement>(".hero");
  const newImage = newHero?.querySelector<HTMLImageElement>(":scope > img");

  const applyDomUpdate = () => {
    if (showNav) enableNav();
    syncNav(nav, incomingNav);
    oldMain.replaceWith(newMain);
    document.title = doc.title;
    scrollTo(0, 0);
    focusHeading();
    revealHero(newMain);
  };

  if (!allowsMotion() || !document.startViewTransition) {
    applyDomUpdate();
    schedulePreload();
    return;
  }

  const departing = oldMain.querySelector<HTMLElement>(
    `.grid a[href="${toPage}"]`,
  );
  const arriving = newMain.querySelector<HTMLElement>(
    `.grid a[href="${fromPage}"]`,
  );
  const oldHero = oldMain.querySelector<HTMLElement>(".hero");
  if (newHero?.dataset.clip && shouldPreloadClips()) {
    fetchClip(getClipUrl(newHero), "low").catch(() => {});
  }
  const holder = findClipHolder(oldMain, toPage);
  const pendingClip = holder && clipCache.get(getClipUrl(holder));

  const decodedImage =
    newImage && Promise.race([newImage.decode().catch(() => {}), sleep(500)]);
  const empty = () => "";
  const clipSrc = pendingClip
    ? await Promise.race([
        pendingClip.catch(empty),
        sleep(CLIP_GRACE_MS).then(empty),
      ])
    : "";
  if (!clipSrc && decodedImage) await decodedImage;
  if (newImage?.naturalWidth) newHero?.classList.add("ready");

  const backdrop = (
    newHero ? newMain : oldMain
  ).querySelector<HTMLImageElement>(".backdrop");
  const canFlyIn = Boolean(
    departing && newHero && (clipSrc || (newImage?.naturalWidth && !backdrop)),
  );
  const canFlyBack = Boolean(arriving && oldHero && (clipSrc || !backdrop));
  const departingBox = canFlyIn ? measureArtBox(departing!) : null;
  const returningBox = canFlyBack ? measureArtBox(oldHero!) : null;
  const returningRect = canFlyBack ? oldHero!.getBoundingClientRect() : null;

  // Keep the dock live at opacity 1 when moving between two project pages.
  const bothHaveDock =
    nav.querySelectorAll("div a").length > 0 &&
    incomingNav.querySelectorAll("div a").length > 0;
  if (bothHaveDock) document.documentElement.dataset.dock = "keep";

  // Exclude departing artwork from the old root snapshot without hiding it before snapshot capture.
  const excludedArt = canFlyIn ? departing : canFlyBack ? oldHero : null;
  if (excludedArt) excludedArt.style.viewTransitionName = "art-out";

  const picked = departing ?? arriving;
  if (picked) {
    const index = [...picked.parentElement!.children].indexOf(picked) + 1;
    document.documentElement.style.setProperty("--picked", `${index}`);
  }

  let backdropAnim: Animation | undefined;
  let land = () => {};
  const flight: {
    hero?: HTMLElement;
    video?: HTMLVideoElement | null;
    layer?: HTMLDivElement;
  } = {};
  let aborted = false;

  const vt = document.startViewTransition(() => {
    if (aborted) return;
    applyDomUpdate();
    if (excludedArt) excludedArt.style.viewTransitionName = "";

    if (canFlyIn && newHero && departingBox) {
      const stage = newHero.parentElement!;
      const heroRect = newHero.getBoundingClientRect();
      const heroBox = measureArtBox(newHero);

      const layer = document.createElement("div");
      layer.className = "flight";
      document.body.append(layer);
      if (backdrop) {
        pinToRect(backdrop, heroRect);
        layer.append(backdrop);
      }
      layer.append(newHero);
      flight.layer = layer;
      pinToRect(newHero, heroRect);
      setFlightTransform(newHero, heroBox, departingBox);
      newHero.dataset.fly = "in";

      flight.hero = newHero;
      flight.video = clipSrc
        ? newHero.querySelector<HTMLVideoElement>("video")
        : null;
      if (flight.video) {
        for (const anim of newHero.getAnimations({ subtree: true })) {
          anim.pause();
        }
      }

      land = () => {
        newHero.dataset.fly = "landed";
        for (const anim of newHero.getAnimations({ subtree: true })) {
          anim.cancel();
        }
        newHero.classList.remove("playing");
        newHero.classList.add("ready");
        for (const art of [backdrop, newHero]) {
          if (!art) continue;
          clearPin(art);
          if (stage.isConnected) stage.append(art);
        }
      };
    } else if (
      canFlyBack &&
      oldHero &&
      returningBox &&
      returningRect &&
      arriving
    ) {
      arriving.style.opacity = "0";
      arriving.style.viewTransitionName = "none";
      const arrivingBox = measureArtBox(arriving);

      const layer = document.createElement("div");
      layer.className = "flight";
      document.body.append(layer);
      if (backdrop) {
        backdrop.style.opacity = "1";
        pinToRect(backdrop, returningRect);
        layer.append(backdrop);
      }
      layer.append(oldHero);
      flight.layer = layer;
      pinToRect(oldHero, returningRect);
      setFlightTransform(oldHero, returningBox, arrivingBox);
      oldHero.dataset.fly = "back";

      flight.hero = oldHero;
      flight.video = clipSrc
        ? oldHero.querySelector<HTMLVideoElement>("video")
        : null;
      if (flight.video) {
        for (const anim of oldHero.getAnimations({ subtree: true })) {
          anim.pause();
        }
      }

      land = () => {
        arriving.style.opacity = "";
        arriving.style.viewTransitionName = "";
      };
    }
  });

  const finish = () => {
    if (cancelActiveTransition !== finish) return;
    cancelActiveTransition = () => {};
    aborted = true;
    delete document.documentElement.dataset.dock;
    const backdropOpacity = backdrop && getComputedStyle(backdrop).opacity;
    backdropAnim?.cancel();
    backdrop?.animate({ opacity: [backdropOpacity!, "0"] }, BACKDROP_EXIT_MS);
    land();
    flight.layer?.remove();
    vt.skipTransition();
    schedulePreload();
  };
  cancelActiveTransition = finish;

  await vt.ready.catch(() => {});
  if (aborted) return;

  if (flight.hero) {
    const waits: Promise<unknown>[] = [];
    const slideBackdrop = (duration: number, direction: PlaybackDirection) => {
      if (aborted) return;
      backdropAnim = backdrop?.animate(
        { opacity: [0, 1], transform: ["translateX(-1.5%)", "none"] },
        { duration, direction, easing: "ease-out", fill: "forwards" },
      );
    };
    if (canFlyIn) {
      Promise.all([backdrop?.decode(), ...cssAnimationEnds("leave")])
        .then(() => slideBackdrop(BACKDROP_ENTER_MS, "normal"))
        .catch(() => {});
    }
    if (flight.video) {
      const startTimeMs = await waitForFirstVideoFrame(flight.video, clipSrc);
      if (aborted) return;
      if (startTimeMs < 0 && backdrop) return finish();
      if (startTimeMs < 0) {
        for (const anim of flight.hero.getAnimations({ subtree: true })) {
          anim.play();
        }
      } else {
        flight.hero.classList.add("playing");
        resumeFlightAt(flight.hero, startTimeMs);
        if (canFlyBack) slideBackdrop(BACKDROP_LEAVE_MS, "reverse");
        waits.push(
          waitForVideoEnd(flight.video).then(() =>
            canFlyIn ? newImage?.decode().catch(() => {}) : undefined,
          ),
        );
      }
    }
    const heroFlights = flight.hero.getAnimations();
    await Promise.allSettled([
      ...waits,
      ...heroFlights.map((anim) => anim.finished),
      ...cssAnimationEnds("enter"),
    ]);
    if (aborted) return;

    if (flight.video && flight.hero.classList.contains("playing")) {
      const still = canFlyIn
        ? newImage!
        : flight.hero.querySelector(":scope > .diagram")!;
      await Promise.all([settle(still, [0, 1]), settle(flight.video, [1, 0])]);
    }
    if (canFlyBack && arriving) {
      await arriving
        .querySelector<HTMLImageElement>(".diagram img")!
        .decode()
        .catch(() => {});
      if (aborted) return;
      arriving.style.opacity = "";
      flight.hero.style.opacity = "0";
      await sleep(SETTLE_MS);
    }
    if (aborted) return;
  } else {
    await vt.finished.catch(() => {});
  }
  finish();
}

async function renderPath(path: string) {
  const ticket = ++navigationId;
  if (path === currentPath) return;
  const from = parseRoute(currentPath);
  const to = parseRoute(path);
  if (from.page === to.page) {
    cancelActiveTransition();
    switchSection(to);
    currentPath = path;
    return;
  }
  let html: string;
  try {
    html = await fetchPage(path);
  } catch {
    location.assign(path);
    return;
  }
  if (ticket !== navigationId) return;
  cancelActiveTransition();
  currentPath = path;
  await changePage(
    new DOMParser().parseFromString(html, "text/html"),
    from.page,
    to.page,
  );
}

function navigate(path: string) {
  history.pushState(null, "", path);
  void renderPath(path);
}

revealHero(document);
addEventListener("load", schedulePreload);
if (document.querySelector("nav div a")) enableNav();

document.addEventListener("click", (event) => {
  const link = findInternalLink(event.target);
  const isModified =
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey;
  if (!link || isModified || link.target || link.download) return;
  if (link.hash && link.pathname === location.pathname) return;
  event.preventDefault();
  if (link.pathname !== location.pathname) navigate(link.pathname);
});

addEventListener("popstate", () => void renderPath(location.pathname));

addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || closeReader()) return;
  const { page, section } = parseRoute(location.pathname);
  if (section) navigate(page);
  else showSection();
});

onLinkIntent(preloadPage);
installReader();
onHover(
  "p [aria-controls]",
  ".panels",
  (link) => showSection(link.getAttribute("aria-controls") as Section),
  () => showSection(parseRoute(currentPath).section),
);
