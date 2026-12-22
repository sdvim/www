import { fadeOut } from "./fade";
import { onHover, opensInline } from "./hover";

const PLAY_AT_VISIBLE = 0.6;
const IMAGE_TIMEOUT_MS = 2500;

const articleCache = new Map<string, Promise<string>>();
function fetchArticle(link: HTMLAnchorElement): Promise<string> {
  const path = link.dataset.reader!;
  let pending = articleCache.get(path);
  if (!pending) {
    pending = fetch(path).then((response) =>
      response.ok ? response.text() : Promise.reject(response.status),
    );
    pending.catch(() => articleCache.delete(path));
    articleCache.set(path, pending);
  }
  return pending;
}

const inView = new WeakSet<Element>();
const loadedClips = new WeakMap<HTMLVideoElement, Promise<void>>();

// Safari only streams from servers that honour Range; Cloudflare Pages does not.
async function loadAsBlob(video: HTMLVideoElement) {
  const response = await fetch(video.src);
  video.src = URL.createObjectURL(await response.blob());
}

async function playInView(video: HTMLVideoElement) {
  if (!loadedClips.has(video)) loadedClips.set(video, loadAsBlob(video));
  await loadedClips.get(video);
  const allowsMotion = matchMedia(
    "(prefers-reduced-motion: no-preference)",
  ).matches;
  if (allowsMotion && inView.has(video)) await video.play();
}

const playVisible = new IntersectionObserver(
  (entries) => {
    for (const { target, intersectionRatio } of entries) {
      const video = target as HTMLVideoElement;
      if (intersectionRatio >= PLAY_AT_VISIBLE) {
        inView.add(video);
        playInView(video).catch(() => {});
      } else {
        inView.delete(video);
        video.pause();
      }
    }
  },
  { threshold: PLAY_AT_VISIBLE },
);

const findReader = () => document.querySelector<HTMLDialogElement>(".reader");
const findPressLink = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<HTMLAnchorElement>("[data-reader]");

async function loadImages(page: Element, bottom: number) {
  const visible = [
    ...page.querySelectorAll<HTMLImageElement | HTMLVideoElement>("img, video"),
  ].filter((media) => media.getBoundingClientRect().top < bottom);
  const decoding = visible.map((media) => {
    if (media instanceof HTMLImageElement) {
      media.loading = "eager";
      return media.decode();
    }
    const poster = new Image();
    poster.src = media.poster;
    return poster.decode();
  });
  await Promise.race([
    Promise.allSettled(decoding),
    new Promise((done) => setTimeout(done, IMAGE_TIMEOUT_MS)),
  ]);
}

let wanted: HTMLAnchorElement | undefined;

async function openReader(link: HTMLAnchorElement) {
  wanted = link;
  const reader = findReader()!;
  const isShown = () => reader.dataset.article === link.dataset.reader;
  if (!reader.open) reader.classList.toggle("full", !opensInline.matches);
  if (!isShown()) {
    const html = await fetchArticle(link);
    const page = reader.querySelector(".page")!;
    const next = page.cloneNode() as Element;
    next.classList.add("staged");
    next.innerHTML = html;
    reader.append(next);
    await loadImages(next, reader.getBoundingClientRect().bottom);
    next.remove();
    if (wanted !== link || !link.isConnected) return;
    if (!isShown()) {
      reader.dataset.article = link.dataset.reader;
      next.classList.remove("staged");
      reader.querySelector(".page")!.replaceWith(next);
      next.querySelectorAll("img").forEach((img) => (img.loading = "eager"));
      playVisible.disconnect();
      next.querySelectorAll("video").forEach((video) => {
        video.muted = true;
        playVisible.observe(video);
      });
      const address = reader.querySelector("a")!;
      address.href = link.href;
      address.textContent = link.hostname.replace(/^www\./, "");
    }
  }
  reader.classList.remove("away");
  if (reader.open) return;
  if (opensInline.matches) {
    reader.open = true;
  } else {
    reader.showModal();
    reader.querySelector<HTMLElement>(".page")!.focus();
  }
}

export function closeReader(): boolean {
  wanted = undefined;
  const reader = findReader();
  if (!reader?.open || reader.matches(".away")) return false;
  // Safari skips exit transitions on a closed dialog, so fade before closing.
  void fadeOut(reader, () => reader.close());
  return true;
}

export function installReader() {
  onHover(
    "[data-reader]",
    ".reader",
    (link) => openReader(link).catch(() => {}),
    closeReader,
  );

  addEventListener(
    "wheel",
    (event) => {
      const reader = findReader();
      if (!reader?.open || !findPressLink(event.target)) return;
      event.preventDefault();
      reader.querySelector(".page")!.scrollTop += event.deltaY;
    },
    { passive: false },
  );

  addEventListener("click", (event) => {
    if ((event.target as Element).closest(".reader button")) closeReader();
    const link = findPressLink(event.target);
    if (!link || opensInline.matches || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    openReader(link).catch(() => location.assign(link.href));
  });
}
