import {
  isSection,
  sectionTitle,
  toggleHref,
  type Section,
} from "../data/sections";

type Place = { page: string; section?: Section };
type Box = { x: number; y: number; width: number };

const flightTime = 800;
const textFade = 400;
const neighbourFadeOut = 250;
const neighbourFadeIn = 220;
const neighbourGap = 60;
const clipGrace = 150;
const firstFrameLimit = 300;

const prefers = (query: string) => matchMedia(`(prefers-${query})`).matches;
const motion = () => prefers("reduced-motion: no-preference");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const pages = new Map<string, Promise<string>>();
const fetchPage = (path: string) => {
  const page =
    pages.get(path) ??
    fetch(path).then((response) =>
      response.ok ? response.text() : Promise.reject(response.status),
    );
  pages.set(path, page);
  return page;
};

function locate(path: string): Place {
  const cut = path.lastIndexOf("/");
  const last = path.slice(cut + 1);
  return isSection(last)
    ? { page: path.slice(0, cut), section: last }
    : { page: path };
}

let shown = location.pathname;
let navigation = 0;
let finishTransition = () => {};

function openSection({ page, section }: Place, previous?: Section) {
  const controls =
    document.querySelectorAll<HTMLAnchorElement>("a[aria-controls]");
  for (const control of controls) {
    const name = control.getAttribute("aria-controls") as Section;
    control.href = toggleHref(page, name, section);
    control.ariaExpanded = String(name === section);
    document.getElementById(name)!.hidden = name !== section;
  }
  document.querySelector<HTMLElement>(".o")!.dataset.from = previous ?? "";
  document.title = sectionTitle(
    document.querySelector("h1")!.textContent!,
    section,
  );
}

const { connection } = navigator as Navigator & {
  connection?: { saveData: boolean; effectiveType: string };
};
const speculate = () =>
  motion() &&
  !connection?.saveData &&
  !connection?.effectiveType.endsWith("2g");

const clipUrl = (holder: HTMLElement): string =>
  JSON.parse(holder.dataset.clip!)[
    prefers("color-scheme: dark") ? "dark" : "light"
  ][navigator.vendor === "Apple Computer, Inc." ? "mp4" : "webm"];

const clips = new Map<string, Promise<string>>();
const fetchClip = (url: string) => {
  const clip =
    clips.get(url) ??
    fetch(url, { priority: "low" })
      .then((response) =>
        response.ok ? response.blob() : Promise.reject(response.status),
      )
      .then((blob) => {
        const src = URL.createObjectURL(blob);
        const warm = document.createElement("video");
        warm.muted = true;
        warm.playsInline = true;
        warm.src = src;
        void warm.play().then(
          () => warm.pause(),
          () => {},
        );
        return src;
      });
  clips.set(url, clip);
  return clip;
};

const clipHolder = (main: Element, path: string) =>
  main.querySelector<HTMLElement>(
    path === "/" ? ".h[data-clip]" : `.g a[href="${path}"][data-clip]`,
  );

async function preloadClips() {
  for (const holder of document.querySelectorAll<HTMLElement>(
    "main [data-clip]",
  ))
    if (speculate()) await fetchClip(clipUrl(holder)).catch(() => {});
}

const idle = () =>
  (window.requestIdleCallback ?? setTimeout)(() => void preloadClips());

function firstFrame(video: HTMLVideoElement, src: string) {
  video.src = src;
  video.muted = true;
  return Promise.race([
    video
      .play()
      .then(
        () =>
          new Promise<number>((shown) =>
            video.requestVideoFrameCallback((_, { mediaTime }) =>
              shown(mediaTime * 1000),
            ),
          ),
      ),
    sleep(firstFrameLimit).then(() => -1),
  ]).catch(() => -1);
}

function takeOff(hero: HTMLElement, at: number) {
  for (const animation of hero.getAnimations()) {
    animation.currentTime = at;
    animation.play();
  }
}

const ended = (video: HTMLVideoElement) =>
  new Promise((done) => {
    video.addEventListener("ended", done, { once: true });
    video.addEventListener("error", done, { once: true });
  });

function artworkBox(owner: Element): Box {
  const svg = owner.querySelector("svg")!;
  const rect = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const fit = Math.min(rect.width / view.width, rect.height / view.height);
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
    width: view.width * fit,
  };
}

function aim(hero: HTMLElement, from: Box, to: Box) {
  const rect = hero.getBoundingClientRect();
  const scale = to.width / from.width;
  const x = to.x - rect.x - scale * (from.x - rect.x);
  const y = to.y - rect.y - scale * (from.y - rect.y);
  hero.style.setProperty("--from", `translate(${x}px,${y}px) scale(${scale})`);
}

const pinning = ["position", "left", "top", "width", "height", "margin"];

