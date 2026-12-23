type Visitor = { latitude?: string; longitude?: string; country?: string };

const FORECAST_CACHE_SECONDS = 8 * 60 * 60;
const STATIONS_CACHE_SECONDS = 60 * 60;
const FORECAST_HOURS = 25;
const STATIONS_DELAY_MS = 2 * 60 * 60 * 1000;
const STATION_COUNT = 3;
const NEARBY_KM = 100;
const KM_PER_DEGREE = 111;
const MAX_AQI = 500;

const roundToTenth = (degrees: string) => Number(degrees).toFixed(1);

async function fetchCached(url: string, seconds: number) {
  const response = await fetch(url, {
    cf: { cacheEverything: true, cacheTtl: seconds },
  } as RequestInit);
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response;
}

async function fetchHourly(url: string) {
  const response = await fetchCached(
    `${url}&forecast_hours=${FORECAST_HOURS}&timeformat=unixtime`,
    FORECAST_CACHE_SECONDS,
  );
  return (await response.json()).hourly;
}

const ABBREVIATION = /^[A-Z]{1,3}$/;

const tidyName = (name: string) =>
  name === name.toUpperCase() && !ABBREVIATION.test(name)
    ? name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    : name;

async function fetchStations(latitude: number, longitude: number) {
  const time = new Date(Date.now() - STATIONS_DELAY_MS).toISOString();
  const day = time.slice(0, 10).replaceAll("-", "");
  const response = await fetchCached(
    `https://files.airnowtech.org/airnow/${day.slice(0, 4)}/${day}/HourlyAQObs_${day}${time.slice(11, 13)}.dat`,
    STATIONS_CACHE_SECONDS,
  );
  const shrink = Math.cos((latitude * Math.PI) / 180);
  const stations = [];
  for (const line of (await response.text()).split("\n").slice(1)) {
    const [, name, , , north, east, , , , , , , , , ozone, pm10, pm25] =
      line.split('","', 17);
    const readings = [ozone, pm10, pm25].filter(Boolean).map(Number);
    if (!readings.length) continue;
    const km =
      KM_PER_DEGREE *
      Math.hypot(Number(north) - latitude, (Number(east) - longitude) * shrink);
    if (km > NEARBY_KM) continue;
    stations.push({
      km,
      name: tidyName(name!),
      latitude: Number(north),
      longitude: Number(east),
      aqi: Math.min(MAX_AQI, Math.max(...readings)),
    });
  }
  return stations
    .sort((a, b) => a.km - b.km)
    .slice(0, STATION_COUNT)
    .map(({ km, ...station }) => station);
}

export async function onRequestGet({ request }: { request: Request }) {
  const { latitude, longitude, country } = (
    request as Request & { cf: Visitor }
  ).cf;
  if (!latitude || !longitude) return new Response(null, { status: 404 });

  const place = {
    latitude: Number(roundToTenth(latitude)),
    longitude: Number(roundToTenth(longitude)),
  };
  const query = `latitude=${place.latitude}&longitude=${place.longitude}`;
  const unit = country === "US" ? "fahrenheit" : "celsius";
  try {
    const [weather, air, stations] = await Promise.all([
      fetchHourly(
        `https://api.open-meteo.com/v1/forecast?${query}&hourly=temperature_2m,weather_code,is_day&temperature_unit=${unit}`,
      ),
      fetchHourly(
        `https://air-quality-api.open-meteo.com/v1/air-quality?${query}&hourly=us_aqi`,
      ),
      fetchStations(place.latitude, place.longitude).catch((error) => {
        console.error(error);
        return [];
      }),
    ]);
    return Response.json(
      {
        place,
        stations,
        weather: {
          start: weather.time[0],
          temperature: weather.temperature_2m,
          code: weather.weather_code,
          isDay: weather.is_day,
        },
        air: { start: air.time[0], aqi: air.us_aqi },
      },
      {
        headers: {
          "Cache-Control": `private, max-age=${STATIONS_CACHE_SECONDS}`,
        },
      },
    );
  } catch (error) {
    console.error(error);
    return new Response(null, { status: 502 });
  }
}
