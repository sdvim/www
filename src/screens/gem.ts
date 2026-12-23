import css from "./gem.css?inline";
import {
  conversation,
  predictWords,
  readAgenda,
  receiveMails,
  type Mail,
} from "./gem/content";
import { icon, type Icon } from "./gem/icons";
import lockWallpaper from "./gem/lock.webp?url&no-inline";
import waves from "./gem/waves.avif?url&no-inline";
import { addStyle, LiveScreen, waitUntil, type Demo } from "./live-screen";
import { allowsMotion } from "../scripts/motion";

type View =
  | "asleep"
  | "lock"
  | "home"
  | "spotify"
  | "messages"
  | "camera"
  | "mail"
  | "calendar";

const UI_WIDTH = 1080;
const PULL_DISTANCE = 60;
const DRAG_SLOP = 5;
const LOCK_MS = 6_000;
const READ_MS = 2_200;
const KEY_HOLD_MS = 70;
const ANSWER_MS = 1_600;
const DAYS_SHOWN = 14;
const WAVE_FRAMES = 52;
const WAVE_FRAME_MS = 1_000;
const WAVE_PAINT_MS = 100;

const tile = (app: string, image: Icon, content = "", opens = false) => `
  <div class="tile ${app.toLowerCase()}-tile">
    ${opens ? `<button class="cover" data-open="${app.toLowerCase()}" aria-label="${app}"></button>` : ""}
    <h3>${icon(image)}<span>${app}</span></h3>${content}
  </div>`;

const pressable = (action: string, label: string, image: Icon) =>
  `<button data-do="${action}" aria-label="${label}">${icon(image)}</button>`;

const playback = (action: string, label: string, image: Icon) =>
  `<button data-play="${action}" aria-label="${label}">${icon(image)}</button>`;

const controls = `
  ${playback("previous", "Previous", "skipBack")}
  <button data-play="toggle">${icon("play")}${icon("pause")}</button>
  ${playback("next", "Next", "skipForward")}`;

const layers = {
  letters: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
  numbers: ["1234567890", "/@#$%&-+()", "*”’:;!?"],
};
type Layer = keyof typeof layers;

const keysOf = (row: string) =>
  [...row].map((key) => `<button data-key="${key}">${key}</button>`).join("");

const drawLayer = (layer: Layer) => {
  const [top, middle, bottom] = layers[layer] as [string, string, string];
  return `
    <div>${keysOf(top)}</div>
    <div>${keysOf(middle)}</div>
    <div>${pressable("shift", "Shift", "shift")}${keysOf(bottom)}${pressable("erase", "Delete", "erase")}</div>`;
};

