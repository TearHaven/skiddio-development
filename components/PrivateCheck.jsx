"use client";

import Icon from "./Icon";

// The "Private" switch on a schedule. Only its owner sees what a private schedule is;
// anyone the calendar is shared with sees a blurred "Private" block at that time.
export default function PrivateCheck({ id, checked, onChange }) {
  return (
    <label className="repeat-check private-check" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <Icon name="lock" size={13} /> Private
        <small>Only you see what this is. People you share your calendar with see a blurred block at this time.</small>
      </span>
    </label>
  );
}
