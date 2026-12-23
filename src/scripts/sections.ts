import { sectionTitle, toggleHref, type Section } from "../data/sections";
import { fadeOut } from "./motion";

export function showSection(section?: Section) {
  const visible = document.querySelector<HTMLElement>(
    ".panels > [id]:not(.away)",
  );
  if (visible?.id === section) return;
  for (const control of document.querySelectorAll("a[aria-controls]")) {
    const name = control.getAttribute("aria-controls");
    control.ariaExpanded = String(name === section);
  }
  document.querySelector<HTMLElement>(".panels")!.dataset.from =
    visible?.id ?? "";
  if (visible) void fadeOut(visible, () => (visible.hidden = true));
  if (section) {
    const panel = document.getElementById(section)!;
    panel.hidden = false;
    panel.classList.remove("away");
  }
}

export function switchSection(page: string, section?: Section) {
  const controls =
    document.querySelectorAll<HTMLAnchorElement>("a[aria-controls]");
  for (const control of controls) {
    const name = control.getAttribute("aria-controls") as Section;
    control.href = toggleHref(page, name, section);
  }
  showSection(section);
  document.title = sectionTitle(
    document.querySelector("h1")!.textContent!,
    section,
  );
}
