const root = document.documentElement;
const meta = document.createElement("meta");
meta.name = "theme-color";

export function tintBars() {
  if (!document.querySelector("dialog:modal")) return meta.remove();
  document.head.prepend(meta);
  meta.content = getComputedStyle(root).backgroundColor;
  if (root.getAnimations().length) requestAnimationFrame(tintBars);
}
