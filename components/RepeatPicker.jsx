"use client";

import {
  ALL_DAYS,
  WEEKDAYS,
  WEEKDAYS_ONLY,
  describeRepeat,
  nextRepeatDate,
  normalizeRepeatDays,
} from "@/lib/recurring";
import { formatScheduleDateRange } from "@/lib/tasks";

// Choose the weekdays a task repeats on. No days selected = it doesn't repeat.
// `value` and `onChange` use JavaScript weekday numbers (0 = Sunday ... 6 = Saturday).
export default function RepeatPicker({ id, value, onChange, startDate }) {
  const days = normalizeRepeatDays(value);
  const toggle = (day) => onChange(days.includes(day) ? days.filter((item) => item !== day) : [...days, day].sort((a, b) => a - b));
  const first = days.length && startDate ? nextRepeatDate(startDate, days) : "";

  return (
    <div className="repeat-picker" role="group" aria-labelledby={`${id}-label`}>
      <div className="repeat-picker-head">
        <span id={`${id}-label`} className="repeat-picker-title">Repeat on</span>
        <span className="repeat-picker-presets">
          <button type="button" onClick={() => onChange(ALL_DAYS)}>Every day</button>
          <button type="button" onClick={() => onChange(WEEKDAYS_ONLY)}>Weekdays</button>
          <button type="button" onClick={() => onChange([])} disabled={!days.length}>Clear</button>
        </span>
      </div>
      <div className="repeat-days">
        {WEEKDAYS.map((item) => (
          <button
            key={item.day}
            type="button"
            className={`repeat-day ${days.includes(item.day) ? "is-on" : ""}`}
            aria-pressed={days.includes(item.day)}
            aria-label={item.long}
            title={item.long}
            onClick={() => toggle(item.day)}
          >
            {item.short}
          </button>
        ))}
      </div>
      <small className="repeat-hint">
        {days.length
          ? `Repeats ${describeRepeat(days)}, at the same time.${first && first !== startDate ? ` First one: ${formatScheduleDateRange(first)}.` : ""}`
          : "Doesn't repeat. Pick one or more days to make it repeat."}
      </small>
    </div>
  );
}
