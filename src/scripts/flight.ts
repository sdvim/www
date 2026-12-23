import { findClipHolder, findRequestedClip } from "./preload";
import { animationsEnd, sleep } from "./motion";

export type Flight = {
  oldArt: Element;
  takeOff: () => void;
  fly: () => Promise<void>;
  land: () => void;
};

type Box = { x: number; y: number; width: number };

const CLIP_GRACE_MS = 150;
const DECODE_TIMEOUT_MS = 500;
const FIRST_FRAME_TIMEOUT_MS = 450;
const REPAINT_MS = 80;

const cssAnimationEnds = (name: string) =>
  document
    .getAnimations()
    .filter((a) => (a as CSSAnimation).animationName === name)
    .map((a) => a.finished);

// Browsers paint a resting image on whole device pixels, but not a transformed one.
const snapEdges = (centre: number, size: number) =>
  [centre - size / 2, centre + size / 2].map(
    (edge) => Math.round(edge * devicePixelRatio) / devicePixelRatio,
  ) as [number, number];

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
  const [left, right] = snapEdges(
    rect.x + rect.width / 2,
    intrinsicWidth * fit,
  );
  const [top, bottom] = snapEdges(
    rect.y + rect.height / 2,
    intrinsicHeight * fit,
  );
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    width: right - left,
  };
}

function createLayer() {
  const layer = document.createElement("div");
  layer.className = "flight";
  return layer;
}

function liftStage(
  layer: HTMLElement,
  hero: HTMLElement,
  rect: DOMRect,
  cellArt: Box,
) {
  layer.style.cssText = `--left:${rect.x}px;--top:${rect.y}px;--width:${rect.width}px;--height:${rect.height}px`;
  layer.append(...hero.parentElement!.children);
  document.body.append(layer);
  const heroArt = measureArtBox(hero);
  const scale = cellArt.width / heroArt.width;
  const x = cellArt.x - rect.x - scale * (heroArt.x - rect.x);
  const y = cellArt.y - rect.y - scale * (heroArt.y - rect.y);
  layer.style.setProperty("--fly-scale", `${scale}`);
  layer.style.setProperty("--from", `translate(${x}px,${y}px) scale(${scale})`);
}

function pauseFlight(hero: HTMLElement) {
  for (const animation of hero.getAnimations({ subtree: true })) {
    animation.pause();
  }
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

function waitForVideoEnd(video: HTMLVideoElement) {
  return new Promise((done) => {
    video.addEventListener("ended", done, { once: true });
    video.addEventListener("error", done, { once: true });
  });
}

async function cruise(
  layer: HTMLElement,
  hero: HTMLElement,
  clip: string,
  still: HTMLImageElement,
): Promise<boolean> {
  const waits: Promise<unknown>[] = [];
  if (clip) {
    const video = hero.querySelector<HTMLVideoElement>(".video")!;
    const startMs = await waitForFirstVideoFrame(video, clip);
    if (!layer.isConnected) return false;
    if (startMs >= 0) {
      hero.classList.add("playing");
      for (const flying of hero.getAnimations()) flying.currentTime = startMs;
      waits.push(waitForVideoEnd(video).then(() => still.decode()));
    } else if (layer.querySelector(".backdrop")) return false;
    for (const animation of hero.getAnimations({ subtree: true })) {
      animation.play();
    }
  }
  await Promise.allSettled([
    ...waits,
    ...hero.getAnimations().map(({ finished }) => finished),
    ...cssAnimationEnds("enter"),
  ]);
  if (!layer.isConnected) return false;
  if (hero.matches(".playing")) {
    hero.classList.add("settling");
    await animationsEnd(hero);
  }
  return layer.isConnected;
}

function planFlyIn(cell: Element, hero: HTMLElement, clip: string): Flight {
  const cellArt = measureArtBox(cell);
  const layer = createLayer();
  const stage = hero.parentElement!;
  const backdrop = stage.querySelector<HTMLElement>(".backdrop");
  const image = hero.querySelector<HTMLImageElement>(".render img")!;
  return {
    oldArt: cell,
    takeOff() {
      liftStage(layer, hero, hero.getBoundingClientRect(), cellArt);
      hero.dataset.fly = "in";
      if (clip) pauseFlight(hero);
    },
    async fly() {
      Promise.all([
        backdrop?.querySelector("img")!.decode(),
        ...cssAnimationEnds("leave"),
      ]).then(
        () => layer.classList.add("lit"),
        () => {},
      );
      await cruise(layer, hero, clip, image);
    },
    land() {
      backdrop?.style.setProperty(
        "--shown",
        getComputedStyle(backdrop).opacity,
      );
      hero.dataset.fly = "landed";
      hero.classList.remove("playing", "settling");
      hero.classList.add("ready");
      stage.append(...layer.children);
      layer.remove();
    },
  };
}

function planFlyBack(
  hero: HTMLElement,
  cell: HTMLElement,
  clip: string,
): Flight {
  const rect = hero.getBoundingClientRect();
  rect.x = Math.round(rect.x);
  rect.y = Math.round(rect.y);
  const layer = createLayer();
  const diagram = hero.querySelector<HTMLImageElement>(".diagram img")!;
  cell.dataset.arriving = "";
  return {
    oldArt: hero,
    takeOff() {
      liftStage(layer, hero, rect, measureArtBox(cell));
      hero.dataset.fly = "back";
      if (clip) pauseFlight(hero);
    },
    async fly() {
      if (!(await cruise(layer, hero, clip, diagram))) return;
      await cell
        .querySelector("img")!
        .decode()
        .catch(() => {});
      if (!layer.isConnected) return;
      delete cell.dataset.arriving;
      hero.dataset.fly = "landed";
      await sleep(REPAINT_MS);
    },
    land() {
      delete cell.dataset.arriving;
      layer.remove();
    },
  };
}

async function claimClip(main: Element, targetPage: string): Promise<string> {
  const holder = findClipHolder(main, targetPage);
  const pending = holder && findRequestedClip(holder);
  if (!pending) return "";
  const empty = () => "";
  return Promise.race([pending.catch(empty), sleep(CLIP_GRACE_MS).then(empty)]);
}

export async function planFlight(
  oldMain: Element,
  newMain: Element,
  fromPage: string,
  toPage: string,
): Promise<Flight | undefined> {
  const oldHero = oldMain.querySelector<HTMLElement>(".hero");
  const newHero = newMain.querySelector<HTMLElement>(".hero");
  const image = newHero?.querySelector<HTMLImageElement>(".render img");
  const decoded =
    image &&
    Promise.race([image.decode().catch(() => {}), sleep(DECODE_TIMEOUT_MS)]);
  const clip = await claimClip(oldMain, toPage);
  if (!clip) await decoded;
  if (image?.naturalWidth) newHero!.classList.add("ready");

  const departing = oldMain.querySelector(`.grid a[href="${toPage}"]`);
  const arriving = newMain.querySelector<HTMLElement>(
    `.grid a[href="${fromPage}"]`,
  );
  const needsClip = (newHero ? newMain : oldMain).querySelector(".backdrop");
  if (departing && newHero && (clip || (image?.naturalWidth && !needsClip))) {
    return planFlyIn(departing, newHero, clip);
  }
  if (arriving && oldHero && (clip || !needsClip)) {
    return planFlyBack(oldHero, arriving, clip);
  }
}