function pin(elements: HTMLElement[]) {
  const places = elements.map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return ["fixed", `${x}px`, `${y}px`, `${width}px`, `${height}px`, "0"];
  });
  elements.forEach((element, i) =>
    pinning.forEach((property, j) =>
      element.style.setProperty(property, places[i]![j]!),
    ),
  );
}

const fade = (
  element: Element,
  opacity: number[],
  duration: number,
  delay = 0,
) =>
  element.animate(
    { opacity },
    { duration, delay, easing: "ease-in-out", fill: "both" },
  );

const text = (main: Element) =>
  [...main.children].filter((child) => !child.classList.contains("m"));

const centre = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [x + width / 2, y + height / 2] as const;
};

function adoptAttributes(link: Element, source: Element) {
  for (const { name } of [...link.attributes])
    if (!source.hasAttribute(name)) link.removeAttribute(name);
  for (const { name, value } of source.attributes)
    link.setAttribute(name, value);
}

function enableNav() {
  document.documentElement.classList.add("n");
  sessionStorage.nav = "1";
}

function adoptNav(nav: Element, incoming: Element) {
  adoptAttributes(nav.firstElementChild!, incoming.firstElementChild!);
  adoptAttributes(nav.lastElementChild!, incoming.lastElementChild!);
  const dock = nav.querySelector("div")!;
  const newDock = incoming.querySelector("div")!;
  if (dock.children.length !== newDock.children.length) return [dock, newDock];
  [...dock.children].forEach((link, i) =>
    adoptAttributes(link, newDock.children[i]!),
  );
  return [];
}

