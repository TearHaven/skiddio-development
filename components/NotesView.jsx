"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { noteColorStyle } from "@/lib/noteColors";
import { NoteConflictError } from "@/lib/noteSync";
import Icon from "./Icon";
import ColorMenu from "./notes/ColorMenu";
import NoteEditor from "./notes/NoteEditor";
import NoteShareDialog from "./notes/NoteShareDialog";
import {
  NOTES_MIGRATION as MIGRATION_FILE,
  attachmentsOf,
  isImageEntry as isImage,
  openNoteFile as openFile,
  removeNoteFiles,
  signImageUrls,
  uploadNoteFiles,
} from "@/lib/noteStore";

function missingNoteColumns(error) {
  const message = error?.message || "";
  return /(pinned|attachments)/i.test(message) && /(column|schema cache)/i.test(message);
}

export default function NotesView({ userId, user, active }) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null); // { note, startWith, key }
  const [extrasEnabled, setExtrasEnabled] = useState(true); // pin + attachment columns exist
  const [urls, setUrls] = useState({});
  const [sharedNoteIds, setSharedNoteIds] = useState(() => new Set());
  const [sharingNote, setSharingNote] = useState(null);

  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  const editorKey = useRef(0);

  // ---------- signed links for private files ----------
  const loadImageUrls = useCallback(async (entries) => {
    const signed = await signImageUrls(entries, urlsRef.current);
    if (Object.keys(signed).length) setUrls((prev) => ({ ...prev, ...signed }));
  }, []);

  const loadSharedNoteIds = useCallback(async () => {
    // Shared with people, or with a link that's on
    const [members, links] = await Promise.all([
      supabase.from("note_members").select("note_id").eq("owner_id", userId),
      supabase.from("note_shares").select("note_id").eq("owner_id", userId).is("revoked_at", null),
    ]);
    const rows = [...(members.data || []), ...(links.error ? [] : links.data || [])];
    setSharedNoteIds(new Set(rows.map((row) => row.note_id)));
  }, [userId]);

  // ---------- newer versions saved by others (an open note looks for these) ----------
  const fetchNoteVersion = useCallback(async (id) => {
    const { data, error: versionError } = await supabase.from("notes").select("updated_at").eq("id", id).eq("user_id", userId).maybeSingle();
    if (versionError) throw versionError;
    return data?.updated_at ?? null;
  }, [userId]);

  const fetchLatestNote = useCallback(async (id) => {
    const { data, error: latestError } = await supabase.from("notes").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    if (latestError) throw latestError;
    if (data) {
      setNotes((prev) => prev.map((item) => (item.id === data.id ? data : item)));
      loadImageUrls(attachmentsOf(data));
    }
    return data;
  }, [userId, loadImageUrls]);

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
      loadSharedNoteIds();
    }

    load().catch((e) => { if (!cancelled) setError(`Could not load your notes: ${e.message}`); });
    return () => { cancelled = true; };
  }, [userId, loadImageUrls, loadSharedNoteIds]);

  // ---------- saving ----------
  // expectedUpdatedAt is the version this edit started from: if someone else saved since
  // (through a share or an edit link), nothing is written and the editor asks what to keep
  async function saveNote(draft, { expectedUpdatedAt = null } = {}) {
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
      if (!draft.id) return supabase.from("notes").insert({ ...payload, user_id: userId }).select().single();
      let query = supabase.from("notes").update(payload).eq("id", draft.id).eq("user_id", userId);
      if (expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);
      return query.select().maybeSingle();
    }

    let { data, error: saveError } = await write(extrasEnabled ? full : withoutExtras(full));
    if (saveError && missingNoteColumns(saveError)) {
      // The pin/attachments migration hasn't been run yet: save what we can
      setExtrasEnabled(false);
      ({ data, error: saveError } = await write(withoutExtras(full)));
    }
    if (saveError) throw saveError;
    if (!data) throw new NoteConflictError(); // changed or deleted since that version

    setNotes((prev) => [data, ...prev.filter((item) => item.id !== data.id)]);
    return data;
  }

  function withoutExtras(payload) {
    const { pinned, attachments, ...rest } = payload;
    return rest;
  }

  // From a note card: change only the color or pin, so an older copy of the text on the
  // card never replaces newer changes
  async function patchNote(note, patch) {
    const { data, error: patchError } = await supabase
      .from("notes")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", note.id)
      .eq("user_id", userId)
      .select()
      .single();
    if (patchError) {
      alert(`Could not update note: ${patchError.message}`);
      return;
    }
    setNotes((prev) => [data, ...prev.filter((item) => item.id !== data.id)]);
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

    await removeNoteFiles(attachmentsOf(note).map((entry) => entry.path));
    return true;
  }

  // ---------- attachments ----------
  async function uploadFiles(noteId, files) {
    const result = await uploadNoteFiles(userId, noteId, files);
    await loadImageUrls(result.entries);
    return result;
  }

  async function removeFile(path) {
    await removeNoteFiles([path]);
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
    sharedNoteIds,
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
          fetchVersion={fetchNoteVersion}
          fetchLatest={fetchLatestNote}
          onDelete={deleteNote}
          onUpload={uploadFiles}
          onRemoveFile={removeFile}
          onOpenFile={openFile}
          onShare={(note) => setSharingNote(note)}
          isShared={editing.note ? sharedNoteIds.has(editing.note.id) : false}
          onClose={() => setEditing(null)}
        />
      )}

      {sharingNote && (
        <NoteShareDialog
          note={sharingNote}
          user={user}
          onChanged={loadSharedNoteIds}
          onClose={() => setSharingNote(null)}
        />
      )}
    </section>
  );
}

export function NoteCard({ note, extrasEnabled, fileUrl, onOpen, onPatch, onDelete, sharedNoteIds, sharedBy, isNew = false, onRemoveShared }) {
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
        {sharedBy && (
          <span className="keep-card-owner">
            {isNew && <span className="new-pill">New</span>}
            {sharedBy}
          </span>
        )}
        {sharedNoteIds?.has(note.id) && (
          <span className="keep-card-files"><Icon name="users" size={13} /> Shared</span>
        )}
        {(images.length > 1 || otherFiles > 0) && (
          <span className="keep-card-files">
            <Icon name="paperclip" size={13} />
            {[images.length > 1 && `${images.length} images`, otherFiles > 0 && `${otherFiles} file${otherFiles > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>

      {extrasEnabled && !sharedBy && (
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

      {sharedBy ? (
        <div className="keep-card-actions">
          <button type="button" className="icon-button" aria-label="Remove from Shared with me" title="Remove from my list" onClick={() => onRemoveShared(note)}>
            <Icon name="close" size={16} />
          </button>
        </div>
      ) : (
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
      )}
    </article>
  );
}
