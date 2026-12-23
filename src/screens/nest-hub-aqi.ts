import {
  ALERT_ABOVE,
  fetchForecast,
  findTier,
  placeOnScale,
  readForecast,
  readScale,
  renderedAir,
  simulateAir,
  tiers,
  type Air,
  type Forecast,
} from "./air";
import css from "./nest-hub-aqi.css?inline";
import { weatherIcon } from "./weather-icon";
import { flipMedia } from "../scripts/light";
import { allowsMotion, prefers } from "../scripts/motion";

type View = "ambient" | "report";

const HANDS_OFF_MS = 10_000;
const AMBIENT_MS = 6_000;
const READ_MS = 2_200;
const TAP_MS = 450;
const DRAG_STEP_MS = 420;
const SWIPE_SHARE = 0.25;

const scale = `<span class="scale">${tiers.map(({ color }) => `<i style="background:${color}"></i>`).join("")}</span>`;

const markup = `
  <section class="ambient">
    <div class="corner">
      <div data-text="date"></div>
      <div class="row">
        <time data-text="time"></time>
        <div>
          <div class="weather"><span data-icon></span><span data-text="temperature"></span></div>
          <button class="badge" data-open="report"></button>
        </div>
      </div>
    </div>
    <button class="alert" data-open="report">
      <span>Air quality</span><strong data-text="tier"></strong>
      <span class="pointer"><b data-text="aqi"></b></span>${scale}
    </button>
  </section>
  <section class="report">
    <div class="card reading">
      <button class="back" data-open="ambient"><svg viewBox="0 0 24 24"><path d="M20 12H5m7-7-7 7 7 7"/></svg>Air quality</button>
      <output><b data-text="aqi"></b><strong data-text="tier"></strong></output>
      <p data-text="advice"></p>
      <span class="pointer"><b></b></span>${scale}
    </div>
    <div class="card hours">
      <h2>Next 8 hours</h2>
      <ol aria-hidden="true"></ol>
      <input type="range" min="0" max="7" value="0" aria-label="Hour" />
    </div>
  </section>
  <i class="handle"></i>`;

const tierGradient = `linear-gradient(90deg, ${tiers
  .map(
    ({ color, max }, i) =>
      `${color} ${i ? placeOnScale(tiers[i - 1]!.max) * 100 : 0}% ${placeOnScale(max) * 100}%`,
  )
  .join()})`;

const sliderMarkup = `
  <button aria-pressed="true">Live</button>
  <input type="range" min="0" max="1" step="0.005" aria-label="Air quality index" />`;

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

const formatHour = (now: Date, offset: number) =>
  offset === 0
    ? "Now"
    : new Date(now.getTime() + offset * 3_600_000)
        .toLocaleTimeString("en-US", {
          hour: "numeric",
          hourCycle: usesTwelveHours ? "h12" : "h23",
        })
        .replace(/\s/u, " ");

const systemScheme = () => (prefers("color-scheme: dark") ? "dark" : "light");

class NestHubAqi extends HTMLElement {
  #air: Air = renderedAir;
  #forecast: Forecast | undefined;
  #lcd = document.createElement("div");
  #slider = document.createElement("div");
  #finger = document.createElement("i");
  #life = new AbortController();
  #demo = new AbortController();
  #handsOff = 0;
  #ready: Promise<void> | undefined;

