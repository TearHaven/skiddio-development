"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { noteColorStyle } from "@/lib/noteColors";
import Icon from "./Icon";
import ColorMenu from "./notes/ColorMenu";
import NoteEditor from "./notes/NoteEditor";
import { ATTACHMENT_BUCKET, isImage } from "./notes/attachments";

const MIGRATION_FILE = "supabase/migrations/20261206_add_note_pins_and_attachments.sql";

function missingNoteColumns(error) {
  const message = error?.message || "";
  return /(pinned|attachments)/i.test(message) && /(column|schema cache)/i.test(message);
}

function storageErrorMessage(error) {
  const message = error?.message || String(error);
  if (/bucket not found/i.test(message)) {
    return `File storage isn't set up yet. Run ${MIGRATION_FILE} in the Supabase SQL Editor.`;
  }
  return message;
}

function safeFileName(name) {
  return name.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(-100) || "file";
}

function attachmentsOf(note) {
  return Array.isArray(note?.attachments) ? note.attachments : [];
}

export default function NotesView({ userId, active }) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null); // { note, startWith, key }
  const [extrasEnabled, setExtrasEnabled] = useState(true); // pin + attachment columns exist
  const [urls, setUrls] = useState({});

  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  const editorKey = useRef(0);

  // ---------- signed links for private files ----------
  const loadImageUrls = useCallback(async (entries) => {
    const paths = entries.filter(isImage).map((entry) => entry.path).filter((path) => !urlsRef.current[path]);
    if (!paths.length) return;
    const { data, error: urlError } = await supabase.storage.from(ATTACHMENT_BUCKET).createSignedUrls(paths, 60 * 60);
    if (urlError || !data) return;
    setUrls((prev) => {
      const next = { ...prev };
      for (const item of data) if (item.signedUrl) next[item.path] = item.signedUrl;
      return next;
    });
  }, []);

  async function openFile(entry) {
    const { data, error: urlError } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(entry.path, 60, isImage(entry) ? undefined : { download: entry.name });
    if (urlError) {
      alert(`Could not open ${entry.name}: ${storageErrorMessage(urlError)}`);
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener");
  }

  // ---------- loading ----------
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setError("");
      const { data, error: loadError } = await supabase
        .from("notes")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      if (cancelled) return;
      if (loadError) {
        setError(`Could not load your notes: ${loadError.message}`);
        return;
      }
      const rows = data || [];
      setNotes(rows);
      setLoaded(true);
      if (rows.length && !("pinned" in rows[0])) setExtrasEnabled(false);
      loadImageUrls(rows.flatMap(attachmentsOf));
    }

    load().catch((e) => { if (!cancelled) setError(`Could not load your notes: ${e.message}`); });
    return () => { cancelled = true; };
  }, [userId, loadImageUrls]);

  // ---------- saving ----------
  async function saveNote(draft) {
    const full = {
      title: draft.title.trim(),
      content: draft.content,
      background_color: draft.background_color,
      drawing_data: draft.drawing_data,
      pinned: Boolean(draft.pinned),
      attachments: draft.attachments || [],
      updated_at: new Date().toISOString(),
    };

    async function write(payload) {
      return draft.id
        ? supabase.from("notes").update(payload).eq("id", draft.id).eq("user_id", userId).select().single()
        : supabase.from("notes").insert({ ...payload, user_id: userId }).select().single();
    }

    let { data, error: saveError } = await write(extrasEnabled ? full : withoutExtras(full));
    if (saveError && missingNoteColumns(saveError)) {
      // The pin/attachments migration hasn't been run yet: save what we can
      setExtrasEnabled(false);
      ({ data, error: saveError } = await write(withoutExtras(full)));
    }
    if (saveError) throw saveError;

    setNotes((prev) => [data, ...prev.filter((item) => item.id !== data.id)]);
    return data;
  }

  function withoutExtras(payload) {
    const { pinned, attachments, ...rest } = payload;
    return rest;
  }

  async function patchNote(note, patch) {
    try {
      await saveNote({
        ...note,
        title: note.title || "",
        content: note.content || "",
        attachments: attachmentsOf(note),
        ...patch,
      });
    } catch (e) {
      alert(`Could not update note: ${e.message}`);
    }
  }

  async function deleteNote(note) {
    if (!window.confirm(`Delete "${note.title || "this note"}"?${attachmentsOf(note).length ? " Its attachments will be deleted too." : ""}`)) {
      return false;
    }
    const { error: deleteError } = await supabase.from("notes").delete().eq("id", note.id).eq("user_id", userId);
    if (deleteError) {
      alert(`Could not delete note: ${deleteError.message}`);
      return false;
    }
    setNotes((prev) => prev.filter((item) => item.id !== note.id));

    const paths = attachmentsOf(note).map((entry) => entry.path);
    if (paths.length) await supabase.storage.from(ATTACHMENT_BUCKET).remove(paths);
    return true;
  }

  // ---------- attachments ----------
  async function uploadFiles(noteId, files) {
    const results = await Promise.all(files.map(async (file) => {
      const type = file.type || "application/octet-stream";
      const path = `${userId}/${noteId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
      const { error: uploadError } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .upload(path, file, { contentType: type });
      return uploadError
        ? { error: `${file.name}: ${storageErrorMessage(uploadError)}` }
        : { entry: { path, name: file.name, size: file.size, type } };
    }));
    const entries = results.filter((item) => item.entry).map((item) => item.entry);
    const errors = results.filter((item) => item.error).map((item) => item.error);
    await loadImageUrls(entries);
    return { entries, errors };
  }

  async function removeFile(path) {
    await supabase.storage.from(ATTACHMENT_BUCKET).remove([path]);
  }

  // ---------- view ----------
  function openEditor(note, startWith = null) {
    editorKey.current += 1;
    setEditing({ note, startWith, key: editorKey.current });
  }

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return notes;
    return notes.filter((note) =>
      [note.title, note.content, ...attachmentsOf(note).map((entry) => entry.name)]
        .some((text) => text?.toLowerCase().includes(term)));
  }, [notes, query]);

  const pinned = filtered.filter((note) => note.pinned);
  const others = filtered.filter((note) => !note.pinned);
  const fileUrl = (path) => urls[path];

  const cardProps = {
    extrasEnabled,
    fileUrl,
    onOpen: (note) => openEditor(note),
    onPatch: patchNote,
    onDelete: deleteNote,
  };

  return (
    <section id="notes-view" className={`keep ${active ? "" : "hidden"}`} aria-label="Notes">
      <div className="keep-toolbar">
        <label className="keep-search">
          <Icon name="search" />
          <input type="search" placeholder="Search notes" aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <div className="keep-composer">
        <button type="button" className="keep-composer-open" onClick={() => openEditor(null)}>Take a note…</button>
        <button type="button" className="icon-button" title="New note with drawing" aria-label="New note with drawing" onClick={() => openEditor(null, "draw")}>
          <Icon name="brush" />
        </button>
        {extrasEnabled && (
          <button type="button" className="icon-button" title="New note with attachment" aria-label="New note with attachment" onClick={() => openEditor(null, "attach")}>
            <Icon name="paperclip" />
          </button>
        )}
      </div>

      {!extrasEnabled && (
        <p className="keep-banner" role="status">
          Pinning and attachments are off until you run <code>{MIGRATION_FILE}</code> in the Supabase SQL Editor.
        </p>
      )}
      {error && <p className="notes-error" role="alert">{error}</p>}

      {loaded && notes.length === 0 && (
        <div className="keep-empty">
          <Icon name="notes" size={48} />
          <p>Notes you add appear here</p>
        </div>
      )}
      {loaded && notes.length > 0 && filtered.length === 0 && (
        <div className="keep-empty"><p>No notes match “{query}”.</p></div>
      )}

      {pinned.length > 0 && (
        <>
          <h3 className="keep-section">Pinned</h3>
          <div className="keep-grid">{pinned.map((note) => <NoteCard key={note.id} note={note} {...cardProps} />)}</div>
          {others.length > 0 && <h3 className="keep-section">Others</h3>}
        </>
      )}
      {others.length > 0 && (
        <div className="keep-grid">{others.map((note) => <NoteCard key={note.id} note={note} {...cardProps} />)}</div>
      )}

      {editing && (
        <NoteEditor
          key={editing.key}
          note={editing.note}
          startWith={editing.startWith}
          extrasEnabled={extrasEnabled}
          fileUrl={fileUrl}
          onSave={saveNote}
          onDelete={deleteNote}
          onUpload={uploadFiles}
          onRemoveFile={removeFile}
          onOpenFile={openFile}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function NoteCard({ note, extrasEnabled, fileUrl, onOpen, onPatch, onDelete }) {
  const [colorsOpen, setColorsOpen] = useState(false);
  const attachments = attachmentsOf(note);
  const images = attachments.filter(isImage);
  const otherFiles = attachments.length - images.length;
  const cover = images[0] ? fileUrl(images[0].path) : null;
  const title = note.title === "Untitled note" && !note.content ? "" : note.title;

  return (
    <article
      className={`keep-card note-colored ${colorsOpen ? "is-menu-open" : ""}`}
      style={noteColorStyle(note.background_color)}
    >
      <button type="button" className="keep-card-open" onClick={() => onOpen(note)} aria-label={`Open ${title || "note"}`} />

      {cover && <img className="keep-card-cover" src={cover} alt="" />}
      {!cover && note.drawing_data && <img className="keep-card-drawing" src={note.drawing_data} alt="" />}

      <div className="keep-card-body">
        {title && <h4>{title}</h4>}
        {note.content && <p>{note.content}</p>}
        {!title && !note.content && !cover && !note.drawing_data && <p className="muted">Empty note</p>}
        {(images.length > 1 || otherFiles > 0) && (
          <span className="keep-card-files">
            <Icon name="paperclip" size={13} />
            {[images.length > 1 && `${images.length} images`, otherFiles > 0 && `${otherFiles} file${otherFiles > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>

      {extrasEnabled && (
        <button
          type="button"
          className={`icon-button keep-card-pin ${note.pinned ? "active" : ""}`}
          aria-pressed={Boolean(note.pinned)}
          aria-label={note.pinned ? "Unpin note" : "Pin note"}
          title={note.pinned ? "Unpin" : "Pin"}
          onClick={() => onPatch(note, { pinned: !note.pinned })}
        >
          <Icon name="pin" size={16} />
        </button>
      )}

      <div className="keep-card-actions">
        <div className="color-menu-anchor">
          <button type="button" className="icon-button" aria-label="Change color" title="Background color" aria-expanded={colorsOpen} onClick={() => setColorsOpen((open) => !open)}>
            <Icon name="palette" size={16} />
          </button>
          {colorsOpen && (
            <ColorMenu value={note.background_color} onPick={(color) => onPatch(note, { background_color: color })} onClose={() => setColorsOpen(false)} />
          )}
        </div>
        <button type="button" className="icon-button" aria-label="Delete note" title="Delete note" onClick={() => onDelete(note)}>
          <Icon name="trash" size={16} />
        </button>
      </div>
    </article>
  );
}
