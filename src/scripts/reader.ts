import { onHover, opensInline } from "./hover";

const LINE_PX = 20;
const PLAY_AT_VISIBLE = 0.6;

const showsSkeletons =
  new URLSearchParams(location.search).get("press") === "skeleton";
const expectsAds =
  navigator.vendor === "Apple Computer, Inc." ||
  !matchMedia("(hover: hover)").matches;

const articleCache = new Map<string, Promise<string>>();
function fetchArticle(link: HTMLAnchorElement): Promise<string> {
  const path = link.dataset.reader!;
  let pending = articleCache.get(path);
  if (!pending) {
    pending = fetch(
      showsSkeletons ? path.replace("/press/", "/press/skeleton/") : path,
    ).then((response) =>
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

let wanted: HTMLAnchorElement | undefined;

async function openReader(link: HTMLAnchorElement) {
  wanted = link;
  const html = await fetchArticle(link);
  const reader = findReader();
  if (wanted !== link || !link.isConnected || !reader) return;
  const page = reader.querySelector(".page")!;
  if (reader.dataset.article !== link.dataset.reader) {
    reader.dataset.article = link.dataset.reader;
    playVisible.disconnect();
    page.classList.toggle("ads", expectsAds);
    page.innerHTML = html;
    page.scrollTop = 0;
    page.querySelectorAll("video").forEach((video) => {
      video.muted = true;
      playVisible.observe(video);
    });
    const address = reader.querySelector("a")!;
    address.href = link.href;
    address.textContent = link.hostname.replace(/^www\./, "");
  }
  if (reader.open) return;
  reader.classList.toggle("full", !opensInline.matches);
  if (opensInline.matches) reader.open = true;
  else reader.showModal();
}

export function closeReader(): boolean {
  wanted = undefined;
  const reader = findReader();
  if (!reader?.open) return false;
  reader.close();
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
      const page = reader.querySelector(".page")!;
      const unit = [1, LINE_PX, page.clientHeight][event.deltaMode]!;
      page.scrollTop += event.deltaY * unit;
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
