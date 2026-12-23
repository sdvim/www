type Visitor = { latitude?: string; longitude?: string; country?: string };

const CACHE_SECONDS = 8 * 60 * 60;
const FORECAST_HOURS = 25;

const roundToTenth = (degrees: string) => Number(degrees).toFixed(1);

async function fetchHourly(url: string) {
  const response = await fetch(
    `${url}&forecast_hours=${FORECAST_HOURS}&timeformat=unixtime`,
    {
      cf: { cacheEverything: true, cacheTtl: CACHE_SECONDS },
    } as RequestInit,
  );
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return (await response.json()).hourly;
}

export async function onRequestGet({ request }: { request: Request }) {
  const { latitude, longitude, country } = (
    request as Request & { cf: Visitor }
  ).cf;
  if (!latitude || !longitude) return new Response(null, { status: 404 });

  const place = `latitude=${roundToTenth(latitude)}&longitude=${roundToTenth(longitude)}`;
  const unit = country === "US" ? "fahrenheit" : "celsius";
  try {
    const [weather, air] = await Promise.all([
      fetchHourly(
        `https://api.open-meteo.com/v1/forecast?${place}&hourly=temperature_2m,weather_code,is_day&temperature_unit=${unit}`,
      ),
      fetchHourly(
        `https://air-quality-api.open-meteo.com/v1/air-quality?${place}&hourly=us_aqi`,
      ),
    ]);
    return Response.json(
      {
        weather: {
          start: weather.time[0],
          temperature: weather.temperature_2m,
          code: weather.weather_code,
          isDay: weather.is_day,
        },
        air: { start: air.time[0], aqi: air.us_aqi },
      },
      { headers: { "Cache-Control": `private, max-age=${CACHE_SECONDS}` } },
    );
  } catch (error) {
    console.error(error);
    return new Response(null, { status: 502 });
  }
}
