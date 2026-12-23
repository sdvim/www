import { addStyle } from "../live-screen";
import { allowsMotion, animationsEnd } from "../../scripts/motion";
import { flip, settings } from "./camera-icons";
import css from "./camera.css?inline";
import { icon } from "./icons";

const HOLD_MS = 5_000;
const SHOT_SIZE = 260;
const modes = ["Pano", "Photo", "Video", "Slomo", "Timelapse"];

type Setting = keyof typeof settings;

const draw = (path: string) =>
  `<svg viewBox="0 0 40 40"><path d="${path}"/></svg>`;

const drawSetting = (name: Setting, step: number) => {
  const steps = Object.entries(settings[name]);
  const [value, path] = steps[step % steps.length]!;
  return `<button data-setting="${name}" data-step="${step}" data-value="${value}" aria-label="${name} ${value}">${draw(path)}</button>`;
};

const markup = `
  <div class="settings">${Object.keys(settings)
    .map((name) => drawSetting(name as Setting, 0))
    .join("")}</div>
  <div class="preview">
    <p>${icon("camera")}No camera</p>
    <video autoplay muted playsinline></video>
    <b>1x</b>
  </div>
  <div class="modes" data-drag>${modes.map((mode) => `<button>${mode}</button>`).join("")}</div>
  <span class="duration">00:00</span>
  <button class="stop" aria-label="Stop"></button>
  <button class="flip" aria-label="Switch camera">${draw(flip)}</button>
  <button class="shutter" aria-label="Shutter">
    <svg viewBox="0 0 100 100"><circle cx="50" cy="50" pathLength="40"/><path d="M35 35h9v30h-9zM56 35h9v30h-9z"/></svg>
  </button>
  <button class="snapshot" aria-label="Take photo"></button>
  <canvas width="${SHOT_SIZE}" height="${SHOT_SIZE}" hidden></canvas>`;

export function openCamera(
  section: HTMLElement,
  signal: AbortSignal,
  stay: () => void,
  leave: () => void,
) {
  const root = document.createElement("div");
  root.innerHTML = markup;
  section.append(root);
  const find = <E extends HTMLElement>(selector: string) =>
    root.querySelector<E>(selector)!;
  const video = find<HTMLVideoElement>("video");
  const list = find(".modes");
  const shutter = find<HTMLButtonElement>(".shutter");
  const flipper = find<HTMLButtonElement>(".flip");
  const buttons = [...list.querySelectorAll("button")];
  const middleOf = (button: HTMLElement) =>
    button.offsetTop + (button.offsetHeight - list.clientHeight) / 2;
  let stream: MediaStream | undefined;
  let facingMode = "environment";

  const stop = () => stream?.getTracks().forEach((track) => track.stop());

  const showMode = (chosen: number) => {
    const mode = modes[chosen]!;
    if (root.dataset.mode === mode) return;
    root.dataset.mode = mode;
    buttons.forEach((button, i) => (button.ariaPressed = `${i === chosen}`));
    root.dataset.status = "idle";
    shutter.disabled = mode === "Pano" || root.dataset.view === "empty";
  };

  const showEmpty = () => {
    root.dataset.view = "empty";
    root.dataset.status = "idle";
    shutter.disabled = flipper.disabled = true;
  };

  const start = async () => {
    stop();
    root.dataset.view = "waiting";
    flipper.disabled = true;
    const holding = setInterval(() => {
      if (!signal.aborted) stay();
    }, HOLD_MS);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, aspectRatio: 16 / 9 },
      });
      if (signal.aborted) return stop();
      stream.getVideoTracks()[0]!.onended = showEmpty;
      video.srcObject = stream;
      root.dataset.view = "live";
      const devices = await navigator.mediaDevices.enumerateDevices();
      flipper.disabled =
        devices.filter(({ kind }) => kind === "videoinput").length < 2;
    } catch {
      showEmpty();
    } finally {
      clearInterval(holding);
    }
  };

  const shoot = () => {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth) return;
    const side = Math.min(videoWidth, videoHeight);
    const canvas = find<HTMLCanvasElement>("canvas");
    canvas
      .getContext("2d")!
      .drawImage(
        video,
        (videoWidth - side) / 2,
        (videoHeight - side) / 2,
        side,
        side,
        0,
        0,
        SHOT_SIZE,
        SHOT_SIZE,
      );
    canvas.hidden = false;
  };

  list.addEventListener("scroll", () => {
    const distances = buttons.map((button) =>
      Math.abs(middleOf(button) - list.scrollTop),
    );
    showMode(distances.indexOf(Math.min(...distances)));
  });

  root.addEventListener("click", ({ target }) => {
    const button = (target as Element).closest("button");
    if (!button) return;
    const { setting, step } = button.dataset;
    if (setting) {
      button.outerHTML = drawSetting(setting as Setting, Number(step) + 1);
      find(`[data-setting=${setting}]`).focus({ preventScroll: true });
    }
    if (buttons.includes(button))
      list.scrollTo({
        top: middleOf(button),
        behavior: allowsMotion() ? "smooth" : "auto",
      });
    if (button === flipper) {
      facingMode = facingMode === "user" ? "environment" : "user";
      void start();
    }
    if (button.className === "snapshot") shoot();
    if (button.className === "stop") root.dataset.status = "idle";
    if (button === shutter) {
      if (root.dataset.mode === "Photo") shoot();
      else
        root.dataset.status =
          root.dataset.status === "recording" ? "paused" : "recording";
    }
  });

  document.addEventListener("visibilitychange", leave, { signal });
  signal.addEventListener("abort", async () => {
    stop();
    await animationsEnd(section);
    root.remove();
  });
  showMode(modes.indexOf("Photo"));
  list.scrollTop = middleOf(find("[aria-pressed=true]"));
  void start();
}

addStyle(css);
