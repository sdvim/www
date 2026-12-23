import type { Point } from "./map";

export type Station = Point & { name: string; aqi: number };

export type Air = {
  temperature: number;
  weatherCode: number;
  isDay: boolean;
  stations: Station[];
  source: string;
};

export type Tier = {
  name: string;
  max: number;
  advice: string;
  color: string;
  tint: string;
  accent: string;
};

const saltLakeCity = [
  { name: "Hawthorne", latitude: 40.7335, longitude: -111.8717, aqi: 72 },
  { name: "Rose Park", latitude: 40.7955, longitude: -111.9309, aqi: 78 },
  { name: "Red Butte", latitude: 40.7665, longitude: -111.8284, aqi: 64 },
];

export const renderedAir: Air = {
  temperature: 74,
  weatherCode: 0,
  isDay: true,
  stations: saltLakeCity,
  source: "Simulated",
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
const SCALE_OFFSETS = [0, 1, 2, 3, 4, 6, 8].map((offset) => offset / 8);

function interpolate(value: number, from: number[], to: number[]) {
  const reading = Math.min(value, from.at(-1)!);
  const end = Math.max(
    1,
    from.findIndex((stop) => reading <= stop),
  );
  const share = (reading - from[end - 1]!) / (from[end]! - from[end - 1]!);
  return to[end - 1]! + share * (to[end]! - to[end - 1]!);
}

export const placeOnScale = (aqi: number) =>
  interpolate(aqi, SCALE_STOPS, SCALE_OFFSETS);
export const readScale = (place: number) =>
  Math.round(interpolate(place, SCALE_OFFSETS, SCALE_STOPS));

const SMOKE_SPREAD = [1, 1.08, 0.9];

export const simulateAir = (air: Air, aqi: number): Air => ({
  ...air,
  source: "Simulated",
  stations: (air.stations.length > 1 ? air.stations : saltLakeCity).map(
    (station, i) => ({
      ...station,
      aqi: Math.min(500, Math.round(aqi * SMOKE_SPREAD[i]!)),
    }),
  ),
});

export type Forecast = {
  place: Point;
  stations: Station[];
  weather: {
    start: number;
    temperature: number[];
    code: number[];
    isDay: number[];
  };
  air: { start: number; aqi: (number | null)[] };
};

const hoursSince = (start: number) =>
  Math.floor((Date.now() / 1000 - start) / 3600);

export function readForecast(forecast: Forecast): Air | undefined {
  const { place, stations, weather, air } = forecast;
  const hour = hoursSince(weather.start);
  const modelled = air.aqi[hoursSince(air.start)];
  if (!stations.length && modelled == null) return;
  return {
    temperature: Math.round(weather.temperature[hour]!),
    weatherCode: weather.code[hour]!,
    isDay: weather.isDay[hour] === 1,
    ...(stations.length
      ? { stations, source: "From airnow.gov" }
      : {
          stations: [{ ...place, name: "Near you", aqi: modelled! }],
          source: "From Open-Meteo",
        }),
  };
}

export async function fetchForecast(): Promise<Forecast | undefined> {
  const response = await fetch("/nearby-air", {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
  if (response?.ok) return response.json();
}
