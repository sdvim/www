import screens from "../screens/index.ts?worker&url";

export function loadScreen() {
  import(/* @vite-ignore */ screens).then(
    () => document.dispatchEvent(new Event("screens")),
    () => {},
  );
}
