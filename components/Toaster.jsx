"use client";

import { useEffect } from "react";
import Icon from "./Icon";

function Toast({ toast, onDismiss }) {
  useEffect(() => {
    const id = setTimeout(() => onDismiss(toast.id), toast.tone === "error" ? 8000 : 5000);
    return () => clearTimeout(id);
  }, [toast.id, toast.tone, onDismiss]);

  return (
    <div className={`toast toast--${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>
      <span className="toast-mark" aria-hidden="true">
        <Icon name={toast.tone === "error" ? "close" : "check"} size={14} />
      </span>
      <span className="toast-text">
        <strong>{toast.title}</strong>
        {toast.detail && <small>{toast.detail}</small>}
      </span>
      <button type="button" className="icon-button toast-close" onClick={() => onDismiss(toast.id)} aria-label="Dismiss">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

// Bottom-right notifications
export default function Toaster({ toasts, onDismiss }) {
  return (
    <div className="toaster" aria-live="polite">
      {toasts.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />)}
    </div>
  );
}
