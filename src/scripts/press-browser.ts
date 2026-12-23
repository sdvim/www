import { decodeVisible, loadArticle } from "./article";
import { onHover, opensInline } from "./hover";
import { animationsEnd } from "./motion";
import { once } from "./once";
import { onPinch } from "./pinch";
import type { PopUp } from "./pop-up";

const SWIPE_GAP_MS = 150;

export class PressBrowser extends HTMLElement {
  #popup!: PopUp;
  #track!: HTMLElement;
  #links!: HTMLAnchorElement[];
  #strip!: HTMLElement;
  #tabs!: HTMLElement[];
  #pages!: HTMLElement[];
  #active = 0;
  #lastSwipe = 0;
  #loads = new Map<string, Promise<void>>();
  #life = new AbortController();

  connectedCallback() {
    this.#popup = this.querySelector("pop-up")!;
    this.#track = this.querySelector(".track")!;
    this.#links = [...this.querySelectorAll<HTMLAnchorElement>(".press a")];
    this.#strip = this.querySelector("[role=tablist]")!;
    this.#tabs = [...this.querySelectorAll<HTMLElement>("[role=tab]")];
    this.#pages = [...this.querySelectorAll<HTMLElement>(".page")];

    onHover(
      ".press a",
      "dialog",
      (link) => this.open(link).catch(() => {}),
      () => this.#popup.close(),
      this.#life.signal,
    );
    this.addEventListener("click", (event) => this.#onClick(event));
    this.addEventListener("keydown", (event) => this.#onKey(event));
    this.addEventListener("wheel", (event) => this.#onWheel(event), {
      passive: false,
    });
    onPinch(this.#track);
    this.#track.addEventListener("scroll", () => this.#followScroll());
  }

  disconnectedCallback() {
    this.#life.abort();
  }

  async open(link: HTMLAnchorElement) {
    const index = this.#links.indexOf(link);
    const slides = this.#popup.isOpen;
    const prepare = async () => {
      await this.#load(index);
      await Promise.all([this.#pages[index]!, this.#strip].map(decodeVisible));
    };
    if (!(await this.#popup.show(link, prepare))) return;
    this.#goTo(index, slides ? "auto" : "instant");
    this.#followScroll();
    if (!opensInline.matches)
      this.#pages[index]!.focus({ preventScroll: true });
    await animationsEnd(this.#popup);
    for (const i of this.#links.keys()) await this.#load(i).catch(() => {});
  }

  #load(index: number) {
    const path = `/press/${this.#links[index]!.id}`;
    return once(this.#loads, path, () =>
      loadArticle(this.#pages[index]!, path),
    );
  }

  #goTo(index: number, behavior: ScrollBehavior = "auto") {
    this.#track.scrollTo({ left: this.#pages[index]!.offsetLeft, behavior });
  }

  #followScroll() {
    const { scrollLeft, scrollWidth, clientWidth } = this.#track;
    const progress = scrollLeft / (scrollWidth - clientWidth);
    this.#strip.style.setProperty("--at", `${progress}`);
    const index = Math.round((scrollLeft / scrollWidth) * this.#pages.length);
    const link = this.#links[index]!;
    if (index !== this.#active) {
      this.#popup.source = link;
      this.#load(index).catch(() => {});
    }
    this.#active = index;
    this.#tabs.forEach((tab, i) => {
      tab.ariaSelected = String(i === index);
      tab.tabIndex = i === index ? 0 : -1;
      this.#pages[i]!.inert = i !== index;
    });
    const address = this.querySelector<HTMLAnchorElement>(".address")!;
    const expand = this.querySelector<HTMLAnchorElement>(".expand")!;
    address.href = expand.href = link.href;
    const [, www, site, path] = address.children;
    const { hostname, pathname, search } = link;
    site!.textContent = hostname.replace(/^www\./, "");
    www!.textContent = hostname.startsWith("www.") ? "www." : "";
    path!.textContent = pathname + search;
  }

  #onClick(event: MouseEvent) {
    const target = event.target as Element;
    const tab = this.#tabs.indexOf(target.closest<HTMLElement>("[role=tab]")!);
    if (tab >= 0) this.#goTo(tab, "instant");
  }

  #onKey(event: KeyboardEvent) {
    const from = this.#tabs.indexOf(event.target as HTMLElement);
    if (from < 0) return;
    const to = {
      ArrowLeft: from - 1,
      ArrowRight: (from + 1) % this.#tabs.length,
      Home: 0,
      End: -1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const tab = this.#tabs.at(to)!;
    tab.focus();
    tab.click();
  }

  #onWheel(event: WheelEvent) {
    if (!this.#popup.isOpen) return;
    const isOnLink = (event.target as Element).closest(".press a") !== null;
    if (!isOnLink && !event.shiftKey) return;
    event.preventDefault();
    const { deltaX, deltaY } = event;
    const isSideways = Math.abs(deltaX) > Math.abs(deltaY);
    if (event.shiftKey || isSideways) {
      this.#swipe(Math.sign(isSideways ? deltaX : deltaY), event.timeStamp);
    } else {
      this.#pages[this.#active]!.scrollTop += deltaY;
    }
  }

  #swipe(direction: number, time: number) {
    const isSameSwipe = time - this.#lastSwipe < SWIPE_GAP_MS;
    this.#lastSwipe = time;
    const next = this.#active + direction;
    if (!isSameSwipe && this.#pages[next]) this.#goTo(next);
  }
}