const markup = `
  <section class="lock">
    <button class="cover" data-do="unlock" aria-label="Unlock"></button>
    <time data-text="digits"></time>
    <div class="today">
      <span data-text="weekday"></span><span data-text="date"></span>
      <svg viewBox="0 0 57 18"><path d="M0 11h4v7H0zM7 8h4v10H7z"/><path opacity=".3" d="M14 4h4v14h-4zM21 0h4v18h-4z"/><rect x="33" y="3" width="21" height="13" rx="3"/><path d="M55 7h2v5h-2z"/><path fill="#4cd964" d="m45 5-6 5h4l-1 4 6-5h-4z"/></svg>
    </div>
    <button class="shortcut" data-open="camera" aria-label="Camera">${icon("camera")}</button>
    <button class="notification" data-open="messages" hidden>
      <span>${icon("messages")}Messages<small>now</small></span>
      <strong>Message from Visitor</strong>${conversation.question}
    </button>
  </section>
  <canvas width="54" height="14"></canvas>
  <section class="home">
    <div class="tiles" data-drag>
      <div class="tile clock"><i></i><i></i><i></i><b>LTE+</b><b><svg viewBox="0 0 12 20"><path d="M4 0h6L8 7h4L4 20l1-9H0z"/></svg></b><small>JIO</small></div>
      ${tile("Spotify", "spotify", `<img data-cover alt="" /><p><strong data-text="track"></strong><span data-text="artist"></span></p><div class="player">${controls}</div>`, true)}
      ${tile("Messages", "messages", `<div class="latest"><p>Visitor<span data-text="latest"></span></p></div>`, true)}
      ${tile("Camera", "cameraApp", "", true)}
      ${tile("Mail", "mail", `<div class="latest"></div>`, true)}
      ${tile("Calendar", "calendar", "", true)}
      ${tile("Instagram", "instagram")}
    </div>
  </section>
  <section class="spotify">
    <img data-cover alt="" />
    <div class="song">
      <div class="bar"><p><strong data-text="track"></strong><span data-text="artist"></span></p>${playback("like", "Like", "like")}${icon("more")}</div>
      <div class="scrubber"><i></i></div>
      <p class="times"><span data-text="elapsed"></span><span data-text="length"></span></p>
      <div class="player">${icon("shuffle")}${icon("repeat")}${icon("queue")}${icon("devices")}${controls}</div>
    </div>
  </section>
  <section class="messages">
    <div class="thread">
      <div class="bubbles" data-drag></div>
      <div class="compose">
        <p><span data-text="draft"></span><i></i></p>
        ${pressable("send", "Send", "send")}
        <b>V</b>
      </div>
    </div>
    <div class="keyboard">
      <div class="media">${icon("mic")}${icon("smile")}${icon("gallery")}${icon("camera")}</div>
      <div class="words"></div>
      <div class="layer"></div>
      <div><button data-do="switch"></button>${keysOf(",")}<button data-key=" " aria-label="Space"></button>${keysOf(".")}${pressable("send", "Enter", "enter")}</div>
    </div>
  </section>
  <section class="camera"></section>
  <section class="mail">
    <div>
      <div class="bar"><p>Essential<strong>Inbox</strong></p><span class="round">${icon("add")}</span></div>
      <ul data-drag></ul>
    </div>
    <div class="message">
      <div class="bar">${icon("expand")}${icon("reply")}${pressable("delete", "Delete", "trash")}${icon("more")}</div>
      <p></p>
      <div class="replies"></div>
    </div>
  </section>
  <section class="calendar">
    <div class="bar"><button class="round" data-do="today" aria-label="Today">${icon("calendar")}</button><div class="days" data-drag></div><strong data-text="month"></strong><span class="round">${icon("add")}</span><span class="round">${icon("more")}</span></div>
    <ul data-drag></ul>
    <div class="event" data-drag></div>
  </section>
  <i class="handle"></i>
  <button class="pull" data-open="home" aria-label="Home"><i>${icon("home")}</i></button>
  <button class="pull" data-open="home" aria-label="Back"><i>${icon("back")}</i></button>
  <i class="lens"></i>`;

const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleDateString("en-US", options);

const twoDigits = (value: number) => String(value).padStart(2, "0");

class Gem extends LiveScreen {
  #mails: Mail[] = [];
  #mail = 0;
  #days: Date[] = [];
  #day = 0;
  #event = 0;
  #answers = new Map<string, string>();
  #waves = new Image();
  #draft = "";
  #isShifted = true;
  #layer: Layer = "letters";
  #answer = new AbortController();
  #camera = new AbortController();

  protected async build() {
    this.lcd.innerHTML = markup;
    this.lcd.style.setProperty("--wallpaper", `url(${lockWallpaper})`);
    const power = document.createElement("button");
    power.className = "power";
    power.ariaLabel = "Power";
    power.dataset.do = "power";
    this.append(power);
    this.rest();
    this.showPlayer();
    this.#waves.src = waves;
    await Promise.all([
      document.fonts.load('1em "Google Sans Flex"'),
      ...[this.#waves, ...this.lcd.querySelectorAll("img")].map((image) =>
        image.decode(),
      ),
    ]);
    this.#paintWaves(0);
  }

