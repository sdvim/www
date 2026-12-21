import {
  isSection,
  sectionTitle,
  toggleHref,
  type Section,
} from "../data/sections";

type Place = { page: string; section?: Section };
type Sheet = { src: string; dark: string; cell: number };
type Box = { x: number; y: number; width: number };

const flightTime = 800;
const textFade = 400;
const neighbourFadeOut = 250;
const neighbourFadeIn = 220;
const neighbourGap = 60;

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

function pickSheet(main: Element) {
  const sprite = main.querySelector<HTMLImageElement>(".u img");
  if (!sprite || !motion()) return;
  const frame = sprite.parentElement!;
  const sheets: Sheet[] = JSON.parse(frame.dataset.sheets!);
  const needed = frame.offsetWidth * devicePixelRatio * 0.6;
  const sheet = sheets.find(({ cell }) => cell >= needed) ?? sheets.at(-1)!;
  sprite.src = prefers("color-scheme: dark") ? sheet.dark : sheet.src;
}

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

function adoptAttributes(nav: Element, incoming: Element) {
  const links = nav.querySelectorAll("a");
  incoming.querySelectorAll("a").forEach((source, i) => {
    const link = links[i]!;
    for (const { name } of [...link.attributes])
      if (!source.hasAttribute(name)) link.removeAttribute(name);
    for (const { name, value } of source.attributes)
      link.setAttribute(name, value);
  });
}

function focusHeading() {
  const heading = document.querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

async function changePage(doc: Document, fromPage: string, toPage: string) {
  const oldMain = document.querySelector("main")!;
  const newMain = doc.querySelector("main")!;
  const oldNav = document.querySelector("nav");
  const newNav = doc.querySelector("nav");
  document.title = doc.title;

  if (!motion()) {
    oldMain.replaceWith(newMain);
    if (oldNav && newNav) adoptAttributes(oldNav, newNav);
    else oldNav?.remove();
    if (newNav && !oldNav) newMain.after(newNav);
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
  const oldSprite = oldHero?.querySelector<HTMLImageElement>(".u img");
  const returning =
    arriving && (!oldSprite || oldSprite.naturalWidth) ? oldHero : null;
  const departingBox = departing && artworkBox(departing);
  const returningBox = returning && artworkBox(returning);

  const outgoing: HTMLElement[] = [oldMain];
  const incoming: HTMLElement[] = [newMain];
  if (oldNav && !newNav) outgoing.push(oldNav);
  pin(returning ? [returning, ...outgoing] : outgoing);
  for (const element of outgoing) element.inert = true;
  oldMain.before(newMain);
  if (oldNav && newNav) adoptAttributes(oldNav, newNav);
  else if (newNav) {
    newMain.after(newNav);
    incoming.push(newNav);
  }
  for (const element of incoming) element.style.visibility = "hidden";
  scrollTo(0, 0);
  pickSheet(newMain);

  const animations: Animation[] = [];
  let land = () => {};
  const finish = () => {
    if (finishTransition !== finish) return;
    finishTransition = () => {};
    for (const animation of animations) animation.cancel();
    for (const element of outgoing) element.remove();
    for (const element of incoming) element.style.visibility = "";
    land();
  };
  finishTransition = finish;

  let arrivingHero: HTMLElement | undefined;
  if (departing && newHero) {
    const image = newHero.querySelector<HTMLImageElement>(".u img, img")!;
    await Promise.race([image.decode().catch(() => {}), sleep(500)]);
    if (finishTransition !== finish) return;
    if (image.naturalWidth) arrivingHero = newHero;
  }

  for (const element of incoming) element.style.visibility = "";
  focusHeading();

  if (arrivingHero && departing && departingBox) {
    const hero = arrivingHero;
    departing.style.visibility = "hidden";
    pin([hero]);
    aim(hero, artworkBox(hero), departingBox);
    hero.dataset.fly = "in";
    land = () => {
      hero.dataset.fly = "landed";
      for (const property of [...pinning, "--from"])
        hero.style.removeProperty(property);
    };
    for (const cell of oldMain.querySelectorAll(".g a"))
      if (cell !== departing)
        animations.push(fade(cell, [1, 0], neighbourFadeOut));
    for (const part of text(oldMain))
      animations.push(fade(part, [1, 0], textFade));
    for (const part of [...text(newMain), ...incoming.slice(1)])
      animations.push(fade(part, [0, 1], textFade));
  } else if (returning && returningBox && arriving) {
    arriving.style.visibility = "hidden";
    aim(returning, returningBox, artworkBox(arriving));
    returning.dataset.fly = "back";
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
    for (const part of [...text(oldMain), ...outgoing.slice(1)])
      animations.push(fade(part, [1, 0], textFade));
    for (const part of text(newMain))
      animations.push(fade(part, [0, 1], textFade));
  } else {
    for (const element of outgoing)
      animations.push(fade(element, [1, 0], textFade));
    for (const element of incoming)
      animations.push(fade(element, [0, 1], textFade));
    const sameArtwork = arriving ?? (departing && newHero);
    if (sameArtwork)
      animations.push(fade(sameArtwork, [0, 1], textFade, textFade));
  }

  const flights = (arrivingHero ?? returning)?.getAnimations() ?? [];
  await Promise.allSettled(
    [...animations, ...flights].map((animation) => animation.finished),
  );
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

pickSheet(document.querySelector("main")!);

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
      if (link && locate(link.pathname).page !== locate(shown).page)
        fetchPage(link.pathname).catch(() => {});
    },
    { passive: true },
  );
