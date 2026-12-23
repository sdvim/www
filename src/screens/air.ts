export type Air = {
  temperature: number;
  weatherCode: number;
  isDay: boolean;
  aqi: number[];
};

export type Tier = {
  name: string;
  max: number;
  advice: string;
  color: string;
  tint: string;
  accent: string;
};

export const renderedAir: Air = {
  temperature: 74,
  weatherCode: 0,
  isDay: true,
  aqi: [72, 78, 91, 104, 112, 96, 83, 70],
};

export const ALERT_ABOVE = 100;
const TIMEOUT_MS = 2_000;

export const tiers: Tier[] = [
  {
    name: "Good",
    max: 50,
    advice: "Great day to be outside.",
    color: "#689f38",
    tint: "#edf7ee",
    accent: "#2e7d32",
  },
  {
    name: "Moderate",
    max: 100,
    advice: "Unusually sensitive? Take it easier outside.",
    color: "#eebc3c",
    tint: "#fff8e1",
    accent: "#8a5b00",
  },
  {
    name: "Sensitive groups",
    max: 150,
    advice: "Take more breaks if you have asthma or heart disease.",
    color: "#f57c00",
    tint: "#fff5eb",
    accent: "#c65b12",
  },
  {
    name: "Unhealthy",
    max: 200,
    advice: "Limit time outside.",
    color: "#c5392a",
    tint: "#fdecee",
    accent: "#c5392a",
  },
  {
    name: "Very unhealthy",
    max: 300,
    advice: "Avoid being active outside.",
    color: "#ad1457",
    tint: "#fbeaf1",
    accent: "#ad1457",
  },
  {
    name: "Hazardous",
    max: 500,
    advice: "Stay indoors.",
    color: "#880e4f",
    tint: "#f6e9ef",
    accent: "#880e4f",
  },
];

export const findTier = (aqi: number) =>
  tiers.find(({ max }) => aqi <= max) ?? tiers.at(-1)!;

const SCALE_STOPS = [0, 50, 100, 150, 200, 300, 500];
const SCALE_OFFSETS = [0, 1, 2, 3, 4, 6, 8];

export function placeOnScale(aqi: number) {
  const reading = Math.min(aqi, 500);
  const end = Math.max(
    1,
    SCALE_STOPS.findIndex((stop) => reading <= stop),
  );
  const [low, high] = [SCALE_STOPS[end - 1]!, SCALE_STOPS[end]!];
  const [from, to] = [SCALE_OFFSETS[end - 1]!, SCALE_OFFSETS[end]!];
  return (from + ((reading - low) / (high - low)) * (to - from)) / 8;
}

export async function fetchAir(): Promise<Air | undefined> {
  const response = await fetch("/air", {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
  if (!response?.ok) return;
  const air: Air = await response.json();
  if (air.aqi.every((reading) => reading !== null)) return air;
}
