import css from "./live-screen.css?inline";
import { formatSeconds, player } from "./player";
import { allowsMotion } from "../scripts/motion";

const HANDS_OFF_MS = 10_000;
const TAP_MS = 450;

export type Demo = {
  wait: (ms: number) => Promise<void>;
  press: (selector: string) => Promise<void>;
};

export const waitUntil = (signal: AbortSignal) => (ms: number) =>
  new Promise<void>((done, stop) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      stop(signal.reason);
    });
  });

export function addStyle(text: string) {
  const style = document.createElement("style");
  style.textContent = text;
  document.head.append(style);
}

export abstract class LiveScreen extends HTMLElement {
  protected readonly lcd = document.createElement("div");
  readonly #finger = document.createElement("i");
  #life = new AbortController();
  #demo = new AbortController();
  #handsOff = 0;
  #ready: Promise<void> | undefined;

  protected abstract build(): Promise<unknown>;
  protected abstract listen(signal: AbortSignal): void;
  protected abstract showTime(now: Date): void;
  protected abstract rest(): void;
  protected abstract perform(demo: Demo): Promise<void>;
  protected async converse(_: Demo) {}

  connectedCallback() {
    this.#ready ??= this.#prepare();
    this.#life = new AbortController();
    const { signal } = this.#life;
    for (const type of ["pointermove", "pointerdown", "keydown", "focusin"]) {
      this.lcd.addEventListener(type, () => this.takeOver(), { signal });
    }
    this.lcd.addEventListener("click", (event) => this.#operatePlayer(event), {
      signal,
    });
    this.addEventListener("think", () => void this.#think(), { signal });
    player.addEventListener("change", () => this.showPlayer(), { signal });
    this.showPlayer();
    this.listen(signal);
    this.#tick();
    this.#ready.then(
      () => {
        if (!signal.aborted) void this.#play();
      },
      () => {},
    );
  }

  disconnectedCallback() {
    this.#life.abort();
    this.#demo.abort();
    clearTimeout(this.#handsOff);
  }

  protected find = <E extends HTMLElement>(selector: string) =>
    this.querySelector<E>(selector)!;

  protected setText(name: string, text: string) {
    for (const element of this.querySelectorAll(`[data-text="${name}"]`)) {
      element.textContent = text;
    }
  }

  protected takeOver() {
    this.#demo.abort();
    this.#finger.remove();
    this.dataset.mode = "user";
    clearTimeout(this.#handsOff);
    this.#handsOff = window.setTimeout(() => {
      this.rest();
      void this.#play();
    }, HANDS_OFF_MS);
  }

  async #think() {
    await this.#ready;
    this.takeOver();
    clearTimeout(this.#handsOff);
    this.rest();
    void this.#play(true);
  }

  async #prepare() {
    this.lcd.className = "lcd";
    this.#finger.className = "finger";
    this.append(this.lcd);
    await this.build();
    this.classList.add("ready");
  }

  #operatePlayer({ target }: Event) {
    const { play } =
      (target as Element).closest<HTMLElement>("[data-play]")?.dataset ?? {};
    if (play) player[play as "previous" | "toggle" | "next" | "like"]();
  }

  protected showPlayer() {
    const { track, seconds, isPlaying, isLiked } = player;
    this.setText("track", track.name);
    this.setText("artist", track.artist);
    this.setText("elapsed", formatSeconds(seconds));
    this.setText("length", formatSeconds(track.seconds));
    this.lcd.style.setProperty("--cover", track.tint);
    this.lcd.style.setProperty("--played", `${seconds / track.seconds}`);
    this.lcd.classList.toggle("sounding", isPlaying);
    for (const image of this.lcd.querySelectorAll<HTMLImageElement>(
      "[data-cover]",
    ))
      if (!image.src.endsWith(track.cover)) image.src = track.cover;
    for (const button of this.lcd.querySelectorAll("[data-play=toggle]"))
      button.ariaLabel = isPlaying ? "Pause" : "Play";
    for (const button of this.lcd.querySelectorAll("[data-play=like]"))
      button.ariaPressed = String(isLiked);
  }

  #tick() {
    if (this.#life.signal.aborted) return;
    const now = new Date();
    this.showTime(now);
    setTimeout(() => this.#tick(), 60_000 - (now.getTime() % 60_000));
  }

  async #play(isConversing = false) {
    this.dataset.mode = "idle";
    if (!isConversing && !allowsMotion()) return;
    this.#demo = new AbortController();
    const { signal } = this.#demo;
    const wait = waitUntil(signal);
    const press = async (selector: string) => {
      this.dataset.mode = "demo";
      this.find(selector).append(this.#finger);
      await wait(TAP_MS);
      this.#finger.remove();
    };
    try {
      if (isConversing) {
        this.dataset.mode = "demo";
        await this.converse({ wait, press });
        this.rest();
      }
      this.dataset.mode = "idle";
      while (allowsMotion()) {
        await this.perform({ wait, press });
        this.dataset.mode = "idle";
      }
    } catch (reason) {
      if (!signal.aborted) throw reason;
    }
  }
}

addStyle(css);
