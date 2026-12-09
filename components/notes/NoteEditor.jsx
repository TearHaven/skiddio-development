"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { noteColorStyle } from "@/lib/noteColors";
import { CHECK_EVERY, NoteConflictError, noteDraft, sameVersion } from "@/lib/noteSync";
import Icon from "../Icon";
import ColorMenu from "./ColorMenu";
import DrawingPad from "./DrawingPad";
import { AttachmentList, MAX_FILE_BYTES, formatBytes } from "./attachments";

const SAVE_DELAY = 700;

function isEmpty(draft) {
  return !draft.title.trim() && !draft.content.trim() && !draft.drawing_data && !draft.attachments.length;
}

// The open note. Changes save on their own shortly after you stop typing and when it closes.
// `inline` shows it on the page instead of in a pop-up (the note share-link page).
//
// Other people may be changing the same note. Each save names the version it started
// from: onSave(draft, { expectedUpdatedAt }) throws NoteConflictError when someone else
// has saved since. While the note is open it also looks for newer versions, through
// fetchVersion(id) (its updated_at, or null once it's gone) and fetchLatest(id). A newer
// version simply replaces what's shown when nothing here is unsaved; otherwise you
// choose whether to keep your version or use theirs.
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
  fetchVersion,
  fetchLatest,
  checkEvery = CHECK_EVERY,
  isShared = false,
  canEdit = true,
  isOwner = true,
  ownerLabel = "",
  inline = false,
}) {
  const dialogRef = useRef(null);
  const fileInputRef = useRef(null);
  const contentRef = useRef(null);

  const [draft, setDraft] = useState(() => noteDraft(note));
  const draftRef = useRef(draft);
  const dirty = useRef(false);
  const timer = useRef(null);
  const chain = useRef(Promise.resolve());
  const baseVersion = useRef(note?.updated_at || null); // the saved version this draft builds on
  const saving = useRef(0);

  const [status, setStatus] = useState("");
  const [drawingOpen, setDrawingOpen] = useState(startWith === "draw");
  const [padKey, setPadKey] = useState(0);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [fileError, setFileError] = useState("");
  // A newer version someone else saved while you were editing: { note } (null while it
  // loads), or { gone: true } once the note was deleted or stopped being shared with you
  const [remote, setRemote] = useState(null);
  const remoteRef = useRef(null);
  const [keeping, setKeeping] = useState(false); // saving your version over theirs

  // Always-current values for timers and async work
  const live = useRef({});
  live.current = { canEdit, drawingOpen, uploading, fetchVersion, fetchLatest };

  useEffect(() => {
    if (!inline) dialogRef.current.showModal();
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

  function showRemote(next) {
    remoteRef.current = next;
    setRemote(next);
  }

  // Show a saved version in place of the draft
  function applyVersion(saved, message) {
    clearTimeout(timer.current);
    draftRef.current = { ...noteDraft(saved), id: draftRef.current.id || saved.id || null };
    setDraft(draftRef.current);
    baseVersion.current = saved.updated_at || null;
    dirty.current = false;
    setPadKey((key) => key + 1); // an open drawing pad reloads with this version's drawing
    showRemote(null);
    setStatus(message);
  }

  // A newer version turned up (null: the note is gone)
  function receive(latest) {
    if (!latest) {
      showRemote({ gone: true });
      if (dirty.current) setStatus("Not saved");
      return;
    }
    if (sameVersion(latest.updated_at, baseVersion.current)) return;
    const { canEdit: editable, drawingOpen: drawing, uploading: files } = live.current;
    if (!dirty.current && !drawing && !files && !remoteRef.current) {
      // Nothing here would be lost
      applyVersion(latest, editable ? "Updated with the latest changes" : "");
      return;
    }
    showRemote({ note: latest });
    if (dirty.current) setStatus("Not saved");
  }

  // A save was refused because someone else saved first: load theirs to choose from
  async function loadConflict() {
    if (!remoteRef.current) showRemote({ note: null });
    try {
      const latest = await live.current.fetchLatest?.(draftRef.current.id);
      if (latest === undefined || !remoteRef.current) return;
      showRemote(latest ? { note: latest } : { gone: true });
    } catch {
      // The regular check for newer versions tries again
    }
  }

  // Look for newer versions while the note is open
  const noteId = draft.id;
  const canCheck = Boolean(fetchVersion && fetchLatest);
  useEffect(() => {
    if (!noteId || !canCheck) return undefined;
    let active = true;
    let checking = false;

    async function check() {
      if (checking || document.hidden || saving.current) return;
      checking = true;
      try {
        const version = await live.current.fetchVersion(noteId);
        if (!active || saving.current || version === undefined) return;
        if (version !== null
          && (sameVersion(version, baseVersion.current) || sameVersion(version, remoteRef.current?.note?.updated_at))) return;
        const latest = await live.current.fetchLatest(noteId);
        if (active && !saving.current && latest !== undefined) receive(latest);
      } catch {
        // Offline or a hiccup: try again next time
      } finally {
        checking = false;
      }
    }

    check();
    const interval = setInterval(check, checkEvery);
    const onVisible = () => {
      if (!document.hidden) check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // receive() only reads refs, so the first one stays correct
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId, canCheck, checkEvery]);

  // Resolves to whether this save went through
  function save({ force = false, overwrite = false } = {}) {
    clearTimeout(timer.current);
    if (!canEdit) return chain.current.then(() => false);
    if (!dirty.current && !force) return chain.current.then(() => false);
    if (remoteRef.current && !overwrite) return chain.current.then(() => false); // waiting for you to choose
    dirty.current = false;

    let saved = false;
    chain.current = chain.current.then(async () => {
      const current = draftRef.current;
      if (!current.id && isEmpty(current) && !force) return;
      // Save over the version you're looking at: the last one saved here, or theirs
      // when you chose to keep yours
      const version = overwrite ? remoteRef.current?.note?.updated_at : baseVersion.current;
      setStatus("Saving…");
      saving.current += 1;
      try {
        const result = await onSave(current, { expectedUpdatedAt: current.id ? version || null : null });
        if (result?.updated_at) baseVersion.current = result.updated_at;
        if (!draftRef.current.id) {
          draftRef.current = { ...draftRef.current, id: result.id };
          setDraft((prev) => ({ ...prev, id: result.id }));
        }
        if (overwrite) showRemote(null);
        setStatus("Saved");
        saved = true;
      } catch (error) {
        dirty.current = true;
        if (error instanceof NoteConflictError) {
          setStatus("Not saved");
          await loadConflict();
        } else {
          setStatus(`Not saved: ${error.message}`);
        }
      } finally {
        saving.current -= 1;
      }
    });
    return chain.current.then(() => saved);
  }

  function update(patch, { immediate = false } = {}) {
    draftRef.current = { ...draftRef.current, ...patch };
    setDraft(draftRef.current);
    dirty.current = true;
    clearTimeout(timer.current);
    if (immediate) return save();
    timer.current = setTimeout(save, SAVE_DELAY);
    return chain.current.then(() => false);
  }

  async function keepMine() {
    setKeeping(true);
    await save({ force: true, overwrite: true });
    setKeeping(false);
  }

  function takeTheirs() {
    if (remoteRef.current?.note) applyVersion(remoteRef.current.note, "Showing the latest version");
  }

  function close() {
    if (remoteRef.current && dirty.current
      && !window.confirm("Your latest changes to this note aren't saved. Close anyway and drop them?")) return;
    save();
    onClose?.();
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
    const saved = await update({ attachments: draftRef.current.attachments.filter((item) => item.path !== entry.path) }, { immediate: true });
    // Delete the stored file only once the saved note no longer lists it
    if (saved) onRemoveFile(entry.path);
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

  const sheet = (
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
              key={padKey}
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

        {remote && (
          <div className="note-conflict" role="alert">
            {remote.gone ? (
              <p>This note was deleted or is no longer shared with you{canEdit ? ", so your changes can't be saved" : ""}.</p>
            ) : (
              <>
                <p>Someone else changed this note while you were editing.</p>
                {!canEdit ? null : remote.note ? (
                  <>
                    <div className="note-conflict-actions">
                      <button type="button" className="btn btn-primary btn-inline" onClick={keepMine} disabled={keeping}>
                        {keeping ? "Saving…" : "Keep my version"}
                      </button>
                      <button type="button" className="btn calendar-btn-secondary btn-inline" onClick={takeTheirs} disabled={keeping}>
                        Use their version
                      </button>
                    </div>
                    <p className="note-conflict-hint">Keeping yours saves it over their changes. Using theirs drops what you haven't saved.</p>
                  </>
                ) : (
                  <p className="note-conflict-hint">Loading their version…</p>
                )}
              </>
            )}
          </div>
        )}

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
          {onClose && <button type="button" className="note-close" onClick={close}>Close</button>}
        </div>
      </div>
  );

  if (inline) {
    return <section className="note-inline" aria-label={draft.title || "Note"}>{sheet}</section>;
  }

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
      {sheet}
    </dialog>
  );
}
