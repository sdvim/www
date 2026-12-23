import "./live-screen";

const screens = {
  "gem-screen": () => import("./gem"),
  "nest-hub-aqi-screen": () =>
    Promise.all([import("./hub/hub"), import("./nest-hub-aqi")]),
  "look-and-talk-screen": () =>
    Promise.all([import("./hub/hub"), import("./look-and-talk")]),
  "stage-lights": () => import("./stage-lights"),
};

document.addEventListener("screens", () => {
  for (const [name, load] of Object.entries(screens)) {
    if (document.querySelector(name)) load().catch(() => {});
  }
});
