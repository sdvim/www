import { isSection, type Section } from "../data/sections";
import { fetchText } from "./once";
import { changePage, cutTransition } from "./page";
import { switchSection } from "./sections";

type Place = { page: string; section?: Section };

export function parseRoute(path: string): Place {
  const slashIndex = path.lastIndexOf("/");
  const tail = path.slice(slashIndex + 1);
  if (isSection(tail)) {
    return { page: path.slice(0, slashIndex), section: tail };
  }
  return { page: path };
}

let currentPath = location.pathname;
let navigationId = 0;

export const currentPlace = () => parseRoute(currentPath);

export async function renderPath(path: string) {
  const ticket = ++navigationId;
  if (path === currentPath) return;
  const from = currentPlace();
  const to = parseRoute(path);
  if (from.page === to.page) {
    cutTransition();
    switchSection(to.page, to.section);
    currentPath = path;
    return;
  }
  let html: string;
  try {
    html = await fetchText(path);
  } catch {
    location.assign(path);
    return;
  }
  if (ticket !== navigationId) return;
  cutTransition();
  currentPath = path;
  await changePage(
    new DOMParser().parseFromString(html, "text/html"),
    from.page,
    to.page,
  );
}

export function navigate(path: string) {
  history.pushState(null, "", path);
  void renderPath(path);
}
