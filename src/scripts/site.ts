import type { Section } from "../data/sections";
import { onHover } from "./hover";
import { findInternalLink, onLinkIntent } from "./link-intent";
import { enableNav, revealHero } from "./page";
import { preloadPage, schedulePreload } from "./preload";
import { closeReader, installReader } from "./reader";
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
  if (!link || isModified || link.target || link.download) return;
  if (link.hash && link.pathname === location.pathname) return;
  event.preventDefault();
  if (link.pathname !== location.pathname) navigate(link.pathname);
});

addEventListener("popstate", () => void renderPath(location.pathname));

addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || closeReader()) return;
  const { page, section } = parseRoute(location.pathname);
  if (section) navigate(page);
  else showSection();
});

onLinkIntent((path) => {
  const { page } = parseRoute(path);
  if (page !== currentPlace().page) preloadPage(page);
});
installReader();
onHover(
  "p [aria-controls]",
  ".panels",
  (link) => showSection(link.getAttribute("aria-controls") as Section),
  () => showSection(currentPlace().section),
);
