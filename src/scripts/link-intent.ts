const HOVER_DWELL_MS = 80;

const { connection } = navigator as Navigator & {
  connection?: { saveData: boolean; effectiveType: string };
};

export const isMetered = () =>
  Boolean(connection?.saveData || connection?.effectiveType.endsWith("2g"));

export function findInternalLink(target: EventTarget | null) {
  const link = (target as Element | null)?.closest?.<HTMLAnchorElement>(
    "a[href]",
  );
  return link?.origin === location.origin ? link : undefined;
}

export function onLinkIntent(callback: (path: string) => void) {
  let considered: string | undefined;
  let dwell: ReturnType<typeof setTimeout>;

  for (const eventType of ["pointerover", "focusin"]) {
    addEventListener(eventType, ({ target }) => {
      const path = findInternalLink(target)?.pathname;
      if (path === considered) return;
      considered = path;
      clearTimeout(dwell);
      if (path && !isMetered()) {
        dwell = setTimeout(callback, HOVER_DWELL_MS, path);
      }
    });
  }

  for (const eventType of ["touchstart", "mousedown"]) {
    addEventListener(
      eventType,
      ({ target }) => {
        const path = findInternalLink(target)?.pathname;
        if (path) callback(path);
      },
      { passive: true },
    );
  }
}
