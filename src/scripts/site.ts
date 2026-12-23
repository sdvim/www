import type { Section } from "../data/sections";
import { onHover, opensInline } from "./hover";
import { findInternalLink, onLinkIntent } from "./link-intent";
import { enableNav, revealHero } from "./page";
import { preloadPage, schedulePreload } from "./preload";
import { openPress } from "./press";
import { currentPlace, navigate, parseRoute, renderPath } from "./router";
import { showSection } from "./sections";

revealHero(document);
addEventListener("load", schedulePreload);
if (document.querySelector("nav div a")) enableNav();

document.addEventListener("click", (event) => {
  const link = findInternalLink(event.target);
  const isModified =
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey;
  const pressLink = (event.target as Element).closest<HTMLAnchorElement>(
    ".press a",
  );
  if (pressLink && !isModified && !opensInline.matches) {
    event.preventDefault();
    void openPress(pressLink, event.isTrusted);
  }
  if (!link || isModified || link.target || link.download) return;
  if (link.hash && link.pathname === location.pathname) return;
  event.preventDefault();
  if (link.pathname !== location.pathname) navigate(link.pathname);
});

addEventListener("popstate", () => void renderPath(location.pathname));

addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const { page, section } = parseRoute(location.pathname);
  if (section) navigate(page);
  else showSection();
});

onLinkIntent((path) => {
  const { page } = parseRoute(path);
  if (page !== currentPlace().page) preloadPage(page);
});
onHover(
  "p [aria-controls]",
  ".panels",
  (link) => showSection(link.getAttribute("aria-controls") as Section),
  () => showSection(currentPlace().section),
);
