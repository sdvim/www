import { autoplay } from "./autoplay";
import { sleep } from "./motion";
import { fetchText } from "./once";

const IMAGE_TIMEOUT_MS = 2500;

export async function decodeVisible(page: Element) {
  const { bottom } = page.getBoundingClientRect();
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
  await Promise.race([Promise.allSettled(decoding), sleep(IMAGE_TIMEOUT_MS)]);
  page.querySelectorAll("img").forEach((img) => (img.loading = "eager"));
}

export async function loadArticle(page: Element, path: string) {
  page.innerHTML = await fetchText(path);
  page.querySelectorAll("video").forEach(autoplay);
}
