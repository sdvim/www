import { opensInline } from "./hover";
import { fadeOut } from "./motion";
import { onPull } from "./pull";
import { tintBars } from "./scrim";

export class PopUp extends HTMLElement {
  #dialog!: HTMLDialogElement;
  #source!: HTMLElement;
  #wanted: HTMLElement | undefined;
  #life = new AbortController();

  connectedCallback() {
    const { signal } = this.#life;
    this.#dialog = this.querySelector("dialog")!;
    this.#dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.close();
    });
    this.#dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      this.close();
    });
    onPull(this.#dialog, () => this.close());
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !this.isOpen) return;
        event.preventDefault();
        this.close();
      },
      { signal },
    );
    addEventListener(
      "popstate",
      ({ hasUAVisualTransition }) => {
        if (history.state?.popup) this.#restore();
        else this.#hide(hasUAVisualTransition);
      },
      { signal },
    );
    opensInline.addEventListener("change", () => this.close(), { signal });
    queueMicrotask(() => this.#restore());
  }

  disconnectedCallback() {
    this.#life.abort();
    tintBars();
  }

  get isOpen() {
    return this.#dialog.open && !this.#dialog.matches(".away");
  }

  set source(source: HTMLElement) {
    this.#source = source;
    if (this.isOpen && this.#isModal) {
      history.replaceState({ popup: source.id }, "");
    }
  }

  async show(source: HTMLElement, prepare: () => Promise<void>) {
    this.#wanted = source;
    const { pathname } = location;
    const isWanted = () =>
      this.#wanted === source &&
      this.isConnected &&
      location.pathname === pathname;
    this.#dialog.classList.add("staged");
    await prepare().catch((error) => {
      if (isWanted()) throw error;
    });
    if (!isWanted()) return false;
    if (this.isOpen) return true;
    this.source = source;
    this.#aim();
    if (opensInline.matches) {
      this.#dialog.open = true;
    } else {
      if (!this.#dialog.open) this.#dialog.showModal();
      if (!history.state?.popup) history.pushState({ popup: source.id }, "");
    }
    this.#dialog.classList.remove("away");
    if (this.#isModal) tintBars();
    return true;
  }

  close() {
    if (this.isOpen && this.#isModal) history.back();
    this.#hide(false);
  }

  get #isModal() {
    return this.#dialog.matches(":modal");
  }

  #restore() {
    if (opensInline.matches || !history.state?.popup) return;
    document.getElementById(history.state.popup)?.click();
  }

  #hide(instantly: boolean) {
    this.#wanted = undefined;
    this.#dialog.classList.remove("staged");
    if (!this.isOpen) return;
    this.#aim();
    // Safari skips exit transitions on a closed dialog, so fade before closing.
    void fadeOut(this.#dialog, () => {
      this.#dialog.close();
      tintBars();
    });
    if (this.#isModal) tintBars();
    if (instantly) document.getAnimations().forEach((a) => a.finish());
  }

  #aim() {
    const { x, y, width, height } = this.#source.getBoundingClientRect();
    const { offsetParent, offsetLeft, offsetTop, style } = this.#dialog;
    const origin = offsetParent?.getBoundingClientRect() ?? new DOMRect();
    const left = x + width / 2 - origin.x - offsetLeft;
    const top = y + height / 2 - origin.y - offsetTop;
    style.transformOrigin = `${left}px ${top}px`;
  }
}
