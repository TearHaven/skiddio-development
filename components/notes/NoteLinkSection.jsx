"use client";

// A share link for one note, with the same rules as the calendar's group link: only a
// hash of the link is stored, so the link itself can be copied only in the browser
// session that created it.

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { sharingErrorMessage } from "@/lib/sharing";
import { createShareToken, hashShareToken } from "@/lib/calendarSharing";
import { displayNameFor } from "../ProfileView";

const COLUMNS = "token_hash, permission, revoked_at";

export default function NoteLinkSection({ note, user, onChanged }) {
  const noteId = note.id;
  const storageKey = `skiddio_note_share_${noteId}`;
  const [share, setShare] = useState(null);
  const [permission, setPermission] = useState("view");
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error: loadError } = await supabase.from("note_shares").select(COLUMNS).eq("note_id", noteId).maybeSingle();
      if (loadError) throw new Error(sharingErrorMessage(loadError));
      if (!active) return;
      setShare(data);
      setPermission(data?.permission || "view");
      const cached = sessionStorage.getItem(storageKey) || "";
      const matches = data && !data.revoked_at && cached ? (await hashShareToken(cached)) === data.token_hash : false;
      if (!active) return;
      if (matches) {
        setToken(cached);
      } else {
        if (cached) sessionStorage.removeItem(storageKey);
        setToken("");
      }
    }
    load()
      .catch((loadError) => active && setError(loadError.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [noteId, storageKey]);

  const activeShare = Boolean(share && !share.revoked_at);
  const shareUrl = token && typeof window !== "undefined" ? `${window.location.origin}/share/note#${token}` : "";

  async function run(action) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setSaving(false);
    }
  }

  const createOrReplace = () => {
    if (activeShare && !window.confirm("Replace this link? The current link will stop working.")) return;
    run(async () => {
      const nextToken = createShareToken();
      const { data, error: saveError } = await supabase
        .from("note_shares")
        .upsert({
          note_id: noteId,
          owner_id: user.id,
          token_hash: await hashShareToken(nextToken),
          permission,
          revoked_at: null,
          owner_name: displayNameFor(user),
          owner_email: user.email,
        }, { onConflict: "note_id" })
        .select(COLUMNS)
        .single();
      if (saveError) throw new Error(sharingErrorMessage(saveError));
      sessionStorage.setItem(storageKey, nextToken);
      setShare(data);
      setToken(nextToken);
      setNotice("Your link is ready. Copy it and send it to anyone.");
      onChanged?.();
    });
  };

  const changePermission = (next) => {
    if (!activeShare) {
      setPermission(next);
      return;
    }
    run(async () => {
      const { data, error: updateError } = await supabase
        .from("note_shares")
        .update({ permission: next })
        .eq("note_id", noteId)
        .select(COLUMNS)
        .single();
      if (updateError) throw new Error(sharingErrorMessage(updateError));
      setShare(data);
      setPermission(data.permission);
      setNotice(data.permission === "edit" ? "Anyone with the link can now edit." : "Anyone with the link can now only view.");
    });
  };

  const revoke = () => {
    if (!window.confirm("Turn off this link? People who open it, or saved it, lose access.")) return;
    run(async () => {
      const { data, error: revokeError } = await supabase
        .from("note_shares")
        .update({ revoked_at: new Date().toISOString() })
        .eq("note_id", noteId)
        .select(COLUMNS)
        .single();
      if (revokeError) throw new Error(sharingErrorMessage(revokeError));
      sessionStorage.removeItem(storageKey);
      setShare(data);
      setToken("");
      setNotice("The link is off. Anyone who already opened the note may still have a copy.");
      onChanged?.();
    });
  };

  async function copyLink() {
    setError("");
    try {
      await navigator.clipboard.writeText(shareUrl);
      setNotice("Link copied.");
    } catch (copyError) {
      setError(`Could not copy the link: ${copyError.message || "the clipboard isn't available."}`);
    }
  }

  return (
    <>
      <h3 className="share-section-title">Link</h3>
      <p className="calendar-share-explainer">
        Anyone with the link can open this note, no account needed. Editors can change the text, color and drawing; files
        need sign-in. People who are signed in can save it to their <em>Shared with me</em>.
      </p>

      <label htmlFor="note-share-permission">Link access</label>
      <select id="note-share-permission" value={permission} disabled={loading || saving} onChange={(event) => changePermission(event.target.value)}>
        <option value="view">Viewer — read the note</option>
        <option value="edit">Editor — change the text, color and drawing</option>
      </select>

      {loading ? (
        <p className="calendar-share-status">Loading link…</p>
      ) : activeShare && shareUrl ? (
        <div className="calendar-share-link-row">
          <input aria-label="Note share link" readOnly value={shareUrl} onFocus={(event) => event.target.select()} />
          <button type="button" className="btn btn-small" onClick={copyLink} disabled={saving}>Copy link</button>
        </div>
      ) : activeShare ? (
        <p className="calendar-share-status">
          This link is on, but it can only be copied in the browser session that made it. Replace it to get a new one; the old
          one will stop working.
        </p>
      ) : (
        <p className="calendar-share-status">No active share link.</p>
      )}

      {notice && <p className="calendar-share-notice" role="status">{notice}</p>}
      {error && <p className="calendar-dialog-error" role="alert">{error}</p>}

      <div className="note-link-actions">
        {activeShare && (
          <button type="button" className="btn calendar-btn-secondary btn-inline" onClick={revoke} disabled={saving}>Turn off link</button>
        )}
        <button type="button" className="btn btn-primary btn-inline" onClick={createOrReplace} disabled={loading || saving}>
          {activeShare ? "Replace link" : "Create link"}
        </button>
      </div>
    </>
  );
}
