"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";

const PENS = [
  { name: "Black", color: "#1e293b" },
  { name: "Red", color: "#dc2626" },
  { name: "Blue", color: "#2563eb" },
  { name: "Green", color: "#16a34a" },
];
const SIZES = [3, 6, 12];

// A drawing canvas. Reports the drawing as a PNG data URL (or null once cleared)
// after every stroke.
export default function DrawingPad({ initialData, onChange, onDone }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const hasInk = useRef(Boolean(initialData));
  const [pen, setPen] = useState(PENS[0].color);
  const [size, setSize] = useState(SIZES[0]);
  const [erasing, setErasing] = useState(false);

  useEffect(() => {
    if (!initialData) return;
    const canvas = canvasRef.current;
    const image = new Image();
    image.onload = () => canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    image.src = initialData;
    // Only load once, when the pad opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function point(event) {
    const canvas = canvasRef.current;
    const bounds = canvas.getBoundingClientRect();
    return [
      ((event.clientX - bounds.left) * canvas.width) / bounds.width,
      ((event.clientY - bounds.top) * canvas.height) / bounds.height,
    ];
  }

  function start(event) {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    canvas.setPointerCapture(event.pointerId);
    ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
    ctx.strokeStyle = pen;
    ctx.lineWidth = erasing ? size * 4 : size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(...point(event));
    ctx.lineTo(...point(event));
    ctx.stroke();
    drawing.current = true;
    if (!erasing) hasInk.current = true;
  }

  function move(event) {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext("2d");
    ctx.lineTo(...point(event));
    ctx.stroke();
  }

  function stop() {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(hasInk.current ? canvasRef.current.toDataURL("image/png") : null);
  }

  function clear() {
    const canvas = canvasRef.current;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    hasInk.current = false;
    onChange(null);
  }

  return (
    <div className="drawing-pad">
      <div className="drawing-tools" role="toolbar" aria-label="Drawing tools">
        {PENS.map((item) => (
          <button
            key={item.color}
            type="button"
            className={`pen-swatch ${!erasing && pen === item.color ? "active" : ""}`}
            style={{ "--swatch": item.color }}
            aria-label={`${item.name} pen`}
            aria-pressed={!erasing && pen === item.color}
            onClick={() => { setPen(item.color); setErasing(false); }}
          />
        ))}
        <span className="drawing-divider" />
        {SIZES.map((value) => (
          <button
            key={value}
            type="button"
            className={`pen-size ${size === value ? "active" : ""}`}
            aria-label={`Line width ${value}`}
            aria-pressed={size === value}
            onClick={() => setSize(value)}
          >
            <span style={{ width: value + 2, height: value + 2 }} />
          </button>
        ))}
        <span className="drawing-divider" />
        <button
          type="button"
          className={`icon-button ${erasing ? "active" : ""}`}
          aria-label="Eraser"
          aria-pressed={erasing}
          title="Eraser"
          onClick={() => setErasing((value) => !value)}
        >
          <Icon name="eraser" />
        </button>
        <button type="button" className="icon-button" aria-label="Clear drawing" title="Clear drawing" onClick={clear}>
          <Icon name="trash" />
        </button>
        <button type="button" className="btn btn-primary btn-inline drawing-done" onClick={onDone}>Done</button>
      </div>
      <canvas
        ref={canvasRef}
        className="drawing-canvas"
        width={1200}
        height={700}
        aria-label="Drawing canvas"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
      />
    </div>
  );
}
