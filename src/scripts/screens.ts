import nestHubAqi from "../screens/nest-hub-aqi.ts?worker&url";

export function loadScreen() {
  if (document.querySelector("nest-hub-aqi-screen")) {
    import(/* @vite-ignore */ nestHubAqi).catch(() => {});
  }
}
