import {
  ALERT_ABOVE,
  findTier,
  placeOnScale,
  readScale,
  renderedAir,
  simulateAir,
  tiers,
  type Air,
} from "./air";
import { icon } from "./hub/icons";
import { HubScreen, type View } from "./hub/hub";
import { addStyle, type Demo } from "./live-screen";
import { drawMap } from "./map";
import css from "./nest-hub-aqi.css?inline";

const AMBIENT_MS = 6_000;
const READ_MS = 2_200;
const LEAVE_MS = 450;

const rankTier = (aqi: number) => tiers.indexOf(findTier(aqi));

function readDismissedTier() {
  const { day, tier } = JSON.parse(localStorage.dismissedAir ?? "{}");
  return day === new Date().toDateString() ? tier : 0;
}

const scale = `<span class="scale">${tiers.map(({ color }) => `<i style="background:${color}"></i>`).join("")}</span>`;

const badge = `<button class="badge" data-open="report"></button>`;

const alertCard = `
  <button class="alert" data-open="report">
    <span>Air quality</span><strong data-text="tier"></strong>
    <span class="pointer"><b data-text="aqi"></b></span>${scale}
  </button>`;

const report = `
  <section class="report">
    <div class="reading">
      <button class="back" data-open="ambient">${icon("back")}Air quality</button>
      <output><b data-text="aqi"></b><strong data-text="tier"></strong></output>
      <span class="spot"></span>${scale}
      <div class="stations"></div>
      <small data-text="source"></small>
    </div>
    <div class="map" aria-hidden="true"><div class="tiles"></div><div class="pins"></div><small>© OpenStreetMap</small></div>
  </section>`;

const tierGradient = `linear-gradient(90deg, ${tiers
  .map(
    ({ color, max }, i) =>
      `${color} ${i ? placeOnScale(tiers[i - 1]!.max) * 100 : 0}% ${placeOnScale(max) * 100}%`,
  )
  .join()})`;

const sliderMarkup = `
  <button aria-pressed="true">Live</button>
  <input type="range" min="0" max="1" step="0.005" aria-label="Air quality index" />`;

class NestHubAqi extends HubScreen {
  #air: Air = renderedAir;
  #slider = document.createElement("div");

