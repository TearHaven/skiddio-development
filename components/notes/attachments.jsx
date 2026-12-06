"use client";

import Icon from "../Icon";

export const ATTACHMENT_BUCKET = "note-attachments";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function isImage(entry) {
  return Boolean(entry?.type?.startsWith("image/"));
}

function extension(name) {
  const match = /\.([a-z0-9]{1,5})$/i.exec(name || "");
  return match ? match[1].toUpperCase() : "FILE";
}

// Non-image attachments, shown as file chips
export function AttachmentList({ entries, uploading = 0, onOpen, onRemove }) {
  return (
    <ul className="attachment-list">
      {entries.map((entry) => (
        <li key={entry.path} className="attachment-chip">
          <button type="button" className="attachment-open" onClick={() => onOpen(entry)} title={`Download ${entry.name}`}>
            <span className="attachment-ext">{extension(entry.name)}</span>
            <span className="attachment-text">
              <span className="attachment-name">{entry.name}</span>
              <span className="attachment-size">{formatBytes(entry.size)}</span>
            </span>
            <Icon name="download" size={16} />
          </button>
          {onRemove && (
            <button type="button" className="icon-button attachment-remove" aria-label={`Remove ${entry.name}`} onClick={() => onRemove(entry)}>
              <Icon name="close" size={16} />
            </button>
          )}
        </li>
      ))}
      {uploading > 0 && (
        <li className="attachment-chip is-uploading">
          <span className="attachment-ext"><Icon name="paperclip" size={16} /></span>
          <span className="attachment-text">
            <span className="attachment-name">Uploading {uploading} file{uploading > 1 ? "s" : ""}…</span>
          </span>
        </li>
      )}
    </ul>
  );
}