  protected listen(signal: AbortSignal) {
    this.addEventListener("click", ({ target }) => this.#handle(target), {
      signal,
    });
    this.lcd.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target as Element;
        const pull = target.closest<HTMLElement>(".pull");
        const strip = target.closest<HTMLElement>("[data-drag]");
        if (pull) this.#pull(pull, event);
        else if (strip && event.pointerType === "mouse")
          this.#drag(strip, event);
      },
      { signal },
    );
    const seconds = setInterval(() => this.#turnHands(new Date()), 1_000);
    const start = performance.now();
    const wallpaper = setInterval(() => {
      if (this.dataset.view === "home" && allowsMotion())
        this.#paintWaves((performance.now() - start) / WAVE_FRAME_MS);
    }, WAVE_PAINT_MS);
    signal.addEventListener("abort", () => {
      clearInterval(seconds);
      clearInterval(wallpaper);
      this.#camera.abort();
    });
  }

  protected showTime(now: Date) {
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    this.#turnHands(now);
    this.setText(
      "digits",
      `${twoDigits(now.getHours() % 12 || 12)} ${twoDigits(now.getMinutes())}`,
    );
    this.setText("weekday", format(now, { weekday: "long" }));
    this.setText("date", format(now, { month: "long", day: "numeric" }));
    if (this.#days[0]?.getTime() === midnight) return;
    this.#days = Array.from(
      { length: DAYS_SHOWN },
      (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i),
    );
    this.#showDay(0);
  }

  protected rest() {
    this.#open("lock");
    this.find(".tiles").scrollLeft = 0;
    this.#mails = receiveMails();
    this.#showMail(0);
    this.#answer.abort();
    this.lcd.querySelectorAll(".bubble").forEach((bubble) => bubble.remove());
    this.#addBubble(conversation.question);
    this.#switchLayer("letters");
    this.#write("");
  }

  protected async perform({ wait, press }: Demo) {
    const slideTiles = (left: number) =>
      this.find(".tiles").scrollTo({ left, behavior: "smooth" });
    await wait(LOCK_MS);
    await press(".lock");
    this.#act("unlock");
    await wait(READ_MS);
    slideTiles(this.find(".messages-tile").offsetLeft);
    await wait(READ_MS / 2);
    await press("[data-open=mail]");
    this.#open("mail");
    await wait(READ_MS);
    await press(".mail li:nth-child(3)");
    this.#showMail(2);
    await wait(READ_MS);
    await press(".pull");
    this.#open("home");
    await wait(READ_MS / 2);
    slideTiles(0);
    await wait(READ_MS / 2);
    await press("[data-open=spotify]");
    this.#open("spotify");
    await wait(READ_MS * 2.5);
    this.#act("power");
    await wait(READ_MS);
    this.rest();
  }

  protected override async converse({ wait, press }: Demo) {
    const reply = async (text: string) => {
      for (const character of text) {
        const key = this.find(`[data-key="${character.toLowerCase()}"]`);
        key.classList.add("down");
        try {
          await wait(KEY_HOLD_MS);
        } finally {
          key.classList.remove("down");
        }
        this.#type(character.toLowerCase());
        await wait(30 + Math.random() * (character === " " ? 180 : 110));
      }
      await wait(READ_MS / 4);
      await press("[data-do=send]");
      this.#send();
    };
    await wait(READ_MS / 2);
    this.find(".notification").hidden = false;
    await wait(READ_MS);
    await press(".notification");
    this.#open("messages");
    await wait(READ_MS / 2);
    await reply(conversation.reply);
    await wait(READ_MS / 2);
    await this.#receive(conversation.prompt, wait);
    await wait(READ_MS / 2);
    await reply(conversation.explanation);
    await wait(READ_MS * 1.5);
  }

  #open(view: View) {
    this.dataset.from = this.dataset.view;
    this.dataset.view = view;
    this.#camera.abort();
    const shown = view === "asleep" ? "lock" : view;
    if (view === "lock") this.find(".notification").hidden = true;
    for (const section of this.lcd.querySelectorAll("section")) {
      section.inert = section.className !== shown;
    }
    this.lcd.querySelectorAll<HTMLElement>(".pull").forEach((pull, i) => {
      pull.inert = shown === "lock" || (i === 1 && shown === "home");
    });
  }

  #handle(target: EventTarget | null) {
    const button = (target as Element).closest<HTMLElement>(
      "[data-open], [data-do], [data-pick], [data-key]",
    );
    if (!button) return;
    this.takeOver();
    const { open, do: action, pick, index, key } = button.dataset;
    const isKeyboard = button.matches(":focus-visible");
    const keepFocus = (selector: string) => {
      if (isKeyboard) this.find(selector).focus({ preventScroll: true });
    };
    if (open) {
      if (this.dataset.view === open)
        this.find(".tiles").scrollTo({ left: 0, behavior: "smooth" });
      this.#open(open as View);
      if (open === "camera") void this.#openCamera();
      keepFocus(".pull");
    }
    if (key) this.#type(key);
    if (action) this.#act(action);
    if (pick) {
      this.#pick(pick, Number(index));
      keepFocus(`[data-pick="${pick}"][data-index="${index}"]`);
    }
  }

  async #openCamera() {
    this.#camera = new AbortController();
    const { signal } = this.#camera;
    const { openCamera } = await import("./gem/camera");
    if (signal.aborted) return;
    openCamera(
      this.find(".camera"),
      signal,
      () => this.takeOver(),
      () => this.#open("home"),
    );
  }

  #act(action: string) {
    const isAwake = this.dataset.view !== "asleep";
    if (action === "power") this.#open(isAwake ? "asleep" : "lock");
    if (action === "unlock") this.#open(isAwake ? "home" : "lock");
    if (action === "delete") {
      this.#mails.splice(this.#mail, 1);
      this.#showMail(Math.min(this.#mail, this.#mails.length - 1));
    }
    if (action === "today") this.#showDay(0);
    if (action === "shift") this.#shift(!this.#isShifted);
    if (action === "switch")
      this.#switchLayer(this.#layer === "letters" ? "numbers" : "letters");
    if (action === "erase") this.#write(this.#draft.slice(0, -1));
    if (action === "send" && this.#draft.trim()) {
      this.#send();
      this.#answer.abort();
      this.#answer = new AbortController();
      this.#receive(conversation.thanks, waitUntil(this.#answer.signal)).catch(
        () => {},
      );
    }
  }

  #type(key: string) {
    this.#write(this.#draft + (this.#isShifted ? key.toUpperCase() : key));
  }

  #write(draft: string) {
    this.#draft = draft;
    this.setText("draft", draft);
    this.find("[data-do=send]").ariaDisabled = String(!draft.trim());
    this.#shift(/(^|[.!?] )$/.test(draft));
    this.#scrollThread();
  }

  #shift(isShifted: boolean) {
    this.#isShifted = isShifted;
    this.find(".keyboard").classList.toggle("shifted", isShifted);
    this.find("[data-do=shift]").ariaPressed = String(isShifted);
    this.find(".words").innerHTML = this.#predict()
      .map(
        (word, i) =>
          `<button data-pick="word" data-index="${i}">${word}</button>`,
      )
      .join("");
  }

  #predict() {
    const start = this.#draft.match(/[^ ]*$/)![0];
    const isCapital = start ? /^[A-Z]/.test(start) : this.#isShifted;
    return predictWords(start).map((word) =>
      isCapital ? word[0]!.toUpperCase() + word.slice(1) : word,
    );
  }

  #switchLayer(layer: Layer) {
    this.#layer = layer;
    this.find(".layer").innerHTML = drawLayer(layer);
    this.find("[data-do=switch]").textContent =
      layer === "letters" ? "123" : "ABC";
    this.find<HTMLButtonElement>("[data-do=shift]").disabled =
      layer === "numbers";
    this.#shift(this.#isShifted);
  }

  #send() {
    this.#addBubble(this.#draft.trim(), "mine");
    this.#write("");
  }

  async #receive(text: string, wait: Demo["wait"]) {
    const dots = this.#addBubble("", "typing");
    dots.innerHTML = "<i></i><i></i><i></i>";
    try {
      await wait(ANSWER_MS);
    } finally {
      dots.remove();
    }
    this.#addBubble(text);
  }

  #addBubble(text: string, kind = "") {
    const bubble = document.createElement("p");
    bubble.className = `bubble ${kind}`;
    bubble.textContent = text;
    this.find(".bubbles").append(bubble);
    if (text) this.setText("latest", text);
    this.#scrollThread();
    return bubble;
  }

  #scrollThread() {
    const bubbles = this.find(".bubbles");
    bubbles.scrollTop = bubbles.scrollHeight;
  }

  #pick(kind: string, index: number) {
    if (kind === "mail") this.#showMail(index);
    if (kind === "star") {
      const mail = this.#mails[index]!;
      mail.isStarred = !mail.isStarred;
      this.#showMail(this.#mail);
    }
    if (kind === "word")
      this.#write(
        `${this.#draft.replace(/[^ ]*$/, "")}${this.#predict()[index]} `,
      );
    if (kind === "day") this.#showDay(index);
    if (kind === "event") this.#showEvent(index);
    if (kind === "answer") {
      const { day, event } = this.#findEvent();
      const answer = ["Yes", "No", "Maybe"][index]!;
      this.#answers.set(day + event.title, answer);
      this.#showEvent(this.#event);
    }
  }

  #showMail(index: number) {
    this.#mail = index;
    const mail = this.#mails[index];
    if (this.dataset.view === "mail" && mail) mail.isRead = true;
    this.find(".mail ul").innerHTML = this.#mails
      .map(
        ({ from, subject, age, ...mail }, i) => `
          <li class="${mail.isRead ? "read" : ""}" ${i === index ? 'aria-current="true"' : ""}>
            <button class="cover" data-pick="mail" data-index="${i}" aria-label="${from}"></button>
            <p><strong>${from}</strong><span>${subject}</span></p>
            ${mail.hasAttachment ? icon("attachment") : ""}
            <div><button data-pick="star" data-index="${i}" aria-label="Star" aria-pressed="${!!mail.isStarred}">${icon("star")}</button>${age}</div>
          </li>`,
      )
      .join("");
    this.find(".message > p").textContent = mail?.body ?? "All clean!";
    this.find(".replies").innerHTML =
      mail?.replies.map((reply) => `<span>${reply}</span>`).join("") ?? "";
    this.find("[data-do=delete]").inert = !mail;
    this.find(".mail-tile .latest").innerHTML = this.#mails
      .slice(0, 2)
      .map(({ from, subject }) => `<p>${from}<span>${subject}</span></p>`)
      .join("");
  }

  #showDay(index: number) {
    this.#day = index;
    const date = this.#days[index]!;
    this.setText("month", format(date, { month: "short", year: "numeric" }));
    const days = this.find(".days");
    days.innerHTML = this.#days
      .map(
        (day, i) => `
          <button data-pick="day" data-index="${i}" class="${readAgenda(day).length ? "" : "free"}" ${i === index ? 'aria-current="date"' : ""}>
            ${format(day, { weekday: "short" })}<strong>${day.getDate()}</strong>
          </button>`,
      )
      .join("");
    days.scrollTo({
      left: (index * days.scrollWidth) / DAYS_SHOWN,
      behavior: allowsMotion() ? "smooth" : "auto",
    });
    this.#showEvent(0);
  }

  #findEvent() {
    const day = this.#days[this.#day]!;
    return { day: day.getTime(), event: readAgenda(day)[this.#event]! };
  }

  #showEvent(index: number) {
    this.#event = index;
    const { day, event } = this.#findEvent();
    this.find(".calendar ul").innerHTML =
      readAgenda(this.#days[this.#day]!)
        .map(
          ({ time, title, color }, i) => `
            <li ${i === index ? 'aria-current="true"' : ""}>
              <button data-pick="event" data-index="${i}">${time}<i style="background:${color}"></i><span>${title}</span></button>
            </li>`,
        )
        .join("") || "<li>No events</li>";
    const details = this.find(".event");
    details.hidden = !event;
    if (!event) return;
    const answer = this.#answers.get(day + event.title);
    details.innerHTML = `
      <strong>${event.title}</strong><p>${event.time}</p>
      <div>${["Yes", "No", "Maybe"].map((option, i) => `<button data-pick="answer" data-index="${i}" aria-pressed="${option === answer}">${option}</button>`).join("")}</div>
      <p>${event.place}</p><p>${event.guests}</p>`;
  }

  #turnHands(now: Date) {
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    const turns = [
      now.getHours() / 12 + minutes / 720,
      minutes / 60,
      now.getSeconds() / 60,
    ];
    this.lcd
      .querySelectorAll<HTMLElement>(".clock i")
      .forEach((hand, i) => (hand.style.rotate = `${turns[i]}turn`));
  }

  #paintWaves(position: number) {
    const canvas = this.find<HTMLCanvasElement>("canvas");
    const { width, height } = canvas;
    const context = canvas.getContext("2d")!;
    const frame = Math.floor(position);
    for (const [offset, alpha] of [
      [frame, 1],
      [frame + 1, position - frame],
    ] as const) {
      const top = (offset % WAVE_FRAMES) * height;
      context.globalAlpha = alpha;
      context.drawImage(
        this.#waves,
        0,
        top,
        width,
        height,
        0,
        0,
        width,
        height,
      );
    }
  }

  #follow(
    start: PointerEvent,
    move: (x: number, y: number, event: PointerEvent) => void,
    end = () => {},
  ) {
    const unit = this.lcd.getBoundingClientRect().width / UI_WIDTH;
    const gesture = new AbortController();
    const { signal } = gesture;
    addEventListener(
      "pointermove",
      (event) =>
        move(
          (event.clientX - start.clientX) / unit,
          (event.clientY - start.clientY) / unit,
          event,
        ),
      { signal },
    );
    for (const type of ["pointerup", "pointercancel"]) {
      addEventListener(
        type,
        () => {
          gesture.abort();
          end();
        },
        { signal },
      );
    }
  }

  #pull(handle: HTMLElement, start: PointerEvent) {
    let pulled = 0;
    this.#follow(
      start,
      (x) => {
        pulled = Math.max(0, -x);
        handle.classList.toggle("pulled", pulled > DRAG_SLOP);
        handle.classList.toggle("armed", pulled >= PULL_DISTANCE);
        handle.style.setProperty("--drawn", `${pulled / 10}em`);
      },
      () => {
        handle.classList.remove("pulled", "armed");
        if (pulled >= PULL_DISTANCE) this.#open("home");
      },
    );
  }

  #drag(strip: HTMLElement, start: PointerEvent) {
    const { scrollLeft, scrollTop } = strip;
    this.#follow(start, (x, y, { pointerId }) => {
      if (Math.hypot(x, y) > DRAG_SLOP) strip.setPointerCapture(pointerId);
      strip.scrollLeft = scrollLeft - x;
      strip.scrollTop = scrollTop - y;
    });
  }
}

addStyle(css);
customElements.define("gem-screen", Gem);
