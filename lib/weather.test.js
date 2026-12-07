import assert from "node:assert/strict";
import test from "node:test";
import { describeWeather, parseForecast, weatherTip } from "./weather.js";

test("describeWeather maps WMO codes", () => {
  assert.equal(describeWeather(0).icon, "sun");
  assert.equal(describeWeather(63).label, "Rain");
  assert.equal(describeWeather(95).icon, "storm");
});

test("parseForecast shapes current conditions and daily days", () => {
  const forecast = parseForecast({
    current: { temperature_2m: 29.6, apparent_temperature: 34.2, weather_code: 2, wind_speed_10m: 11.4 },
    daily: {
      time: ["2026-12-06", "2026-12-07"],
      weather_code: [80, 0],
      temperature_2m_max: [31.2, 32],
      temperature_2m_min: [25.1, 25],
      precipitation_probability_max: [70, 5],
    },
  });
  assert.equal(forecast.current.temp, 30);
  assert.equal(forecast.days.length, 2);
  assert.equal(forecast.days[0].rainChance, 70);
  assert.match(weatherTip(forecast.days[0]), /Rain is likely/);
  assert.match(weatherTip(forecast.days[1]), /No rain/);
  assert.throws(() => parseForecast({}));
});
