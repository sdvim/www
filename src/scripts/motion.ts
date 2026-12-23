export const prefers = (query: string) =>
  matchMedia(`(prefers-${query})`).matches;

export const allowsMotion = () => prefers("reduced-motion: no-preference");

export const sleep = (ms: number) =>
  new Promise<void>((done) => setTimeout(done, ms));

export const animationsEnd = (element: Element) =>
  Promise.allSettled(
    element.getAnimations({ subtree: true }).map(({ finished }) => finished),
  );

export async function fadeOut(element: Element, hide: () => void) {
  element.classList.add("away");
  await animationsEnd(element);
  if (element.classList.contains("away")) hide();
}
