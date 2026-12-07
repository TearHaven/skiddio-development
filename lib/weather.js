// Weather forecast via Open-Meteo (free, no API key, CORS-enabled).

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";

// WMO weather codes -> label + icon name (see Icon.jsx)
export function describeWeather(code) {
  if (code === 0) return { label: "Clear sky", icon: "sun" };
  if (code === 1 || code === 2) return { label: code === 1 ? "Mostly clear" : "Partly cloudy", icon: "partlyCloudy" };
  if (code === 3) return { label: "Overcast", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Fog", icon: "cloud" };
  if (code >= 51 && code <= 57) return { label: "Drizzle", icon: "rain" };
  if (code >= 61 && code <= 67) return { label: "Rain", icon: "rain" };
  if (code >= 71 && code <= 77) return { label: "Snow", icon: "snow" };
  if (code >= 80 && code <= 82) return { label: "Rain showers", icon: "rain" };
  if (code === 85 || code === 86) return { label: "Snow showers", icon: "snow" };
  if (code >= 95) return { label: "Thunderstorm", icon: "storm" };
  return { label: "Unknown", icon: "cloud" };
}

export function parseForecast(data) {
  const { current, daily } = data || {};
  if (!current || !daily?.time?.length) throw new Error("The forecast came back empty.");
  return {
    current: {
      temp: Math.round(current.temperature_2m),
      feelsLike: Math.round(current.apparent_temperature),
      wind: Math.round(current.wind_speed_10m),
      ...describeWeather(current.weather_code),
    },
    days: daily.time.map((date, i) => ({
      date,
      high: Math.round(daily.temperature_2m_max[i]),
      low: Math.round(daily.temperature_2m_min[i]),
      rainChance: daily.precipitation_probability_max?.[i] ?? 0,
      ...describeWeather(daily.weather_code[i]),
    })),
  };
}

// One-line heads-up for today, based on the forecast.
export function weatherTip(today) {
  if (!today) return "";
  if (today.icon === "storm") return "Thunderstorms expected today. Keep outdoor plans flexible.";
  if (today.rainChance >= 60) return `Rain is likely today (${today.rainChance}%). Bring an umbrella.`;
  if (today.rainChance >= 30) return `A ${today.rainChance}% chance of rain today. An umbrella wouldn't hurt.`;
  if (today.icon === "snow") return "Snow expected today. Allow extra travel time.";
  return "No rain expected today.";
}

export async function fetchForecast({ latitude, longitude, unit = "celsius" }, signal) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "5",
    temperature_unit: unit,
  });
  const response = await fetch(`${FORECAST_URL}?${params}`, { signal });
  if (!response.ok) throw new Error("Couldn't load the forecast.");
  return parseForecast(await response.json());
}

export async function searchPlace(name, signal) {
  const query = name.trim();
  if (!query) throw new Error("Enter a city name.");
  const params = new URLSearchParams({ name: query, count: "1", language: "en", format: "json" });
  const response = await fetch(`${GEOCODE_URL}?${params}`, { signal });
  if (!response.ok) throw new Error("Couldn't look up that place.");
  const match = (await response.json()).results?.[0];
  if (!match) throw new Error(`No place found for "${query}".`);
  return {
    latitude: match.latitude,
    longitude: match.longitude,
    name: [match.name, match.admin1, match.country_code].filter(Boolean).join(", "),
  };
}
