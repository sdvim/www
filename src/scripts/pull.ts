import { tintBars } from "./scrim";

const SLOP_PX = 4;
const CLOSE_AT = 0.12;

const root = document.documentElement;

function isScrolled(target: Element, surface: Element) {
  for (let e = target; e !== surface; e = e.parentElement!) {
    if (e.scrollTop > 0) return true;
  }
  return false;
}

export const resetPull = () => root.style.removeProperty("--pull");

export function onPull(surface: HTMLElement, close: () => void) {
  let start: Touch | undefined;
  let isPulling = false;
  let pull = 0;

  surface.addEventListener(
    "touchstart",
    ({ touches, target }) => {
      const canPull =
        touches.length === 1 &&
        surface.matches(":modal") &&
        !isScrolled(target as Element, surface);
      start = canPull ? touches[0] : undefined;
    },
    { passive: true },
  );

  surface.addEventListener(
    "touchmove",
    (event) => {
      if (!start) return;
      const touch = event.touches[0]!;
      const x = touch.clientX - start.clientX;
      const y = touch.clientY - start.clientY;
      if (!isPulling) {
        if (Math.hypot(x, y) < SLOP_PX) return;
        if (y <= Math.abs(x)) {
          start = undefined;
          return;
        }
        isPulling = true;
        start = touch;
        surface.classList.add("pulling");
      }
      event.preventDefault();
      const distance = Math.max(0, touch.clientY - start.clientY) / innerHeight;
      pull = distance / (1 + distance);
      root.style.setProperty("--pull", `${pull}`);
      tintBars();
    },
    { passive: false },
  );

  const release = (closes: boolean) => {
    if (!isPulling) return;
    isPulling = false;
    start = undefined;
    surface.classList.remove("pulling");
    if (closes) return close();
    resetPull();
    tintBars();
  };
  surface.addEventListener("touchend", () => release(pull > CLOSE_AT));
  surface.addEventListener("touchcancel", () => release(false));
}
