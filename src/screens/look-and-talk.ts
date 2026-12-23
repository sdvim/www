import type { Air } from "./air";
import { HubScreen } from "./hub/hub";
import { nameSky } from "./hub/weather-icon";
import { addStyle, waitUntil, type Demo } from "./live-screen";
import css from "./look-and-talk.css?inline";
import { animateSpeech, animateThinking, dots } from "./look-and-talk/dots";
import dotsCss from "./look-and-talk/dots.css?inline";
import { player } from "./player";
import { allowsMotion } from "../scripts/motion";

type Stage =
  | "away"
  | "seen"
  | "ready"
  | "listening"
  | "transcribing"
  | "processing"
  | "answering"
  | "answered";
const plateStages: Stage[] = ["transcribing", "processing", "answering"];
type Command = { words: string; respond: () => void };

const AWAY_MS = 3_000;
const SEEN_MS = 1_100;
const READY_MS = 4_500;
const LISTENING_MS = 1_000;
const WORD_MS = 300;
const PROCESSING_MS = 2_000;
const PLATE_MS = 2_600;
const ANSWER_MS = 3_500;

const markup = `
  <section class="forecast">
    <button class="cover" data-open="ambient" aria-label="Photo frame"></button>
    <strong data-text="sky"></strong>
    <p class="range">↑ <span data-text="high"></span> ↓ <span data-text="low"></span></p>
    <div><span data-icon></span><b data-text="temperature"></b></div>
  </section>`;

const assistant = `
  <div class="plate">
    <span class="dots">${dots}</span>
    <svg viewBox="0 0 111 100"><circle cx="30" cy="30" r="30" fill="#4285f4"/><circle cx="80" cy="45" r="15" fill="#ea4335"/><circle cx="80" cy="82" r="17.5" fill="#fbbc05"/><circle cx="103" cy="27" r="7.5" fill="#34a853"/></svg>
    <p aria-live="polite"><span data-text="words"></span><i data-text="newest"></i></p>
  </div>
  <img class="face" src="/head.webp?v=2" alt="" />
  <button class="talk" aria-label="Talk"></button>`;

class LookAndTalk extends HubScreen {
  #turn = new AbortController();
  #motion: Animation[] = [];
  #asked = 0;
  #commands: Command[] = [
    {
      words: "What’s the weather",
      respond: () => this.open("forecast"),
    },
    {
      words: "Turn off the lights",
      respond: () => {
        this.open("home");
        this.find("[role=switch][aria-checked=true]")?.click();
      },
    },
    {
      words: "Play Somewhere in Between",
      respond: () => {
        this.open("spotify");
        player.play(0);
      },
    },
    {
      words: "Turn on the lights",
      respond: () => {
        this.open("home");
        this.find("[role=switch][aria-checked=false]")?.click();
      },
    },
  ];

  protected draw() {
    super.draw();
    this.find(".handle").insertAdjacentHTML("beforebegin", markup);
    this.find(".handle").insertAdjacentHTML("afterend", assistant);
    this.#enter("ready");
  }

  protected listen(signal: AbortSignal) {
    super.listen(signal);
    this.find(".talk").addEventListener("click", () => void this.#talk(), {
      signal,
    });
    signal.addEventListener("abort", () => this.#turn.abort());
  }

  protected showAir(air: Air) {
    super.showAir(air);
    this.setText("sky", nameSky(air.weatherCode, air.isDay));
    this.find(".range").hidden = !this.forecast;
    if (!this.forecast) return;
    const { temperature } = this.forecast.weather;
    this.setText("high", `${Math.round(Math.max(...temperature))}°`);
    this.setText("low", `${Math.round(Math.min(...temperature))}°`);
  }

  protected takeOver() {
    if (this.dataset.mode !== "user") this.#enter("ready");
    super.takeOver();
  }

  protected rest() {
    super.rest();
    this.#turn.abort();
    this.#enter("ready");
  }

  protected async perform({ wait }: Demo) {
    await wait(READY_MS);
    await this.#ask(this.#commands[0]!, wait);
    this.open("ambient");
    await wait(AWAY_MS);
    this.#enter("seen");
    await wait(SEEN_MS);
    this.#enter("ready");
  }

  async #talk() {
    this.#turn.abort();
    this.#turn = new AbortController();
    if (this.dataset.stage !== "ready") return this.#enter("ready");
    const command = this.#commands[this.#asked++ % this.#commands.length]!;
    await this.#ask(command, waitUntil(this.#turn.signal)).then(
      () => this.#enter("ready"),
      () => {},
    );
  }

  async #ask({ words, respond }: Command, wait: Demo["wait"]) {
    this.#enter("listening");
    await wait(LISTENING_MS);
    this.#enter("transcribing");
    const spoken = words.split(" ");
    for (const [i, word] of spoken.entries()) {
      this.setText("words", spoken.slice(0, i).join(" ").concat(" "));
      this.setText("newest", word);
      await wait(WORD_MS);
    }
    this.setText("words", words);
    this.setText("newest", "");
    this.#enter("processing");
    await wait(PROCESSING_MS);
    if (this.dataset.mode === "user") this.takeOver();
    this.#enter("answering");
    respond();
    await wait(PLATE_MS);
    this.#enter("answered");
    await wait(ANSWER_MS);
    this.#enter("away");
    this.find(".plate").getBoundingClientRect();
  }

  #enter(stage: Stage) {
    const animate = {
      listening: animateSpeech,
      transcribing: animateSpeech,
      processing: animateThinking,
    };
    this.#motion.forEach((animation) => animation.cancel());
    this.#motion =
      stage in animate && allowsMotion()
        ? animate[stage as keyof typeof animate](this.find(".dots"))
        : [];
    this.dataset.stage = stage;
    this.classList.toggle("heard", plateStages.includes(stage));
  }
}

addStyle(css + dotsCss);
customElements.define("look-and-talk-screen", LookAndTalk);
