import { flipMedia } from "./flip-media";
import { isDark, matchLight } from "./light";
import { isMetered } from "./link-intent";
import { allowsMotion } from "./motion";
import { fetchOk, fetchText, once } from "./once";
import { preloadPress } from "./press";
import { loadScreen } from "./screens";

const shouldPreloadClips = () => allowsMotion() && !isMetered();

function getClipUrl(holder: HTMLElement): string {
  const tier = matchMedia("(width < 56.25em)").matches ? "-sm" : "";
  const theme = isDark() ? "-dark" : "";
  const direction = holder.matches(".hero") ? "-rev" : "";
  const format = navigator.vendor === "Apple Computer, Inc." ? "mp4" : "webm";
  const [path, version] = holder.dataset.clip!.split("?");
  return `${path}${tier}${theme}${direction}.${format}?${version}`;
}

const clips = new Map<string, Promise<string>>();

const fetchClip = (url: string, priority: RequestPriority) =>
  once(clips, url, async () => {
    const response = await fetchOk(url, { priority });
    const objectUrl = URL.createObjectURL(await response.blob());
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

export function preloadClip(holder: HTMLElement, priority: RequestPriority) {
  if (shouldPreloadClips()) {
    fetchClip(getClipUrl(holder), priority).catch(() => {});
  }
}

export const findRequestedClip = (holder: HTMLElement) =>
  clips.get(getClipUrl(holder));

export const findClipHolder = (main: Element, targetPage: string) =>
  main.querySelector<HTMLElement>(
    targetPage === "/"
      ? ".hero[data-clip]"
      : `.grid a[href="${targetPage}"][data-clip]`,
  );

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

export function schedulePreload() {
  const schedule = window.requestIdleCallback ?? setTimeout;
  schedule(() => {
    preloadPress();
    loadScreen();
    void preloadOtherLight();
    void preloadClips();
  });
}

const decodeImages = (main: ParentNode) =>
  Promise.allSettled([...main.querySelectorAll("img")].map((i) => i.decode()));

async function preloadOtherLight() {
  if (isMetered()) return;
  const renders = document.createElement("div");
  for (const render of document.querySelectorAll("main picture"))
    renders.append(render.cloneNode(true));
  flipMedia(renders);
  await decodeImages(renders);
}

async function preloadImages(page: string) {
  const html = await fetchText(page);
  const doc = new DOMParser().parseFromString(html, "text/html");
  matchLight(doc);
  const main = document.importNode(doc.querySelector("main")!, true);
  await decodeImages(main);
}

const images = new Map<string, Promise<void>>();

export function preloadPage(page: string) {
  const holder = findClipHolder(document.querySelector("main")!, page);
  if (holder) preloadClip(holder, "auto");
  once(images, `${page} ${isDark()}`, () => preloadImages(page)).catch(
    () => {},
  );
}
