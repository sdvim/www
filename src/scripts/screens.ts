import gem from "../screens/gem.ts?worker&url";
import nestHubAqi from "../screens/nest-hub-aqi.ts?worker&url";

const screens = { "gem-screen": gem, "nest-hub-aqi-screen": nestHubAqi };

export function loadScreen() {
  for (const [name, url] of Object.entries(screens)) {
    if (document.querySelector(name)) {
      import(/* @vite-ignore */ url).catch(() => {});
    }
  }
}