  connectedCallback() {
    this.#ready ??= this.#build();
    this.#life = new AbortController();
    const { signal } = this.#life;
    for (const type of ["pointermove", "pointerdown", "keydown", "focusin"]) {
      this.#lcd.addEventListener(type, () => this.#takeOver(), { signal });
    }
    this.#lcd.addEventListener(
      "click",
      ({ target }) => {
        const button = (target as Element).closest<HTMLElement>("[data-open]");
        if (!button) return;
        this.#open(button.dataset.open as View);
        this.#find(`.${this.dataset.view} [data-open]`).focus();
      },
      { signal },
    );
    this.#slider.addEventListener("input", () => this.#simulate(), { signal });
    this.#slider.querySelector("button")?.addEventListener(
      "click",
      () => {
        this.#takeOver();
        this.#showLive();
      },
      { signal },
    );
    this.#find(".report").addEventListener(
      "pointerdown",
      (event) => this.#swipe(event),
      { signal },
    );
    this.#hourInput.addEventListener("input", () => this.#showReading(), {
      signal,
    });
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

  #find = <E extends HTMLElement>(selector: string) =>
    this.#lcd.querySelector<E>(selector)!;

  get #hourInput() {
    return this.#find<HTMLInputElement>("input");
  }

  #setText(name: string, text: string) {
    for (const element of this.#lcd.querySelectorAll(`[data-text="${name}"]`)) {
      element.textContent = text;
    }
  }

  async #build() {
    this.#lcd.className = "lcd";
    this.#lcd.innerHTML = markup;
    this.#finger.className = "finger";
    this.#slider.className = "aqi-slider";
    this.#slider.innerHTML = sliderMarkup;
    this.#slider.style.setProperty("--tiers", tierGradient);
    this.append(this.#lcd, this.#slider);
    this.#showLive();
    this.#open("ambient");
    const plate = this.querySelector("template")!;
    if (getComputedStyle(this).colorScheme !== systemScheme()) {
      flipMedia(plate.content);
    }
    plate.replaceWith(plate.content);
    const [forecast] = await Promise.all([
      fetchForecast(),
      this.querySelector("img")!.decode(),
      document.fonts.load('1em "Google Sans"'),
    ]);
    this.#forecast = forecast;
    this.#slider.querySelector("button")!.hidden = !forecast;
    this.#showLive();
    this.classList.add("ready");
  }

  #showLive() {
    const air = (this.#forecast && readForecast(this.#forecast)) ?? renderedAir;
    this.#showAir(air);
    this.#markLive(true);
    this.#slider.querySelector("input")!.valueAsNumber = placeOnScale(
      air.aqi[0]!,
    );
    this.#describeSlider();
  }

  #simulate() {
    this.#takeOver();
    const place = this.#slider.querySelector("input")!.valueAsNumber;
    this.#showAir(simulateAir(this.#air, readScale(place)));
    this.#markLive(false);
    this.#describeSlider();
  }

  #markLive(isLive: boolean) {
    this.#slider.querySelector("button")!.ariaPressed = String(isLive);
  }

  #describeSlider() {
    const aqi = this.#air.aqi[0]!;
    this.#slider.querySelector("input")!.ariaValueText =
      `${aqi}, ${findTier(aqi).name}`;
  }

  #showAir(air: Air) {
    this.#air = air;
    const now = air.aqi[0]!;
    this.#lcd.classList.toggle("alerting", now > ALERT_ABOVE);
    this.#find(".alert").inert = now <= ALERT_ABOVE;
    this.#find(".badge").textContent = `${now} AQI`;
    this.#setText("temperature", `${air.temperature}°`);
    this.#find("[data-icon]").innerHTML = weatherIcon(
      air.weatherCode,
      air.isDay,
    );
    this.#showHours();
    this.#showReading();
  }

  #showHours() {
    const now = new Date();
    const { max } = findTier(Math.max(...this.#air.aqi));
    this.#find("ol").innerHTML = this.#air.aqi
      .map(
        (aqi, i) =>
          `<li style="--share:${Math.min(aqi / max, 1)};--color:${findTier(aqi).color}"><b>${aqi}</b><i></i>${formatHour(now, i)}</li>`,
      )
      .join("");
  }

  #showReading() {
    const hour = this.#hourInput.valueAsNumber;
    const aqi = this.#air.aqi[hour]!;
    const { name, advice, color, tint, accent } = findTier(aqi);
    this.#setText("aqi", `${aqi}`);
    this.#setText("tier", name);
    this.#setText("advice", advice);
    this.#lcd.style.cssText = `--color:${color};--tint:${tint};--accent:${accent};--place:${placeOnScale(aqi)}`;
    this.#hourInput.ariaValueText = `${aqi} AQI, ${name}`;
    this.#find("ol .picked")?.classList.remove("picked");
    this.#find(`li:nth-child(${hour + 1})`).classList.add("picked");
  }

  #pickHour(hour: number) {
    this.#hourInput.valueAsNumber = hour;
    this.#showReading();
  }

  #open(view: View) {
    this.dataset.view = view;
    this.#pickHour(0);
    this.#find(".ambient").inert = view !== "ambient";
    this.#find(".report").inert = view !== "report";
  }

  #tick() {
    if (this.#life.signal.aborted) return;
    const now = new Date();
    this.#setText("date", formatDate(now));
    this.#setText("time", formatTime(now));
    if (now.getMinutes() === 0) {
      if (this.#slider.querySelector("[aria-pressed=true]")) this.#showLive();
      else this.#showHours();
    }
    setTimeout(() => this.#tick(), 60_000 - (now.getTime() % 60_000));
  }

  #takeOver() {
    this.#demo.abort();
    this.#finger.remove();
    this.dataset.mode = "user";
    clearTimeout(this.#handsOff);
    this.#handsOff = window.setTimeout(() => {
      this.#open("ambient");
      void this.#play();
    }, HANDS_OFF_MS);
  }

  #swipe(start: PointerEvent) {
    const report = this.#find(".report");
    if ((start.target as Element).closest("input")) return;
    const { width } = this.#lcd.getBoundingClientRect();
    const share = ({ clientX }: PointerEvent) =>
      Math.max(0, (clientX - start.clientX) / width);
    const swipe = new AbortController();
    const { signal } = swipe;
    addEventListener(
      "pointermove",
      (event) => {
        report.classList.add("dragged");
        report.style.setProperty("--swiped", `${share(event)}`);
      },
      { signal },
    );
    const finish = (event: PointerEvent) => {
      swipe.abort();
      report.classList.remove("dragged");
      report.style.removeProperty("--swiped");
      if (event.type === "pointerup" && share(event) > SWIPE_SHARE) {
        this.#open("ambient");
      }
    };
    addEventListener("pointerup", finish, { signal });
    addEventListener("pointercancel", finish, { signal });
  }

  async #play() {
    this.dataset.mode = "idle";
    if (!allowsMotion()) return;
    this.#demo = new AbortController();
    const { signal } = this.#demo;
    const wait = (ms: number) =>
      new Promise<void>((done, stop) => {
        const timer = setTimeout(done, ms);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          stop(signal.reason);
        });
      });
    const press = async (selector: string) => {
      this.#find(selector).append(this.#finger);
      await wait(TAP_MS);
    };
    try {
      while (true) {
        this.dataset.mode = "idle";
        await wait(AMBIENT_MS);
        this.dataset.mode = "demo";
        await press(".badge");
        this.#finger.remove();
        this.#open("report");
        await wait(READ_MS);
        for (let hour = 1; hour < this.#air.aqi.length; hour++) {
          this.#pickHour(hour);
          this.#find(`li:nth-child(${hour + 1})`).append(this.#finger);
          await wait(DRAG_STEP_MS);
        }
        this.#finger.remove();
        await wait(READ_MS);
        await press(".report");
        this.#open("ambient");
        await wait(TAP_MS);
        this.#finger.remove();
      }
    } catch (reason) {
      if (!signal.aborted) throw reason;
    }
  }
}

const style = document.createElement("style");
style.textContent = css;
document.head.append(style);
customElements.define("nest-hub-aqi-screen", NestHubAqi);
