"use client";

import { useEffect, useRef } from "react";
import SharePeople from "../SharePeople";
import NoteLinkSection from "./NoteLinkSection";
import Icon from "../Icon";

export default function NoteShareDialog({ note, user, onChanged, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    dialogRef.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="calendar-dialog share-dialog"
      aria-labelledby="note-share-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="calendar-share-heading">
        <div className="calendar-share-mark" aria-hidden="true"><Icon name="userPlus" /></div>
        <div>
          <p className="schedule-details-eyebrow">Share note</p>
          <h2 id="note-share-title">{note.title || "Untitled note"}</h2>
        </div>
      </div>
      <h3 className="share-section-title">People</h3>
      <p className="calendar-share-explainer">
        Viewers can read the note and open its files. Editors can also change the text, drawing, color and attachments.
      </p>
      <SharePeople kind="note" user={user} noteId={note.id} onChanged={onChanged} />
      <NoteLinkSection note={note} user={user} onChanged={onChanged} />
      <div className="calendar-dialog-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