  protected listen(signal: AbortSignal) {
    super.listen(signal);
    this.#slider.addEventListener("input", () => this.#simulate(), { signal });
    this.#slider.querySelector("button")?.addEventListener(
      "click",
      () => {
        this.takeOver();
        this.showLive();
      },
      { signal },
    );
    this.find(".stations").addEventListener("toggle", () => this.#markPin(), {
      signal,
      capture: true,
    });
  }

  protected async build() {
    this.#slider.className = "aqi-slider";
    this.#slider.innerHTML = sliderMarkup;
    this.#slider.style.setProperty("--tiers", tierGradient);
    this.append(this.#slider);
    await super.build();
    this.#slider.querySelector("button")!.hidden = !this.forecast;
  }

  protected draw() {
    super.draw();
    this.find(".weather").insertAdjacentHTML("afterend", badge);
    this.find(".ambient").insertAdjacentHTML("beforeend", alertCard);
    this.find(".handle").insertAdjacentHTML("beforebegin", report);
  }

  protected showLive() {
    super.showLive();
    this.#markLive(true);
    this.#slider.querySelector("input")!.valueAsNumber = placeOnScale(
      this.#air.stations[0]!.aqi,
    );
    this.#describeSlider();
  }

  #simulate() {
    this.takeOver();
    const place = this.#slider.querySelector("input")!.valueAsNumber;
    this.showAir(simulateAir(this.#air, readScale(place)));
    this.#markLive(false);
    this.#describeSlider();
  }

  #markLive(isLive: boolean) {
    this.#slider.querySelector("button")!.ariaPressed = String(isLive);
  }

  #describeSlider() {
    const { aqi } = this.#air.stations[0]!;
    this.#slider.querySelector("input")!.ariaValueText =
      `${aqi}, ${findTier(aqi).name}`;
  }

  protected showAir(air: Air) {
    super.showAir(air);
    this.#air = air;
    const { aqi } = air.stations[0]!;
    const { name, color, tint, accent } = findTier(aqi);
    if (aqi <= ALERT_ABOVE) delete localStorage.dismissedAir;
    this.#showAlert(aqi > ALERT_ABOVE && rankTier(aqi) > readDismissedTier());
    this.find(".badge").textContent = `${aqi} AQI`;
    this.setText("aqi", `${aqi}`);
    this.setText("tier", name);
    this.setText("source", air.source);
    const colors = { color, tint, accent, place: `${placeOnScale(aqi)}` };
    for (const [name, value] of Object.entries(colors))
      this.lcd.style.setProperty(`--${name}`, value);
    this.#showStations();
    if (this.dataset.view === "report") this.#showMap();
  }

  #showAlert(isShown: boolean) {
    const alert = this.find(".alert");
    this.lcd.classList.toggle("alerting", isShown);
    alert.inert = !isShown;
    if (isShown) alert.classList.remove("swept");
  }

  #dismissAlert() {
    localStorage.dismissedAir = JSON.stringify({
      day: new Date().toDateString(),
      tier: rankTier(this.#air.stations[0]!.aqi),
    });
    this.#showAlert(false);
  }

  protected close(card: HTMLElement) {
    if (!card.matches(".alert")) return super.close(card);
    card.classList.add("swept");
    this.#dismissAlert();
  }

  #showStations() {
    const stations = this.find(".stations");
    const names = this.#air.stations.map(({ name }) => name);
    const openName = stations.querySelector("[open] span")?.textContent;
    const opened = Math.max(0, names.indexOf(openName ?? ""));
    stations.replaceChildren(
      ...this.#air.stations.map(({ name, aqi }, i) => {
        const tier = findTier(aqi);
        const station = document.createElement("details");
        station.name = "station";
        station.style.setProperty("--color", tier.color);
        station.innerHTML = `<summary><span></span>${tier.name}<b>${aqi}</b></summary><p>${tier.advice}</p>`;
        station.querySelector("span")!.textContent = name;
        station.open = i === opened;
        return station;
      }),
    );
  }

  #showMap() {
    const { tiles, pins } = drawMap(this.#air.stations);
    const layer = this.find(".tiles");
    const place = tiles[0]!.src + tiles[0]!.x;
    if (layer.dataset.place !== place) {
      layer.dataset.place = place;
      layer.innerHTML = tiles
        .map(
          ({ src, x, y }) =>
            `<img src="${src}" alt="" style="left:${x}px;top:${y}px" />`,
        )
        .join("");
    }
    this.find(".pins").innerHTML = pins
      .map(({ x, y }, i) => {
        const { aqi } = this.#air.stations[i]!;
        return `<b style="left:${x}px;top:${y}px;--color:${findTier(aqi).color}">${aqi}</b>`;
      })
      .join("");
    this.#markPin();
  }

  #openStation(position: number) {
    this.find<HTMLDetailsElement>(`details:nth-child(${position})`).open = true;
  }

  #markPin() {
    const opened = [...this.lcd.querySelectorAll("details")].findIndex(
      ({ open }) => open,
    );
    this.lcd
      .querySelectorAll(".pins b")
      .forEach((pin, i) => pin.classList.toggle("picked", i === opened));
  }

  protected open(view: View) {
    super.open(view);
    if (view !== "report") return;
    if (this.lcd.matches(".alerting") && this.dataset.mode === "user")
      this.#dismissAlert();
    this.#openStation(1);
    this.#showMap();
  }

  protected refresh() {
    if (this.#slider.querySelector("[aria-pressed=true]")) super.refresh();
  }

  protected async perform({ wait, press }: Demo) {
    await wait(AMBIENT_MS);
    await press(".badge");
    this.open("report");
    await wait(READ_MS);
    for (let i = 2; i <= this.#air.stations.length; i++) {
      await press(`details:nth-child(${i}) summary`);
      this.#openStation(i);
      await wait(READ_MS);
    }
    await press(".report");
    this.open("ambient");
    await wait(LEAVE_MS);
  }
}

addStyle(css);
customElements.define("nest-hub-aqi-screen", NestHubAqi);
