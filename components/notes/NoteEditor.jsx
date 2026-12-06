"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { noteColorStyle } from "@/lib/noteColors";
import Icon from "../Icon";
import ColorMenu from "./ColorMenu";
import DrawingPad from "./DrawingPad";
import { AttachmentList, MAX_FILE_BYTES, formatBytes } from "./attachments";

const SAVE_DELAY = 700;

function isEmpty(draft) {
  return !draft.title.trim() && !draft.content.trim() && !draft.drawing_data && !draft.attachments.length;
}

// The open note. Changes save on their own shortly after you stop typing and when it closes.
export default function NoteEditor({
  note,
  startWith,
  extrasEnabled,
  fileUrl,
  onSave,
  onDelete,
  onUpload,
  onRemoveFile,
  onOpenFile,
  onClose,
  onShare,
  isShared = false,
  canEdit = true,
  isOwner = true,
  ownerLabel = "",
}) {
  const dialogRef = useRef(null);
  const fileInputRef = useRef(null);
  const contentRef = useRef(null);

  const [draft, setDraft] = useState(() => ({
    id: note?.id || null,
    title: note?.title === "Untitled note" ? "" : note?.title || "",
    content: note?.content || "",
    background_color: note?.background_color || "#ffffff",
    drawing_data: note?.drawing_data || null,
    pinned: Boolean(note?.pinned),
    attachments: Array.isArray(note?.attachments) ? note.attachments : [],
  }));
  const draftRef = useRef(draft);
  const dirty = useRef(false);
  const timer = useRef(null);
  const chain = useRef(Promise.resolve());

  const [status, setStatus] = useState("");
  const [drawingOpen, setDrawingOpen] = useState(startWith === "draw");
  const [colorsOpen, setColorsOpen] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [fileError, setFileError] = useState("");

  useEffect(() => {
    dialogRef.current.showModal();
    if (startWith === "attach") fileInputRef.current?.click();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Grow the text box with its content
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft.content]);

  function save({ force = false } = {}) {
    clearTimeout(timer.current);
    if (!canEdit) return chain.current;
    if (!dirty.current && !force) return chain.current;
    dirty.current = false;

    chain.current = chain.current.then(async () => {
      const current = draftRef.current;
      if (!current.id && isEmpty(current) && !force) return;
      setStatus("Saving…");
      try {
        const saved = await onSave(current);
        if (!draftRef.current.id) {
          draftRef.current = { ...draftRef.current, id: saved.id };
          setDraft((prev) => ({ ...prev, id: saved.id }));
        }
        setStatus("Saved");
      } catch (error) {
        dirty.current = true;
        setStatus(`Not saved: ${error.message}`);
      }
    });
    return chain.current;
  }

  function update(patch, { immediate = false } = {}) {
    draftRef.current = { ...draftRef.current, ...patch };
    setDraft(draftRef.current);
    dirty.current = true;
    clearTimeout(timer.current);
    if (immediate) save();
    else timer.current = setTimeout(save, SAVE_DELAY);
  }

  function close() {
    save();
    onClose();
  }

  async function addFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    setFileError("");

    const tooBig = files.filter((file) => file.size > MAX_FILE_BYTES);
    const ok = files.filter((file) => file.size <= MAX_FILE_BYTES);
    if (tooBig.length) {
      setFileError(`${tooBig.map((f) => f.name).join(", ")} ${tooBig.length > 1 ? "are" : "is"} over the ${formatBytes(MAX_FILE_BYTES)} limit.`);
    }
    if (!ok.length) return;

    setUploading(ok.length);
    try {
      // A new note needs an id before its files can be stored
      if (!draftRef.current.id) await save({ force: true });
      const noteId = draftRef.current.id;
      if (!noteId) throw new Error("The note could not be saved.");

      const { entries, errors } = await onUpload(noteId, ok);
      if (entries.length) update({ attachments: [...draftRef.current.attachments, ...entries] }, { immediate: true });
      if (errors.length) setFileError(errors.join(" "));
    } catch (error) {
      setFileError(error.message);
    } finally {
      setUploading(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function removeAttachment(entry) {
    update({ attachments: draftRef.current.attachments.filter((item) => item.path !== entry.path) }, { immediate: true });
    await chain.current;
    onRemoveFile(entry.path);
  }

  async function handleDelete() {
    clearTimeout(timer.current);
    dirty.current = false;
    await chain.current;
    if (draftRef.current.id) {
      const deleted = await onDelete({ ...note, ...draftRef.current });
      if (!deleted) return;
    }
    onClose();
  }

  const images = draft.attachments.filter((entry) => entry.type?.startsWith("image/"));
  const files = draft.attachments.filter((entry) => !entry.type?.startsWith("image/"));

  return (
    <dialog
      ref={dialogRef}
      className="note-dialog"
      aria-label={draft.title || "Note"}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === dialogRef.current) close(); }}
      onDragOver={(e) => { if (extrasEnabled && canEdit) e.preventDefault(); }}
      onDrop={(e) => {
        if (!extrasEnabled || !canEdit) return;
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <div className="note-sheet note-colored" style={noteColorStyle(draft.background_color)}>
        <div className="note-sheet-scroll">
          {images.length > 0 && (
            <div className={`note-images count-${Math.min(images.length, 3)}`}>
              {images.map((entry) => (
                <figure key={entry.path} className="note-image">
                  <button type="button" className="note-image-open" onClick={() => onOpenFile(entry)} aria-label={`Open ${entry.name}`}>
                    {fileUrl(entry.path) ? <img src={fileUrl(entry.path)} alt={entry.name} /> : <span className="note-image-loading" />}
                  </button>
                  {canEdit && (
                    <button type="button" className="note-image-remove icon-button" aria-label={`Remove ${entry.name}`} onClick={() => removeAttachment(entry)}>
                      <Icon name="trash" size={16} />
                    </button>
                  )}
                </figure>
              ))}
            </div>
          )}

          {drawingOpen ? (
            <DrawingPad
              initialData={draft.drawing_data}
              onChange={(data) => update({ drawing_data: data })}
              onDone={() => { setDrawingOpen(false); save(); }}
            />
          ) : draft.drawing_data && (canEdit ? (
            <button type="button" className="note-drawing-preview" onClick={() => setDrawingOpen(true)} aria-label="Edit drawing">
              <img src={draft.drawing_data} alt="Drawing" />
            </button>
          ) : (
            <div className="note-drawing-preview"><img src={draft.drawing_data} alt="Drawing" /></div>
          ))}

          <div className="note-sheet-head">
            <input
              className="note-sheet-title"
              type="text"
              maxLength={120}
              placeholder="Title"
              aria-label="Note title"
              value={draft.title}
              readOnly={!canEdit}
              autoFocus={!startWith && !draft.id}
              onChange={(e) => update({ title: e.target.value })}
            />
            {extrasEnabled && isOwner && (
              <button
                type="button"
                className={`icon-button note-pin ${draft.pinned ? "active" : ""}`}
                aria-pressed={draft.pinned}
                aria-label={draft.pinned ? "Unpin note" : "Pin note"}
                title={draft.pinned ? "Unpin" : "Pin"}
                onClick={() => update({ pinned: !draft.pinned }, { immediate: true })}
              >
                <Icon name="pin" />
              </button>
            )}
          </div>

          <textarea
            ref={contentRef}
            className="note-sheet-content"
            placeholder="Take a note…"
            aria-label="Note text"
            rows={3}
            value={draft.content}
            readOnly={!canEdit}
            onChange={(e) => update({ content: e.target.value })}
          />

          {(files.length > 0 || uploading > 0) && (
            <AttachmentList entries={files} uploading={uploading} onOpen={onOpenFile} onRemove={canEdit ? removeAttachment : undefined} />
          )}
          {fileError && <p className="form-message note-file-error" role="alert">{fileError}</p>}
        </div>

        <div className="note-sheet-toolbar">
          <div className="note-tools">
            {canEdit && (
              <>
            <div className="color-menu-anchor">
              <button type="button" className="icon-button" aria-label="Change color" title="Background color" aria-expanded={colorsOpen} onClick={() => setColorsOpen((open) => !open)}>
                <Icon name="palette" />
              </button>
              {colorsOpen && (
                <ColorMenu
                  value={draft.background_color}
                  placement="above"
                  onPick={(color) => update({ background_color: color }, { immediate: true })}
                  onClose={() => setColorsOpen(false)}
                />
              )}
            </div>
            <button
              type="button"
              className={`icon-button ${drawingOpen ? "active" : ""}`}
              aria-pressed={drawingOpen}
              aria-label={drawingOpen ? "Hide drawing pad" : "Draw"}
              title={drawingOpen ? "Hide drawing pad" : "Draw"}
              onClick={() => { if (drawingOpen) save(); setDrawingOpen((open) => !open); }}
            >
              <Icon name="brush" />
            </button>
            {extrasEnabled && (
              <>
                <button type="button" className="icon-button" aria-label="Attach files" title="Attach files" disabled={uploading > 0} onClick={() => fileInputRef.current?.click()}>
                  <Icon name="paperclip" />
                </button>
                <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
              </>
            )}
              </>
            )}
            {isOwner && extrasEnabled && onShare && (
              <button
                type="button"
                className={`icon-button ${isShared ? "active" : ""}`}
                aria-label="Share note"
                title="Share"
                onClick={async () => {
                  if (!draftRef.current.id) await save({ force: true });
                  if (draftRef.current.id) onShare({ ...note, ...draftRef.current });
                }}
              >
                <Icon name="userPlus" />
              </button>
            )}
            {isOwner && (
              <button type="button" className="icon-button" aria-label="Delete note" title="Delete note" onClick={handleDelete}>
                <Icon name="trash" />
              </button>
            )}
          </div>
          <span className="note-status" role="status" aria-live="polite">{uploading ? "Uploading…" : status || ownerLabel}</span>
          <button type="button" className="note-close" onClick={close}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
