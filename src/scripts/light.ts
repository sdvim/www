import { flipMedia } from "./flip-media";
import { prefers } from "./motion";

const systemLight = () => (prefers("color-scheme: dark") ? "dark" : "light");
const chosenLight = (): string => localStorage.light ?? systemLight();

let isFlipped = chosenLight() !== systemLight();

export const isDark = () => chosenLight() === "dark";

export function matchLight(root: Document | HTMLElement) {
  if (isFlipped) flipMedia(root);
  for (const lightSwitch of root.querySelectorAll("[role=switch]"))
    lightSwitch.ariaChecked = String(!isDark());
}

export function followSystemLight() {
  if (isFlipped !== (chosenLight() !== systemLight())) {
    isFlipped = !isFlipped;
    flipMedia(document, document.styleSheets);
  }
  for (const lightSwitch of document.querySelectorAll("[role=switch]"))
    lightSwitch.ariaChecked = String(!isDark());
}

export function flipLight() {
  localStorage.light = isDark() ? "light" : "dark";
  if (chosenLight() === systemLight()) localStorage.removeItem("light");
  followSystemLight();
  for (const animation of document.getAnimations())
    if (animation instanceof CSSTransition) animation.finish();
}
