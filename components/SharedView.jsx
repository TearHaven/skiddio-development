"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizeEmail, sharingErrorMessage } from "@/lib/sharing";
import { isNewShare } from "@/lib/notifications";
import { calendarSharingErrorMessage } from "@/lib/calendarSharing";
import { attachmentsOf, openNoteFile, removeNoteFiles, signImageUrls, uploadNoteFiles } from "@/lib/noteStore";
import Icon from "./Icon";
import SharedCalendar from "./SharedCalendar";
import NoteEditor from "./notes/NoteEditor";
import { NoteConflictError } from "@/lib/noteSync";
import { NoteCard } from "./NotesView";

// The schedule changed under you: deleted, or its owner made it private
const GONE_OR_PRIVATE = "This schedule was deleted or made private by its owner.";

function ownerLabel(row) {
  return row.owner_name || row.owner_email || "Someone";
}

function accessLabel(permission) {
  return permission === "edit" ? "Can edit" : "View only";
}

// Saved from a link: access follows the link, which the owner can change at any time
function noteAccessLabel(row) {
  return row?.via_link ? "Via link" : accessLabel(row?.permission);
}

export default function SharedView({ user, active, refreshKey = 0, newSince = null, initialTab = "calendars" }) {
  const myEmail = normalizeEmail(user.email);
  const [tab, setTab] = useState(initialTab);
  const [calendars, setCalendars] = useState([]);
  const [noteRows, setNoteRows] = useState([]); // note_members rows for me
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [openCalendar, setOpenCalendar] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editingPermission, setEditingPermission] = useState(null);
  const [urls, setUrls] = useState({});
  const urlsRef = useRef(urls);
  urlsRef.current = urls;

  const load = useCallback(async () => {
    setError("");
    const [calendarResult, noteResult] = await Promise.all([
      supabase.from("calendar_members").select("*").eq("member_email", myEmail).order("created_at", { ascending: false }),
      supabase.from("note_members").select("*").eq("member_email", myEmail).order("created_at", { ascending: false }),
    ]);
    const firstError = calendarResult.error || noteResult.error;
    if (firstError) {
      setError(sharingErrorMessage(firstError));
      setLoaded(true);
      return;
    }
    setCalendars(calendarResult.data || []);
    setNoteRows(noteResult.data || []);

    const ids = (noteResult.data || []).map((row) => row.note_id);
    if (ids.length) {
      const { data: noteData, error: notesError } = await supabase.from("notes").select("*").in("id", ids).order("updated_at", { ascending: false });
      if (notesError) setError(notesError.message);
      setNotes(noteData || []);
      const signed = await signImageUrls((noteData || []).flatMap(attachmentsOf), urlsRef.current);
      if (Object.keys(signed).length) setUrls((prev) => ({ ...prev, ...signed }));
    } else {
      setNotes([]);
    }
    setLoaded(true);
  }, [myEmail]);

  useEffect(() => {
    if (active) load();
  }, [active, load, refreshKey]);

  const membershipByNote = useMemo(() => new Map(noteRows.map((row) => [row.note_id, row])), [noteRows]);

  // ---------- calendars ----------
  const calendarSource = useMemo(() => {
    if (!openCalendar) return null;
    const ownerId = openCalendar.owner_id;
    return {
      // { permission, events } with private schedules reduced to their times; null = no access
      async load() {
        const { data, error: loadError } = await supabase.rpc("get_member_calendar", { p_owner: ownerId });
        if (loadError) throw loadError;
        return data;
      },
      async loadActivity(offset) {
        const { data, error } = await supabase.rpc("get_calendar_activity", {
          p_owner: ownerId,
          p_offset: offset,
        });
        if (error) throw new Error(calendarSharingErrorMessage(error));
        return data || [];
      },
      async save(taskId, schedule) {
        const values = {
          title: schedule.title.trim(),
          task_date: schedule.date,
          end_date: schedule.endDate,
          start_time: schedule.startTime,
          end_time: schedule.endTime,
          note: schedule.note || null,
        };
        const query = taskId
          ? supabase.from("tasks").update(values).eq("id", taskId).eq("user_id", ownerId).select().maybeSingle()
          : supabase.from("tasks").insert({ ...values, user_id: ownerId }).select().single();
        const { data, error: saveError } = await query;
        if (saveError) throw saveError;
        if (!data) throw new Error(GONE_OR_PRIVATE);
        return data;
      },
      async setCompletion(taskId, completed) {
        const { data, error: updateError } = await supabase
          .from("tasks")
          .update({ completed })
          .eq("id", taskId)
          .eq("user_id", ownerId)
          .select("id")
          .maybeSingle();
        if (updateError) throw updateError;
        if (!data) throw new Error(GONE_OR_PRIVATE);
      },
    };
  }, [openCalendar]);

  async function removeCalendar(row) {
    if (!window.confirm(`Remove ${ownerLabel(row)}'s calendar from your list? You'll need a new invite or the link to get it back.`)) return;
    const { error: deleteError } = await supabase.from("calendar_members").delete().eq("id", row.id);
    if (deleteError) {
      setError(sharingErrorMessage(deleteError));
      return;
    }
    setCalendars((prev) => prev.filter((item) => item.id !== row.id));
    if (openCalendar?.id === row.id) setOpenCalendar(null);
  }

  // ---------- notes ----------
  async function removeNote(note) {
    const row = membershipByNote.get(note.id);
    if (!row || !window.confirm(`Remove "${note.title || "this note"}" from your list?`)) return;
    const { error: deleteError } = await supabase.from("note_members").delete().eq("id", row.id);
    if (deleteError) {
      setError(sharingErrorMessage(deleteError));
      return;
    }
    setNoteRows((prev) => prev.filter((item) => item.id !== row.id));
    setNotes((prev) => prev.filter((item) => item.id !== note.id));
  }

  // Saved only if nobody changed the note since expectedUpdatedAt (see NoteEditor)
  async function saveSharedNote(draft, { expectedUpdatedAt = null } = {}) {
    let query = supabase
      .from("notes")
      .update({
        title: draft.title.trim(),
        content: draft.content,
        background_color: draft.background_color,
        drawing_data: draft.drawing_data,
        attachments: draft.attachments || [],
        updated_at: new Date().toISOString(),
      })
      .eq("id", draft.id);
    if (expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);
    const { data, error: saveError } = await query.select().maybeSingle();
    if (saveError) throw saveError;
    if (!data) throw new NoteConflictError();
    setNotes((prev) => prev.map((item) => (item.id === data.id ? data : item)));
    return data;
  }

  // Newer versions of the open note, saved by its owner or other people
  const fetchNoteVersion = useCallback(async (id) => {
    const { data, error: versionError } = await supabase.from("notes").select("updated_at").eq("id", id).maybeSingle();
    if (versionError) throw versionError;
    return data?.updated_at ?? null;
  }, []);

  const fetchLatestNote = useCallback(async (id) => {
    const { data, error: latestError } = await supabase.from("notes").select("*").eq("id", id).maybeSingle();
    if (latestError) throw latestError;
    if (data) {
      setNotes((prev) => prev.map((item) => (item.id === data.id ? data : item)));
      const signed = await signImageUrls(attachmentsOf(data), urlsRef.current);
      if (Object.keys(signed).length) setUrls((prev) => ({ ...prev, ...signed }));
    }
    return data;
  }, []);

  async function uploadToSharedNote(noteId, files) {
    const note = notes.find((item) => item.id === noteId);
    const result = await uploadNoteFiles(note.user_id, noteId, files);
    const signed = await signImageUrls(result.entries, urlsRef.current);
    if (Object.keys(signed).length) setUrls((prev) => ({ ...prev, ...signed }));
    return result;
  }

  // What you can do right now (a link's access can change after you saved it)
  async function openNote(note) {
    const row = membershipByNote.get(note.id);
    const { data, error: permissionError } = await supabase.rpc("skiddio_note_permission", { p_note: note.id, p_owner: note.user_id });
    setEditingPermission(permissionError ? row?.permission || "view" : data || "view");
    setEditing(note);
  }

  const editingRow = editing ? membershipByNote.get(editing.id) : null;

  return (
    <section className={`shared-page ${active ? "" : "hidden"}`} aria-label="Shared with me">
      <div className="tabs" role="tablist" aria-label="Shared items">
        <button type="button" role="tab" aria-selected={tab === "calendars"} className={tab === "calendars" ? "active" : ""} onClick={() => setTab("calendars")}>
          <Icon name="calendar" size={16} /> Calendars <span className="tab-count">{calendars.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "active" : ""} onClick={() => { setTab("notes"); setOpenCalendar(null); }}>
          <Icon name="notes" size={16} /> Notes <span className="tab-count">{notes.length}</span>
        </button>
      </div>

      {error && <p className="notes-error" role="alert">{error}</p>}

      {tab === "calendars" && (
        openCalendar ? (
          <div className="shared-open-calendar">
            <button type="button" className="link-button shared-back" onClick={() => setOpenCalendar(null)}>← All shared calendars</button>
            <SharedCalendar
              key={openCalendar.id}
              source={calendarSource}
              title={`${ownerLabel(openCalendar)}'s calendar`}
              user={user}
            />
          </div>
        ) : (
          <>
            {loaded && !calendars.length && !error && (
              <div className="keep-empty">
                <Icon name="calendar" size={48} />
                <p>Calendars people share with you appear here</p>
                <p className="muted small">Ask them to share with {user.email}, or open their calendar link and choose “Save to Shared with me”.</p>
              </div>
            )}
            <div className="shared-calendar-list">
              {calendars.map((row) => (
                <article key={row.id} className="shared-item panel">
                  <button type="button" className="shared-item-open" onClick={() => setOpenCalendar(row)} aria-label={`Open ${ownerLabel(row)}'s calendar`} />
                  <span className="avatar" aria-hidden="true">{ownerLabel(row).slice(0, 1).toUpperCase()}</span>
                  <div className="shared-item-text">
                    <strong>{ownerLabel(row)}'s calendar</strong>
                    {row.owner_email && row.owner_name && <span className="muted small">{row.owner_email}</span>}
                    <span className="shared-item-tags">
                      {isNewShare(row, newSince) && <span className="new-pill">New</span>}
                      <span className="card-label card-label--blue">{row.via_link ? "Group link" : accessLabel(row.permission)}</span>
                    </span>
                  </div>
                  <button type="button" className="icon-button shared-item-remove" aria-label="Remove from Shared with me" title="Remove from my list" onClick={() => removeCalendar(row)}>
                    <Icon name="close" size={16} />
                  </button>
                </article>
              ))}
            </div>
          </>
        )
      )}

      {tab === "notes" && (
        <>
          {loaded && !notes.length && !error && (
            <div className="keep-empty">
              <Icon name="notes" size={48} />
              <p>Notes people share with you appear here</p>
            </div>
          )}
          <div className="keep-grid">
            {notes.map((note) => {
              const row = membershipByNote.get(note.id);
              return (
                <NoteCard
                  key={note.id}
                  note={note}
                  extrasEnabled
                  fileUrl={(path) => urls[path]}
                  sharedBy={`${row ? ownerLabel(row) : "Shared"} · ${noteAccessLabel(row)}`}
                  isNew={isNewShare(row || {}, newSince)}
                  onOpen={openNote}
                  onRemoveShared={removeNote}
                />
              );
            })}
          </div>
        </>
      )}

      {editing && (
        <NoteEditor
          key={editing.id}
          note={editing}
          extrasEnabled
          canEdit={editingPermission === "edit"}
          isOwner={false}
          ownerLabel={`Shared by ${editingRow ? ownerLabel(editingRow) : "someone"} · ${accessLabel(editingPermission)}`}
          fileUrl={(path) => urls[path]}
          onSave={saveSharedNote}
          fetchVersion={fetchNoteVersion}
          fetchLatest={fetchLatestNote}
          onDelete={async () => false}
          onUpload={uploadToSharedNote}
          onRemoveFile={(path) => removeNoteFiles([path])}
          onOpenFile={openNoteFile}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
