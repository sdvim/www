import {
  fetchForecast,
  readForecast,
  renderedAir,
  type Air,
  type Forecast,
} from "../air";
import { addStyle, LiveScreen } from "../live-screen";
import css from "./hub.css?inline";
import { icon, type Icon } from "./icons";
import { photos } from "./photos";
import { nameSky, weatherIcon } from "./weather-icon";
import { allowsMotion, animationsEnd } from "../../scripts/motion";

export type View = "ambient" | "home" | "spotify" | "report" | "forecast";

const PHOTO_MS = 10_000;
const DRAG_SHARE = 0.02;
const EDGE_SHARE = 0.06;
const SWIPE_SHARE = 0.25;

const playback = (action: string, label: string, image: Icon) =>
  `<button data-play="${action}" aria-label="${label}">${icon(image)}</button>`;

const controls = `
  ${playback("previous", "Previous", "previous")}
  <button data-play="toggle">${icon("play")}${icon("pause")}</button>
  ${playback("next", "Next", "next")}`;

const song = `<p><strong data-text="track"></strong><span data-text="artist"></span></p>`;

const markup = `
  <section class="ambient">
    <button class="cover" data-open="home" aria-label="Home"></button>
    <div class="corner">
      <div data-text="date"></div>
      <div class="row">
        <time data-text="time"></time>
        <div>
          <button class="weather" data-open="forecast" aria-label="Weather"><span data-icon></span><span data-text="temperature"></span></button>
        </div>
      </div>
    </div>
    <p class="caption"><span data-text="place"></span><span data-text="taken"></span></p>
  </section>
  <section class="home">
    <div class="tabs"><div><strong data-text="day"></strong><span aria-hidden="true">Home control</span><span aria-hidden="true">Media</span><span aria-hidden="true">Communicate</span></div><time data-text="time"></time></div>
    <div class="cards">
      <div class="song-card">
        <button class="cover" data-open="spotify" aria-label="Spotify"></button>
        <h3>${icon("spotify")}Spotify</h3>
        <img data-cover alt="" />
        ${song}
        <div class="controls">${controls}</div>
      </div>
      <button class="light-card" role="switch" aria-label="Light">${icon("bulb")}<b></b><strong>Living room</strong></button>
      <button class="weather-card" data-open="forecast" aria-label="Weather"><span data-icon></span><b data-text="temperature"></b><strong data-text="date"></strong></button>
    </div>
  </section>
  <section class="spotify">
    <button class="back" data-open="home" aria-label="Back">${icon("back")}</button>
    <img data-cover alt="" />
    <div>
      <h3>${icon("spotify")}Spotify</h3>
      ${song}
      <div class="scrubber"><i></i></div>
      <p class="times"><span data-text="elapsed"></span><span data-text="length"></span></p>
      <div class="controls">${controls}${playback("like", "Like", "like")}</div>
    </div>
  </section>
  <section class="forecast">
    <button class="cover" data-open="ambient" aria-label="Photo frame"></button>
    <strong data-text="sky"></strong>
    <p class="range">↑ <span data-text="high"></span> ↓ <span data-text="low"></span></p>
    <div><span data-icon></span><b data-text="temperature"></b></div>
  </section>
  <button class="handle" data-open="ambient" aria-label="Photo frame"></button>`;

const usesTwelveHours = new Intl.DateTimeFormat([], {
  hour: "numeric",
}).resolvedOptions().hour12;

const formatDate = (now: Date) =>
  now.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

const formatTime = (now: Date) =>
  now
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: usesTwelveHours ? "h12" : "h23",
    })
    .replace(/ .*/u, "");

const nameDay = (hour: number) =>
  hour < 12 ? "Your morning" : hour < 17 ? "Your afternoon" : "Your evening";

let photoIndex = 0;

export abstract class HubScreen extends LiveScreen {
  protected forecast: Forecast | undefined;
  #isDragged = false;

  protected draw() {
    this.lcd.innerHTML = markup;
    this.find("[role=switch]").ariaChecked = String(
      getComputedStyle(this).colorScheme !== "dark",
    );
  }

  protected async build() {
    this.draw();
    this.showLive();
    this.open("ambient");
    const [forecast] = await Promise.all([
      fetchForecast(),
      this.#showPhoto(0),
      document.fonts.load('1em "Google Sans"'),
    ]);
    this.forecast = forecast;
    this.showLive();
    void document.fonts.load('1em "Google Sans Regular"');
  }

