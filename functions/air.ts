type Visitor = { latitude?: string; longitude?: string; country?: string };

const CACHE_SECONDS = 900;
const HOURS = 8;

const roundToTenth = (degrees: string) => Number(degrees).toFixed(1);

async function fetchJson(url: string) {
  const response = await fetch(url, {
    cf: { cacheEverything: true, cacheTtl: CACHE_SECONDS },
  } as RequestInit);
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response.json();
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
      fetchJson(
        `https://api.open-meteo.com/v1/forecast?${place}&current=temperature_2m,weather_code,is_day&temperature_unit=${unit}`,
      ),
      fetchJson(
        `https://air-quality-api.open-meteo.com/v1/air-quality?${place}&hourly=us_aqi&forecast_hours=${HOURS}`,
      ),
    ]);
    return Response.json(
      {
        temperature: Math.round(weather.current.temperature_2m),
        weatherCode: weather.current.weather_code,
        isDay: weather.current.is_day === 1,
        aqi: air.hourly.us_aqi,
      },
      { headers: { "Cache-Control": `private, max-age=${CACHE_SECONDS}` } },
    );
  } catch (error) {
    console.error(error);
    return new Response(null, { status: 502 });
  }
}
