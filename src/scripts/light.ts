import { prefers } from "./motion";

let isFlipped = false;

export const isDark = () => prefers("color-scheme: dark") !== isFlipped;

const swapSchemes = (media: string) =>
  media.replace(/dark|light/, (scheme) =>
    scheme === "dark" ? "light" : "dark",
  );

export function flipMedia(root: ParentNode) {
  root
    .querySelectorAll<HTMLSourceElement | HTMLMetaElement>("[media]")
    .forEach((element) => (element.media = swapSchemes(element.media)));
}

export function matchLight(doc: Document) {
  if (isFlipped) flipMedia(doc);
  const lightSwitch = doc.querySelector("[role=switch]");
  if (lightSwitch) lightSwitch.ariaChecked = String(!isDark());
}

export function flipLight() {
  isFlipped = !isFlipped;
  flipMedia(document);
  for (const { cssRules } of document.styleSheets) {
    for (const rule of cssRules) {
      if (rule instanceof CSSMediaRule)
        rule.media.mediaText = swapSchemes(rule.media.mediaText);
    }
  }
  const lightSwitch = document.querySelector("[role=switch]")!;
  lightSwitch.ariaChecked = String(!isDark());
  for (const animation of document.getAnimations())
    if (animation instanceof CSSTransition) animation.finish();
}