  protected listen(signal: AbortSignal) {
    this.lcd.addEventListener(
      "click",
      (event) => {
        if (event.detail && this.#isDragged) return;
        const { open } =
          (event.target as Element).closest<HTMLElement>("[data-open]")
            ?.dataset ?? {};
        if (!open) return;
        this.open(open as View);
        this.find(`.${open} [data-open]`).focus({ preventScroll: true });
      },
      { signal },
    );
    this.lcd.addEventListener("pointerdown", (event) => this.#swipe(event), {
      signal,
    });
    const rotation = setInterval(() => {
      if (this.dataset.view === "ambient" && allowsMotion())
        void this.#showPhoto(1);
    }, PHOTO_MS);
    signal.addEventListener("abort", () => clearInterval(rotation));
  }

  protected showLive() {
    this.showAir((this.forecast && readForecast(this.forecast)) ?? renderedAir);
  }

  protected showAir({ temperature, weatherCode, isDay }: Air) {
    this.setText("temperature", `${temperature}°`);
    for (const holder of this.lcd.querySelectorAll("[data-icon]"))
      holder.innerHTML = weatherIcon(weatherCode, isDay);
    this.setText("sky", nameSky(weatherCode, isDay));
    this.find(".range").hidden = !this.forecast;
    if (!this.forecast) return;
    const temperatures = this.forecast.weather.temperature;
    this.setText("high", `${Math.round(Math.max(...temperatures))}°`);
    this.setText("low", `${Math.round(Math.min(...temperatures))}°`);
  }

  protected open(view: View) {
    if (view === "forecast")
      this.find(".forecast .cover").dataset.open =
        this.dataset.view === "home" ? "home" : "ambient";
    this.dataset.view = view;
    for (const section of this.lcd.querySelectorAll("section"))
      section.inert = section.className !== view;
    this.find(".handle").inert = view === "ambient";
  }

  protected showTime(now: Date) {
    this.setText("date", formatDate(now));
    this.setText("time", formatTime(now));
    this.setText("day", nameDay(now.getHours()));
    if (now.getMinutes() === 0) this.refresh();
  }

  protected refresh() {
    this.showLive();
  }

  protected rest() {
    this.open("ambient");
  }

  protected close(card: HTMLElement) {
    this.open(
      (card.querySelector<HTMLElement>(":scope > [data-open]")?.dataset.open ??
        "ambient") as View,
    );
  }

  async #showPhoto(by: number) {
    photoIndex = (photoIndex + by + photos.length) % photos.length;
    const { src, place, date } = photos[photoIndex]!;
    const current = this.lcd.querySelectorAll(".photo");
    if ([...current].at(-1)?.getAttribute("src") === src) return;
    const photo = new Image();
    photo.className = "photo";
    photo.alt = "";
    photo.src = src;
    await photo.decode();
    if (photos[photoIndex]!.src !== src) return;
    this.find(".ambient .cover").before(photo);
    this.setText("place", place);
    this.setText("taken", date);
    await animationsEnd(photo);
    current.forEach((old) => old.remove());
  }

  #swipe(start: PointerEvent) {
    this.#isDragged = false;
    const card = (start.target as Element).closest<HTMLElement>(
      ".alert, section",
    );
    if (!card) return;
    const isPhoto = card.matches(".ambient");
    const { left, width } = card.getBoundingClientRect();
    const startShare = (start.clientX - left) / width;
    const share = ({ clientX }: PointerEvent) =>
      (clientX - start.clientX) / width;
    const swipe = new AbortController();
    const { signal } = swipe;
    addEventListener(
      "pointermove",
      (event) => {
        if (Math.abs(share(event)) > DRAG_SHARE) this.#isDragged = true;
        if (isPhoto || !this.#isDragged) return;
        card.classList.add("dragged");
        card.style.setProperty("--swiped", `${Math.max(0, share(event))}`);
      },
      { signal },
    );
    const finish = (event: PointerEvent) => {
      swipe.abort();
      card.classList.remove("dragged");
      card.style.removeProperty("--swiped");
      if (event.type !== "pointerup" || Math.abs(share(event)) < SWIPE_SHARE)
        return;
      const isBack = share(event) > 0;
      const fromEdge = isBack ? startShare : 1 - startShare;
      if (isPhoto && fromEdge < EDGE_SHARE) this.open("home");
      else if (isPhoto) void this.#showPhoto(isBack ? -1 : 1);
      else if (isBack) this.close(card);
    };
    addEventListener("pointerup", finish, { signal });
    addEventListener("pointercancel", finish, { signal });
  }
}

addStyle(css);
