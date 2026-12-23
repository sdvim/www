import { allowsMotion } from "./motion";

const PLAY_AT_VISIBLE = 0.6;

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
  if (!video.controls && inView.has(video)) await video.play();
}

const playVisible = new IntersectionObserver(
  (entries) => {
    for (const { target, intersectionRatio } of entries) {
      const video = target as HTMLVideoElement;
      if (intersectionRatio >= PLAY_AT_VISIBLE) {
        inView.add(video);
        playInView(video).catch(({ name }) => {
          video.controls = name !== "AbortError";
        });
      } else {
        inView.delete(video);
        video.pause();
      }
    }
  },
  { threshold: PLAY_AT_VISIBLE },
);

export function autoplay(video: HTMLVideoElement) {
  video.muted = true;
  video.controls = !allowsMotion();
  video.addEventListener("click", () => {
    if (video.controls) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });
  playVisible.observe(video);
}