function focusHeading() {
  const heading = document.querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

async function changePage(doc: Document, fromPage: string, toPage: string) {
  const oldMain = document.querySelector("main")!;
  // WebKit never paints a <video> created by DOMParser, even once adopted.
  const newMain = document.importNode(doc.querySelector("main")!, true);
  const [dock, newDock] = adoptNav(
    document.querySelector("nav")!,
    doc.querySelector("nav")!,
  );
  const enable = doc.querySelector("nav div a") !== null;
  document.title = doc.title;

  if (!motion()) {
    if (enable) enableNav();
    oldMain.replaceWith(newMain);
    dock?.replaceWith(newDock!);
    scrollTo(0, 0);
    focusHeading();
    return;
  }

  const departing = oldMain.querySelector<HTMLElement>(
    `.g a[href="${toPage}"]`,
  );
  const arriving = newMain.querySelector<HTMLElement>(
    `.g a[href="${fromPage}"]`,
  );
  const oldHero = oldMain.querySelector<HTMLElement>(".h");
  const newHero = newMain.querySelector<HTMLElement>(".h");
  const returning = arriving ? oldHero : null;
  const departingBox = departing && artworkBox(departing);
  const returningBox = returning && artworkBox(returning);
  const holder = clipHolder(oldMain, toPage);
  const clip = holder && clips.get(clipUrl(holder));

  pin(returning ? [returning, oldMain] : [oldMain]);
  oldMain.inert = true;
  oldMain.before(newMain);
  newMain.style.visibility = "hidden";
  scrollTo(0, 0);

  const animations: Animation[] = [];
  const waits: Promise<unknown>[] = [];
  let land = () => {};
  const finish = () => {
    if (finishTransition !== finish) return;
    finishTransition = () => {};
    for (const animation of animations) animation.cancel();
    oldMain.remove();
    if (dock?.isConnected) dock.replaceWith(newDock!);
    newMain.style.visibility = "";
    land();
    idle();
  };
  finishTransition = finish;

  if (departing || arriving)
    for (const part of text(oldMain))
      animations.push(fade(part, [1, 0], textFade));
  if (departing)
    for (const cell of oldMain.querySelectorAll(".g a"))
      if (cell !== departing)
        animations.push(fade(cell, [1, 0], neighbourFadeOut));

  const image = newHero?.querySelector("img");
  const decoded =
    departing &&
    image &&
    Promise.race([image.decode().catch(() => {}), sleep(500)]);
  const none = () => "";
  const src = clip
    ? await Promise.race([clip.catch(none), sleep(clipGrace).then(none)])
    : "";
  if (!src && decoded) await decoded;
  if (finishTransition !== finish) return;
  const video = src
    ? (departing ? newHero : returning)?.querySelector("video")
    : undefined;
  const arrivingHero =
    departing && (video || image?.naturalWidth) ? newHero : null;

  newMain.style.visibility = "";
  focusHeading();
  if (enable) enableNav();
  if (newDock?.children.length) {
    dock!.replaceWith(newDock);
    animations.push(fade(newDock, [0, 1], textFade));
  } else if (dock) animations.push(fade(dock, [1, 0], textFade));

  if (arrivingHero && departing && departingBox) {
    const hero = arrivingHero;
    pin([hero]);
    aim(hero, artworkBox(hero), departingBox);
    hero.dataset.fly = "in";
    departing.style.visibility = "hidden";
    land = () => {
      hero.dataset.fly = "landed";
      hero.classList.replace("V", "l");
      for (const property of [...pinning, "--from"])
        hero.style.removeProperty(property);
    };
    for (const part of text(newMain))
      animations.push(fade(part, [0, 1], textFade));
    if (video) {
      for (const animation of hero.getAnimations({ subtree: true }))
        animation.pause();
      const at = await firstFrame(video, src);
      if (finishTransition !== finish) return;
      if (at < 0)
        for (const animation of hero.getAnimations({ subtree: true }))
          animation.play();
      else {
        hero.classList.add("V");
        takeOff(hero, at);
        waits.push(ended(video).then(() => image!.decode().catch(() => {})));
      }
    }
  } else if (returning && returningBox && arriving) {
    arriving.style.visibility = "hidden";
    aim(returning, returningBox, artworkBox(arriving));
    land = () => {
      arriving.style.visibility = "";
    };
    const [x, y] = centre(arriving);
    const distance = (cell: Element) => {
      const [cx, cy] = centre(cell);
      return Math.hypot(cx - x, cy - y);
    };
    const neighbours = [...newMain.querySelectorAll(".g a")]
      .filter((cell) => cell !== arriving)
      .sort((a, b) => distance(b) - distance(a));
    neighbours.forEach((cell, i) => {
      const delay =
        flightTime -
        neighbourFadeIn -
        (neighbours.length - 1 - i) * neighbourGap;
      animations.push(fade(cell, [0, 1], neighbourFadeIn, delay));
    });
    for (const part of text(newMain))
      animations.push(fade(part, [0, 1], textFade));
    const at = video ? await firstFrame(video, src) : -1;
    if (finishTransition !== finish) return;
    returning.dataset.fly = "back";
    if (at >= 0) {
      returning.classList.add("V");
      takeOff(returning, at);
      waits.push(ended(video!));
    }
  } else {
    animations.push(fade(oldMain, [1, 0], textFade));
    animations.push(fade(newMain, [0, 1], textFade));
    const sameArtwork = arriving ?? (departing && newHero);
    if (sameArtwork)
      animations.push(fade(sameArtwork, [0, 1], textFade, textFade));
  }

  const flights = (arrivingHero ?? returning)?.getAnimations() ?? [];
  await Promise.allSettled([
    ...waits,
    ...[...animations, ...flights].map((animation) => animation.finished),
  ]);
  finish();
}

async function show(path: string) {
  const ticket = ++navigation;
  if (path === shown) return;
  const from = locate(shown);
  const to = locate(path);
  if (from.page === to.page) {
    finishTransition();
    openSection(to, from.section);
    shown = path;
    return;
  }
  let html: string;
  try {
    html = await fetchPage(path);
  } catch {
    location.assign(path);
    return;
  }
  if (ticket !== navigation) return;
  finishTransition();
  shown = path;
  await changePage(
    new DOMParser().parseFromString(html, "text/html"),
    from.page,
    to.page,
  );
}

function navigate(path: string) {
  history.pushState(null, "", path);
  void show(path);
}

const sameOriginLink = (target: EventTarget | null) => {
  const link = (target as Element | null)?.closest?.<HTMLAnchorElement>(
    "a[href]",
  );
  return link?.origin === location.origin ? link : undefined;
};

addEventListener("load", idle);
if (document.querySelector("nav div a")) enableNav();

document.addEventListener("click", (event) => {
  const link = sameOriginLink(event.target);
  const modified =
    event.button || event.metaKey || event.ctrlKey || event.shiftKey;
  if (!link || modified || event.altKey || link.target || link.download) return;
  if (link.hash && link.pathname === location.pathname) return;
  event.preventDefault();
  if (link.pathname !== location.pathname) navigate(link.pathname);
});

addEventListener("popstate", () => void show(location.pathname));

addEventListener("keydown", (event) => {
  const { page, section } = locate(location.pathname);
  if (event.key === "Escape" && section) navigate(page);
});

for (const type of ["pointerover", "touchstart", "focusin"])
  addEventListener(
    type,
    (event) => {
      const link = sameOriginLink(event.target);
      if (!link || locate(link.pathname).page === locate(shown).page) return;
      fetchPage(link.pathname).catch(() => {});
      const holder = clipHolder(document.querySelector("main")!, link.pathname);
      if (holder && matchMedia("(hover: hover)").matches && speculate())
        fetchClip(clipUrl(holder)).catch(() => {});
    },
    { passive: true },
  );
