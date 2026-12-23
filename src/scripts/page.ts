import { planFlight, type Flight } from "./flight";
import { flipLight, matchLight } from "./light";
import { allowsMotion, sleep } from "./motion";
import { decodeImages, preloadClip, schedulePreload } from "./preload";

const PAGE_TAGS =
  'link[rel="canonical"], meta[name="description"], meta[property], meta[media]';
const DECODE_TIMEOUT_MS = 500;

export let cutTransition: () => void = () => {};

export function revealHero(root: ParentNode) {
  const hero = root.querySelector<HTMLElement>(".hero");
  const img = hero?.querySelector<HTMLImageElement>(".render img");
  if (!hero || !img) return;
  if (img.complete && img.naturalWidth) {
    hero.classList.add("ready");
  } else {
    img.addEventListener("load", () => hero.classList.add("ready"), {
      once: true,
    });
  }
}

export function enableNav() {
  document.documentElement.classList.add("has-nav");
  sessionStorage.nav = "1";
}

function syncAttributes(target: Element, source: Element) {
  for (const { name } of [...target.attributes]) {
    if (!source.hasAttribute(name)) target.removeAttribute(name);
  }
  for (const { name, value } of source.attributes) {
    target.setAttribute(name, value);
  }
}

function syncNav(incoming: Element) {
  const nav = document.querySelector("nav")!;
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

function syncHead(doc: Document) {
  document.title = doc.title;
  document.querySelectorAll(PAGE_TAGS).forEach((tag) => tag.remove());
  document.head.append(...doc.querySelectorAll(PAGE_TAGS));
}

function focusHeading() {
  const heading = document.querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

const hasDock = (doc: Document) => doc.querySelector("nav div a") !== null;

function swapPage(doc: Document, oldMain: Element, newMain: Element) {
  if (hasDock(doc)) enableNav();
  syncNav(doc.querySelector("nav")!);
  oldMain.replaceWith(newMain);
  syncHead(doc);
  scrollTo(0, 0);
  focusHeading();
  revealHero(newMain);
}

function startWaveAt(main: Element, page: string) {
  const cell = main.querySelector(`.grid a[href="${page}"]`);
  if (!cell) return;
  const index = [...cell.parentElement!.children].indexOf(cell) + 1;
  document.documentElement.style.setProperty("--picked", `${index}`);
}

export async function changePage(
  doc: Document,
  fromPage: string,
  toPage: string,
) {
  matchLight(doc);
  const oldMain = document.querySelector("main")!;
  // WebKit never paints a <video> created by DOMParser unless imported into the active document.
  const newMain = document.importNode(doc.querySelector("main")!, true);
  if (!allowsMotion() || !document.startViewTransition) {
    swapPage(doc, oldMain, newMain);
    schedulePreload();
    return;
  }

  const wayBack = newMain.querySelector<HTMLElement>(".hero[data-clip]");
  if (wayBack) preloadClip(wayBack, "low");
  let isOver = false;
  cutTransition = () => (isOver = true);
  const flight = await planFlight(oldMain, newMain, fromPage, toPage);
  if (isOver) return;
  flight?.oldArt.classList.add("art-out");

  if (hasDock(document) && hasDock(doc)) {
    document.documentElement.dataset.dock = "keep";
  }
  startWaveAt(oldMain, toPage);
  startWaveAt(newMain, fromPage);

  let airborne = undefined as Flight | undefined;
  const transition = document.startViewTransition(() => {
    if (isOver) return;
    swapPage(doc, oldMain, newMain);
    flight?.takeOff();
    airborne = flight;
  });
  const finish = () => {
    if (isOver) return;
    isOver = true;
    delete document.documentElement.dataset.dock;
    airborne?.land();
    transition.skipTransition();
    schedulePreload();
  };
  cutTransition = finish;

  await transition.ready.catch(() => {});
  if (isOver) return;
  await (airborne ? airborne.fly() : transition.finished.catch(() => {}));
  finish();
}

export async function switchLight() {
  cutTransition();
  if (!allowsMotion() || !document.startViewTransition) {
    flipLight();
    schedulePreload();
    return;
  }

  let isOver = false;
  document.documentElement.dataset.dock = "keep";
  const transition = document.startViewTransition(async () => {
    flipLight();
    await Promise.race([decodeImages(document), sleep(DECODE_TIMEOUT_MS)]);
  });
  const finish = () => {
    if (isOver) return;
    isOver = true;
    delete document.documentElement.dataset.dock;
    transition.skipTransition();
    schedulePreload();
  };
  cutTransition = finish;
  await transition.finished.catch(() => {});
  finish();
}
