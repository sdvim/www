const OPEN_DWELL_MS = 80;
const CLOSE_GRACE_MS = 300;

export const opensInline = matchMedia("(hover: hover) and (width >= 56.25em)");

export function onHover(
  links: string,
  surface: string,
  open: (link: HTMLAnchorElement) => void,
  close: () => void,
  signal?: AbortSignal,
) {
  let timer: ReturnType<typeof setTimeout>;
  addEventListener(
    "pointerover",
    ({ target, pointerType }) => {
      if (pointerType !== "mouse" || !opensInline.matches) return;
      const element = target as Element;
      const link = element.closest<HTMLAnchorElement>(links);
      clearTimeout(timer);
      if (link) timer = setTimeout(open, OPEN_DWELL_MS, link);
      else if (!element.closest(surface))
        timer = setTimeout(close, CLOSE_GRACE_MS);
    },
    { signal },
  );
  document.documentElement.addEventListener(
    "pointerleave",
    () => {
      clearTimeout(timer);
      if (opensInline.matches) close();
    },
    { signal },
  );
}
