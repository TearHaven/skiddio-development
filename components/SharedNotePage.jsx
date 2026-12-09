"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { NoteConflictError } from "@/lib/noteSync";
import { sharingErrorMessage } from "@/lib/sharing";
import Icon from "./Icon";
import NoteEditor from "./notes/NoteEditor";
import { formatBytes } from "./notes/attachments";

const CHECK_EVERY = 5000;
const INVALID = "This share link is invalid or has been turned off.";

// A note opened from its share link (/share/note#token). Anyone with the link can read
// it; an edit link also lets them change the text, color and drawing. Signing in lets
// them save it to "Shared with me" (and open its files). Changes other people save show
// up on their own; if they clash with yours, the editor asks what to keep.
export default function SharedNotePage({ token }) {
  const [shared, setShared] = useState(null); // { permission, owner_name, is_owner, note }
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0); // bumps to restart the editor (new access)
  const [signedIn, setSignedIn] = useState(false);
  const [joinState, setJoinState] = useState("idle"); // idle | saving | saved | error
  const [joinError, setJoinError] = useState("");
  const latest = useRef(null); // the newest copy from the regular check

  const fetchNote = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_shared_note", { p_token: token });
    if (error) throw new Error(/invalid or has been revoked/i.test(error.message) ? INVALID : sharingErrorMessage(error));
    return data;
  }, [token]);

  const show = useCallback((data) => {
    latest.current = data;
    setShared(data);
    setVersion((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    if (!/^[0-9a-f]{64}$/.test(token)) {
      setLoadError(INVALID);
      return undefined;
    }
    fetchNote()
      .then((data) => active && show(data))
      .catch((error) => active && setLoadError(error.message));
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.session?.user));
    });
    return () => { active = false; };
  }, [token, fetchNote, show]);

  // Check every few seconds: a turned-off link closes the note and new access restarts
  // the editor; the editor reads the newest copy from here (see fetchVersion below)
  const ready = Boolean(shared);
  const permission = shared?.permission;
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const data = await fetchNote();
        latest.current = data;
        if (data.permission !== permission) show(data);
      } catch (error) {
        if (error.message === INVALID) {
          setShared(null);
          setLoadError(INVALID);
        }
      }
    }, CHECK_EVERY);
    return () => clearInterval(timer);
  }, [ready, permission, fetchNote, show]);

  // For the editor: the newest version seen by the check above (no extra request)...
  const fetchVersion = useCallback(async () => latest.current?.note.updated_at, []);
  // ...and the note as it is right now
  const fetchLatest = useCallback(async () => {
    const data = await fetchNote();
    latest.current = data;
    return { ...data.note, attachments: [] };
  }, [fetchNote]);

  // Saved only if nobody changed the note since expectedUpdatedAt
  async function saveNote(draft, { expectedUpdatedAt = null } = {}) {
    const { data, error } = await supabase.rpc("save_shared_note", {
      p_token: token,
      p_title: draft.title.trim(),
      p_content: draft.content,
      p_background_color: draft.background_color,
      p_drawing_data: draft.drawing_data,
      p_expected_updated_at: expectedUpdatedAt,
    });
    if (error) throw new Error(/invalid or has been revoked/i.test(error.message) ? INVALID : sharingErrorMessage(error));
    if (data.conflict) throw new NoteConflictError();
    return { id: data.id, updated_at: data.updated_at };
  }

  async function saveToList() {
    setJoinState("saving");
    setJoinError("");
    const { error } = await supabase.rpc("join_shared_note", { p_token: token });
    if (error) {
      setJoinState("error");
      setJoinError(sharingErrorMessage(error));
    } else {
      setJoinState("saved");
    }
  }

  if (!shared) {
    return (
      <main className="shared-calendar-page shared-note-page">
        <header className="shared-calendar-brand"><span>SKIDDIO</span><span>Shared note</span></header>
        <section className="card shared-calendar-message" role={loadError ? "alert" : "status"}>
          {loadError ? (
            <>
              <p>{loadError}</p>
              <p><Link className="link-button" href="/">Go to Skiddio</Link></p>
            </>
          ) : "Opening shared note…"}
        </section>
      </main>
    );
  }

  const canEdit = shared.permission === "edit";
  const files = shared.note.attachments || [];

  let saveControl;
  if (shared.is_owner) {
    saveControl = <Link className="btn btn-primary btn-inline" href="/dashboard">This is your note · Open Skiddio</Link>;
  } else if (!signedIn) {
    saveControl = <Link className="btn btn-primary btn-inline" href={`/dashboard#joinNote=${token}`}>Sign in to save</Link>;
  } else if (joinState === "saved") {
    saveControl = <Link className="btn btn-primary btn-inline" href="/dashboard#shared">Saved · Open Shared with me</Link>;
  } else {
    saveControl = (
      <button type="button" className="btn btn-primary btn-inline" onClick={saveToList} disabled={joinState === "saving"}>
        {joinState === "saving" ? "Saving…" : "Save to Shared with me"}
      </button>
    );
  }

  return (
    <main className="shared-calendar-page shared-note-page">
      <header className="shared-calendar-brand">
        <span>SKIDDIO</span>
        <span>Shared note</span>
        <span className={`shared-calendar-role ${canEdit ? "is-editor" : ""}`}>{canEdit ? "Editor access" : "Viewer access"}</span>
      </header>

      <div className="shared-note-bar">
        <span className="muted">Shared by <strong>{shared.owner_name}</strong></span>
        {saveControl}
      </div>
      {joinError && <p className="shared-calendar-error" role="alert">{joinError}</p>}

      <NoteEditor
        key={version}
        inline
        note={{ ...shared.note, attachments: [] }}
        extrasEnabled={false}
        canEdit={canEdit}
        isOwner={false}
        ownerLabel={canEdit ? "Changes save on their own" : "View only"}
        fileUrl={() => null}
        onSave={saveNote}
        fetchVersion={fetchVersion}
        fetchLatest={fetchLatest}
        checkEvery={1000}
        onDelete={async () => false}
        onUpload={async () => ({ entries: [], errors: [] })}
        onRemoveFile={() => {}}
        onOpenFile={() => {}}
      />

      {files.length > 0 && (
        <section className="shared-note-files" aria-label="Files">
          <h3>Files</h3>
          <ul>
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <Icon name="paperclip" size={14} />
                <span>{file.name}</span>
                {Number.isFinite(Number(file.size)) && <span className="muted small">{formatBytes(Number(file.size))}</span>}
              </li>
            ))}
          </ul>
          <p className="muted small">
            {shared.is_owner
              ? "Open the note in Skiddio to see its files."
              : signedIn
                ? "Save this note to Shared with me to open its files."
                : "Sign in and save this note to open its files."}
          </p>
        </section>
      )}
    </main>
  );
}
