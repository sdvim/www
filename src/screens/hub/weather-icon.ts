const SUN = '<circle cx="18" cy="18" r="11.5" fill="#fbc02d"/>';
const MOON =
  '<path d="M23 7a11.5 11.5 0 1 0 6 16A10 10 0 0 1 23 7Z" fill="#fdd663"/>';
const CLOUD =
  '<path d="M12.5 27.5h15a6.4 6.4 0 0 0 1-12.6 8.8 8.8 0 0 0-16.9 1.7 5.5 5.5 0 0 0 .9 10.9Z" fill="#f3f5f8"/>';
const FOG =
  '<path d="M5 11.5c4-3 8 3 13 0s9 3 13 0M5 18.5c4-3 8 3 13 0s9 3 13 0M5 25.5c4-3 8 3 13 0s9 3 13 0" fill="none" stroke="#b6d4e8" stroke-width="2.8" stroke-linecap="round"/>';
const RAIN =
  '<path d="m14 30-1.5 4M20 30l-1.5 4M26 30l-1.5 4" stroke="#8ab4f8" stroke-width="2.4" stroke-linecap="round"/>';
const SNOW =
  '<path d="M13 32h0M19.5 34h0M26 32h0" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>';

// https://open-meteo.com/en/docs lists the WMO weather codes.
function drawWeather(code: number, isDay: boolean) {
  const sky = isDay ? SUN : MOON;
  if (code <= 1) return sky;
  if (code === 2) return `<g transform="translate(-3 -4)">${sky}</g>${CLOUD}`;
  if (code === 3) return CLOUD;
  if (code <= 48) return FOG;
  const isSnow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  return `<g transform="translate(0 -4)">${CLOUD}${isSnow ? SNOW : RAIN}</g>`;
}

export const weatherIcon = (code: number, isDay: boolean) =>
  `<svg viewBox="0 0 36 36">${drawWeather(code, isDay)}</svg>`;

export function nameSky(code: number, isDay: boolean) {
  if (code <= 1) return isDay ? "Sunny" : "Clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code <= 48) return "Foggy";
  return drawWeather(code, isDay).includes(SNOW) ? "Snowy" : "Rainy";
}
