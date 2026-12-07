"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchForecast, searchPlace, weatherTip } from "@/lib/weather";
import { formatScheduleDateRange, formatTime, localDateString, taskPlacement, topTasksToFinish } from "@/lib/tasks";
import Icon from "./Icon";

const PLACE_KEY = "skiddio-weather-place";
const UNIT_KEY = "skiddio-weather-unit";

function readStored(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

function dayName(date, index) {
  if (index === 0) return "Today";
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
}

export default function BoardInsights({ tasks, onOpenTask }) {
  const topTasks = useMemo(() => topTasksToFinish(tasks, 3), [tasks]);

  return (
    <div className="board-insights">
      <WeatherCard />
      <TopTasksCard tasks={topTasks} onOpenTask={onOpenTask} />
    </div>
  );
}

function TopTasksCard({ tasks, onOpenTask }) {
  const [today] = useState(() => localDateString());

  return (
    <section className="insight-card" aria-labelledby="top-tasks-title">
      <header className="insight-header">
        <h3 id="top-tasks-title">Top 3 to finish</h3>
        <span className="insight-sub">Earliest first</span>
      </header>
      {tasks.length ? (
        <ol className="top-tasks">
          {tasks.map((task, index) => {
            const placement = taskPlacement(task);
            const late = new Date(`${placement.endDate}T${placement.endTime}:00`) < new Date();
            return (
              <li key={task.id}>
                <button type="button" className="top-task" onClick={() => onOpenTask(task.id)}>
                  <span className="top-task-rank">{index + 1}</span>
                  <span className="top-task-body">
                    <span className="top-task-title">{task.title}</span>
                    <span className={`top-task-when ${late ? "is-overdue" : ""}`}>
                      {late ? "Overdue · " : placement.date === today ? "Today · " : ""}
                      {formatScheduleDateRange(placement.date, placement.endDate)} · {formatTime(task.startTime)}–{formatTime(task.endTime)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="insight-empty">You're all caught up. Nothing left to finish.</p>
      )}
    </section>
  );
}

function WeatherCard() {
  const [place, setPlace] = useState(null); // { latitude, longitude, name }
  const [unit, setUnit] = useState("celsius");
  const [forecast, setForecast] = useState(null);
  const [status, setStatus] = useState("locating"); // locating | loading | ready | needsPlace | error
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [changing, setChanging] = useState(false);

  // Restore saved place/unit, otherwise ask the browser for the location once
  useEffect(() => {
    const savedUnit = readStored(UNIT_KEY);
    if (savedUnit === "fahrenheit") setUnit("fahrenheit");
    const saved = readStored(PLACE_KEY);
    if (saved?.latitude != null) {
      setPlace(saved);
      return;
    }
    // No GPS/permission: guess the city from the device time zone (e.g. "Asia/Manila" -> Manila)
    const guessFromTimeZone = async () => {
      try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        const city = zone.split("/").pop().replace(/_/g, " ");
        if (!city || city === "UTC") throw new Error("No city in time zone");
        setPlace(await searchPlace(city));
      } catch {
        setStatus("needsPlace");
      }
    };
    if (!navigator.geolocation) {
      guessFromTimeZone();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const found = { latitude: coords.latitude, longitude: coords.longitude, name: "Your location" };
        setPlace(found);
        writeStored(PLACE_KEY, found);
      },
      guessFromTimeZone,
      { timeout: 8000, maximumAge: 3600000 },
    );
  }, []);

  useEffect(() => {
    if (!place) return undefined;
    const controller = new AbortController();
    setStatus("loading");
    fetchForecast({ ...place, unit }, controller.signal)
      .then((result) => { setForecast(result); setStatus("ready"); setError(""); })
      .catch((e) => {
        if (e.name === "AbortError") return;
        setError(e.message || "Couldn't load the forecast.");
        setStatus("error");
      });
    return () => controller.abort();
  }, [place, unit]);

  async function submitPlace(e) {
    e.preventDefault();
    setError("");
    try {
      const found = await searchPlace(query);
      writeStored(PLACE_KEY, found);
      setPlace(found);
      setChanging(false);
      setQuery("");
    } catch (err) {
      setError(err.message);
    }
  }

  function toggleUnit() {
    const next = unit === "celsius" ? "fahrenheit" : "celsius";
    setUnit(next);
    writeStored(UNIT_KEY, next);
  }

  const showForm = status === "needsPlace" || changing;
  const symbol = unit === "celsius" ? "°C" : "°F";
  const today = forecast?.days[0];

  return (
    <section className="insight-card insight-card--weather" aria-labelledby="weather-title">
      <header className="insight-header">
        <h3 id="weather-title">Weather forecast</h3>
        <span className="insight-actions">
          {place && <span className="insight-sub"><Icon name="pin" size={12} /> {place.name}</span>}
          <button type="button" className="insight-link" onClick={toggleUnit} aria-label="Switch temperature unit">
            {unit === "celsius" ? "°F" : "°C"}
          </button>
          {place && !showForm && (
            <button type="button" className="insight-link" onClick={() => setChanging(true)}>Change</button>
          )}
        </span>
      </header>

      {showForm && (
        <form className="weather-form" onSubmit={submitPlace}>
          <input
            type="text"
            placeholder="Search for a city"
            aria-label="City"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-inline">Show</button>
          {changing && <button type="button" className="insight-link" onClick={() => { setChanging(false); setError(""); }}>Cancel</button>}
        </form>
      )}
      {error && <p className="insight-error" role="alert">{error}</p>}
      {status === "locating" && <p className="insight-empty">Finding your location…</p>}
      {status === "loading" && !forecast && <p className="insight-empty">Loading forecast…</p>}

      {forecast && !showForm && (
        <>
          <div className="weather-now">
            <Icon name={forecast.current.icon} size={40} className="weather-now-icon" />
            <div>
              <div className="weather-temp">{forecast.current.temp}{symbol}</div>
              <div className="weather-desc">
                {forecast.current.label} · feels like {forecast.current.feelsLike}°
              </div>
            </div>
            <p className="weather-tip">{weatherTip(today)}</p>
          </div>
          <ul className="weather-days">
            {forecast.days.map((day, index) => (
              <li key={day.date} title={day.label}>
                <span className="weather-day-name">{dayName(day.date, index)}</span>
                <Icon name={day.icon} size={20} />
                <span className="weather-day-temp">{day.high}° <span>{day.low}°</span></span>
                <span className="weather-day-rain">{day.rainChance}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
