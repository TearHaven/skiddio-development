"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { inviteLink, isValidEmail, normalizeEmail, sharingErrorMessage } from "@/lib/sharing";
import { displayNameFor } from "./ProfileView";
import Icon from "./Icon";

// "People with access" for a calendar (kind="calendar") or one note (kind="note").
export default function SharePeople({ kind, user, noteId, linkPermission, onChanged }) {
  const table = kind === "note" ? "note_members" : "calendar_members";
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastInvite, setLastInvite] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      let query = supabase.from(table).select("*").eq("owner_id", user.id).order("created_at");
      if (kind === "note") query = query.eq("note_id", noteId);
      const { data, error: loadError } = await query;
      if (!active) return;
      if (loadError) setError(sharingErrorMessage(loadError));
      else setMembers(data || []);
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [table, kind, noteId, user.id]);

  async function invite(e) {
    e.preventDefault();
    const target = normalizeEmail(email);
    setError("");
    setCopied(false);
    if (!isValidEmail(target)) {
      setError("Enter a valid email address.");
      return;
    }
    if (target === normalizeEmail(user.email)) {
      setError("That's your own email.");
      return;
    }
    setBusy(true);
    try {
      const row = {
        owner_id: user.id,
        member_email: target,
        permission,
        owner_name: displayNameFor(user),
        owner_email: user.email,
        ...(kind === "note" ? { note_id: noteId } : {}),
      };
      const { data, error: insertError } = await supabase.from(table).insert(row).select().single();
      if (insertError) throw insertError;
      setMembers((prev) => [...prev, data]);
      setEmail("");
      setLastInvite(target);
      onChanged?.();
    } catch (insertError) {
      setError(sharingErrorMessage(insertError));
    } finally {
      setBusy(false);
    }
  }

  async function changePermission(member, next) {
    setError("");
    const { error: updateError } = await supabase.from(table).update({ permission: next }).eq("id", member.id);
    if (updateError) {
      setError(sharingErrorMessage(updateError));
      return;
    }
    setMembers((prev) => prev.map((item) => (item.id === member.id ? { ...item, permission: next } : item)));
  }

  async function remove(member) {
    setError("");
    const { error: deleteError } = await supabase.from(table).delete().eq("id", member.id);
    if (deleteError) {
      setError(sharingErrorMessage(deleteError));
      return;
    }
    setMembers((prev) => prev.filter((item) => item.id !== member.id));
    if (lastInvite === member.member_email) setLastInvite("");
    onChanged?.();
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteLink(lastInvite));
      setCopied(true);
    } catch {
      setError("Could not copy the link. Select it and copy it instead.");
    }
  }

  return (
    <div className="share-people">
      <form className="share-invite-row" onSubmit={invite}>
        <input
          type="email"
          placeholder="Add people by email"
          aria-label="Email address to share with"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <select value={permission} onChange={(e) => setPermission(e.target.value)} aria-label="Access for the new person">
          <option value="view">Viewer</option>
          <option value="edit">Editor</option>
        </select>
        <button type="submit" className="btn btn-primary btn-inline" disabled={busy}>{busy ? "Sharing…" : "Share"}</button>
      </form>

      {lastInvite && (
        <div className="share-invite-link">
          <p className="small">
            <strong>{lastInvite}</strong> can see it in <em>Shared with me</em> once they sign in. Send them this link; if they
            don't have an account yet, it takes them straight to sign-up.
          </p>
          <div className="share-copy-row">
            <input readOnly value={inviteLink(lastInvite)} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-small btn-inline" onClick={copyInvite}>
              <Icon name="copy" size={14} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {error && <p className="form-message" role="alert">{error}</p>}

      <p className="share-people-heading">People with access</p>
      <ul className="share-member-list">
        <li className="share-member">
          <span className="avatar avatar-sm" aria-hidden="true">{displayNameFor(user).slice(0, 1).toUpperCase()}</span>
          <span className="share-member-text">
            <span>{displayNameFor(user)} (you)</span>
            <span className="muted small">{user.email}</span>
          </span>
          <span className="muted small">Owner</span>
        </li>
        {loading && <li className="muted small">Loading…</li>}
        {members.map((member) => (
          <li key={member.id} className="share-member">
            <span className="avatar avatar-sm" aria-hidden="true">{member.member_email.slice(0, 1).toUpperCase()}</span>
            <span className="share-member-text">
              <span>{member.member_email}</span>
              {member.via_link && <span className="muted small">Joined with the link</span>}
            </span>
            {member.via_link ? (
              <span className="muted small">{linkPermission === "edit" ? "Editor" : linkPermission === "view" ? "Viewer" : "Link off"}</span>
            ) : (
              <select value={member.permission} onChange={(e) => changePermission(member, e.target.value)} aria-label={`Access for ${member.member_email}`}>
                <option value="view">Viewer</option>
                <option value="edit">Editor</option>
              </select>
            )}
            <button type="button" className="icon-button" aria-label={`Remove ${member.member_email}`} title="Remove access" onClick={() => remove(member)}>
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
