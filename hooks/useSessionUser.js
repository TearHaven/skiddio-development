"use client";

// Who is signed in on this page (null if nobody), kept up to date when they sign in or
// out in this tab or another one.

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function useSessionUser() {
  const [state, setState] = useState({ user: null, checked: false, error: "" });

  useEffect(() => {
    let active = true;
    // Only a different person counts as a change (not a refreshed sign-in)
    const update = (user, error = "") => setState((prev) => (
      prev.checked && prev.user?.id === user?.id && prev.error === error
        ? prev
        : { user: user || null, checked: true, error }
    ));

    supabase.auth.getSession().then(({ data, error }) => {
      if (active) update(data.session?.user, error ? `Could not check your sign-in status: ${error.message}` : "");
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) update(session?.user);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return state;
}
