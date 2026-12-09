"use client";

import { useEffect, useState } from "react";
import SharedNotePage from "@/components/SharedNotePage";

// A note opened from its share link: /share/note#<token>. The token stays in the
// fragment, so it never reaches the server's logs.
export default function SharedNoteRoute() {
  const [token, setToken] = useState(null);

  useEffect(() => {
    setToken(window.location.hash.slice(1));
  }, []);

  if (token === null) {
    return (
      <main className="shared-calendar-page shared-note-page">
        <header className="shared-calendar-brand"><span>SKIDDIO</span><span>Shared note</span></header>
        <section className="card shared-calendar-message">Opening shared note…</section>
      </main>
    );
  }

  return <SharedNotePage token={token} />;
}
