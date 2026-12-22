export async function fadeOut(element: Element, hide: () => void) {
  element.classList.add("away");
  const fades = element.getAnimations({ subtree: true });
  await Promise.allSettled(fades.map((fade) => fade.finished));
  if (element.classList.contains("away")) hide();
}
