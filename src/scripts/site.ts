import {
  isSection,
  sectionTitle,
  toggleHref,
  type Section,
} from "../data/sections";

type Place = { page: string; section?: Section };
type Box = { x: number; y: number; width: number };

const flightTime = 800;
const neighbourFadeIn = 220;
const neighbourGap = 60;
const clipGrace = 150;
const firstFrameLimit = 300;
const pinProps = ["position", "left", "top", "width", "height", "margin"];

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
let cleanupTransition = () => {};

function revealHero(root: ParentNode) {
  const hero = root.querySelector<HTMLElement>(".hero");
  const img = hero?.querySelector<HTMLImageElement>(":scope > img");
  if (!hero || !img) return;
  if (img.complete && img.naturalWidth) hero.classList.add("ready");
  else
    img.addEventListener("load", () => hero.classList.add("ready"), {
      once: true,
    });
}

function openSection({ page, section }: Place, previous?: Section) {
  const controls =
    document.querySelectorAll<HTMLAnchorElement>("a[aria-controls]");
  for (const control of controls) {
    const name = control.getAttribute("aria-controls") as Section;
    control.href = toggleHref(page, name, section);
    control.ariaExpanded = String(name === section);
    document.getElementById(name)!.hidden = name !== section;
  }
  document.querySelector<HTMLElement>(".panels")!.dataset.from = previous ?? "";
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
    path === "/" ? ".hero[data-clip]" : `.grid a[href="${path}"][data-clip]`,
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

function startFlight(hero: HTMLElement, at: number) {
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

function pinRect(element: HTMLElement, rect: DOMRect) {
  const values = [
    "fixed",
    `${rect.x}px`,
    `${rect.y}px`,
    `${rect.width}px`,
    `${rect.height}px`,
    "0",
  ];
  pinProps.forEach((prop, i) => element.style.setProperty(prop, values[i]!));
}

function unpin(element: HTMLElement) {
  for (const prop of [...pinProps, "--from"])
    element.style.removeProperty(prop);
}

const centre = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [x + width / 2, y + height / 2] as const;
};

function adoptAttributes(target: Element, source: Element) {
  for (const { name } of [...target.attributes])
    if (!source.hasAttribute(name)) target.removeAttribute(name);
  for (const { name, value } of source.attributes)
    target.setAttribute(name, value);
}

function enableNav() {
  document.documentElement.classList.add("has-nav");
  sessionStorage.nav = "1";
}

function adoptNav(nav: Element, incoming: Element) {
  adoptAttributes(nav.firstElementChild!, incoming.firstElementChild!);
  adoptAttributes(nav.lastElementChild!, incoming.lastElementChild!);
  const dock = nav.querySelector("div")!;
  const newDock = incoming.querySelector("div")!;
  if (dock.children.length !== newDock.children.length)
    dock.replaceWith(document.importNode(newDock, true));
  else
    [...dock.children].forEach((link, i) =>
      adoptAttributes(link, newDock.children[i]!),
    );
}

function focusHeading() {
  const heading = document.querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function staggerNeighbours(newMain: Element, arriving: Element) {
  const [x, y] = centre(arriving);
  const distance = (cell: Element) => {
    const [cx, cy] = centre(cell);
    return Math.hypot(cx - x, cy - y);
  };
  const neighbours = [...newMain.querySelectorAll(".grid a")]
    .filter((cell) => cell !== arriving)
    .sort((a, b) => distance(b) - distance(a));
  return neighbours.map((cell, i) => {
    const delay =
      flightTime - neighbourFadeIn - (neighbours.length - 1 - i) * neighbourGap;
    return cell.animate(
      { opacity: [0, 1] },
      { duration: neighbourFadeIn, delay, easing: "ease-in-out", fill: "both" },
    );
  });
}

async function changePage(doc: Document, fromPage: string, toPage: string) {
  const oldMain = document.querySelector("main")!;
  // WebKit never paints a <video> created by DOMParser, even once adopted.
  const newMain = document.importNode(doc.querySelector("main")!, true);
  const incomingNav = doc.querySelector("nav")!;
  const showNav = incomingNav.querySelector("div a") !== null;
  const nav = document.querySelector("nav")!;
  const newHero = newMain.querySelector<HTMLElement>(".hero");
  const newImage = newHero?.querySelector<HTMLImageElement>(":scope > img");

  const swapDom = () => {
    if (showNav) enableNav();
    adoptNav(nav, incomingNav);
    oldMain.replaceWith(newMain);
    document.title = doc.title;
    scrollTo(0, 0);
    focusHeading();
    revealHero(newMain);
  };

  if (!motion() || !document.startViewTransition) {
    swapDom();
    idle();
    return;
  }

  const departing = oldMain.querySelector<HTMLElement>(
    `.grid a[href="${toPage}"]`,
  );
  const arriving = newMain.querySelector<HTMLElement>(
    `.grid a[href="${fromPage}"]`,
  );
  const oldHero = oldMain.querySelector<HTMLElement>(".hero");
  const holder = clipHolder(oldMain, toPage);
  const clip = holder && clips.get(clipUrl(holder));

  const decoded =
    newImage && Promise.race([newImage.decode().catch(() => {}), sleep(500)]);
  const none = () => "";
  const src = clip
    ? await Promise.race([clip.catch(none), sleep(clipGrace).then(none)])
    : "";
  if (!src && decoded) await decoded;
  if (newImage?.naturalWidth) newHero?.classList.add("ready");

  const canFlyIn = Boolean(
    departing && newHero && (src || newImage?.naturalWidth),
  );
  const canFlyBack = Boolean(arriving && oldHero);
  const departingBox = canFlyIn ? artworkBox(departing!) : null;
  const returningBox = canFlyBack ? artworkBox(oldHero!) : null;
  const returningRect = canFlyBack ? oldHero!.getBoundingClientRect() : null;

  // Hide the departing artwork before the old View Transition snapshot so only one copy exists.
  if (canFlyIn) departing!.style.visibility = "hidden";
  if (canFlyBack) oldHero!.style.visibility = "hidden";

  let flightLayer: HTMLDivElement | null = null;
  let neighbourAnims: Animation[] = [];
  let land = () => {};
  const flight: { hero?: HTMLElement; video?: HTMLVideoElement | null } = {};
  let aborted = false;

  const vt = document.startViewTransition(() => {
    if (aborted) return;
    swapDom();

    if (canFlyIn && newHero && departingBox) {
      const stage = newHero.parentElement!;
      const heroRect = newHero.getBoundingClientRect();
      const heroBox = artworkBox(newHero);

      flightLayer = document.createElement("div");
      flightLayer.className = "flight";
      document.body.append(flightLayer);
      flightLayer.append(newHero);
      pinRect(newHero, heroRect);
      aim(newHero, heroBox, departingBox);
      newHero.dataset.fly = "in";
      flight.hero = newHero;
      flight.video = src
        ? newHero.querySelector<HTMLVideoElement>("video")
        : null;
      if (flight.video) {
        for (const anim of newHero.getAnimations({ subtree: true }))
          anim.pause();
      }

      land = () => {
        newHero.dataset.fly = "landed";
        newHero.classList.remove("playing");
        newHero.classList.add("ready");
        unpin(newHero);
        if (stage.isConnected) stage.append(newHero);
      };
    } else if (
      canFlyBack &&
      oldHero &&
      returningBox &&
      returningRect &&
      arriving
    ) {
      arriving.style.visibility = "hidden";
      const arrivingBox = artworkBox(arriving);
      neighbourAnims = staggerNeighbours(newMain, arriving);

      flightLayer = document.createElement("div");
      flightLayer.className = "flight";
      document.body.append(flightLayer);
      oldHero.style.visibility = "";
      flightLayer.append(oldHero);
      pinRect(oldHero, returningRect);
      aim(oldHero, returningBox, arrivingBox);
      oldHero.dataset.fly = "back";
      flight.hero = oldHero;
      flight.video = src
        ? oldHero.querySelector<HTMLVideoElement>("video")
        : null;
      if (flight.video) {
        for (const anim of oldHero.getAnimations({ subtree: true }))
          anim.pause();
      }

      land = () => {
        arriving.style.visibility = "";
      };
    }
  });

  const finish = () => {
    if (cleanupTransition !== finish) return;
    cleanupTransition = () => {};
    aborted = true;
    vt.skipTransition();
    for (const anim of neighbourAnims) anim.cancel();
    land();
    flightLayer?.remove();
    idle();
  };
  cleanupTransition = finish;

  await vt.ready.catch(() => {});
  if (aborted) return;

  if (flight.hero) {
    const waits: Promise<unknown>[] = [];
    if (flight.video) {
      const at = await firstFrame(flight.video, src);
      if (aborted) return;
      if (at < 0) {
        for (const anim of flight.hero.getAnimations({ subtree: true }))
          anim.play();
      } else {
        flight.hero.classList.add("playing");
        startFlight(flight.hero, at);
        waits.push(
          ended(flight.video).then(() =>
            canFlyIn ? newImage?.decode().catch(() => {}) : undefined,
          ),
        );
      }
    }
    const heroFlights = flight.hero.getAnimations();
    await Promise.allSettled([
      ...waits,
      ...heroFlights.map((anim) => anim.finished),
      ...neighbourAnims.map((anim) => anim.finished),
    ]);
  } else {
    await vt.finished.catch(() => {});
  }
  finish();
}

async function show(path: string) {
  const ticket = ++navigation;
  if (path === shown) return;
  const from = locate(shown);
  const to = locate(path);
  if (from.page === to.page) {
    cleanupTransition();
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
  cleanupTransition();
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

revealHero(document);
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
