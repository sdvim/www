import type { PressBrowser } from "./press-browser";
import pressWindow from "./press-window.ts?worker&url";

const loadWindow = () => import(/* @vite-ignore */ pressWindow);

export function preloadPress() {
  if (document.querySelector("press-browser")) loadWindow().catch(() => {});
}

export async function openPress(link: HTMLAnchorElement, isTap: boolean) {
  try {
    await loadWindow();
    if (!link.isConnected) return;
    await link.closest<PressBrowser>("press-browser")!.open(link);
  } catch {
    if (isTap && link.isConnected) location.assign(link.href);
  }
}
