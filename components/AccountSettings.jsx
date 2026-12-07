"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { isValidEmail, normalizeEmail } from "@/lib/sharing";
import Icon from "./Icon";

const MIN_PASSWORD = 6; // same as sign-up

// Confirms the person at the keyboard knows the current password before an account change
async function checkCurrentPassword(email, password) {
  if (!password) throw new Error("Enter your current password.");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(/invalid/i.test(error.message) ? "Your current password is wrong." : error.message);
}

function friendlyAuthError(error) {
  const message = error?.message || "Something went wrong.";
  if (/already (been )?registered|already exists/i.test(message)) return "That email already belongs to another Skiddio account.";
  if (/rate limit|too many/i.test(message)) return "Too many tries. Wait a minute and try again.";
  if (/different from the old/i.test(message)) return "Your new password must be different from the current one.";
  return message;
}

function Message({ result }) {
  if (!result) return null;
  return (
    <p className={`form-message ${result.ok ? "is-success" : ""}`} role={result.ok ? "status" : "alert"}>
      {result.text}
    </p>
  );
}

export default function AccountSettings({ user, onUserUpdated }) {
  const [email, setEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailResult, setEmailResult] = useState(null);
  const [savingEmail, setSavingEmail] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordResult, setPasswordResult] = useState(null);
  const [savingPassword, setSavingPassword] = useState(false);

  async function changeEmail(e) {
    e.preventDefault();
    const newEmail = normalizeEmail(email);
    if (!isValidEmail(newEmail)) return setEmailResult({ ok: false, text: "Enter a valid email address." });
    if (newEmail === normalizeEmail(user.email)) return setEmailResult({ ok: false, text: "That's already your email." });

    setSavingEmail(true);
    setEmailResult(null);
    try {
      await checkCurrentPassword(user.email, emailPassword);
      const { data, error } = await supabase.auth.updateUser(
        { email: newEmail },
        { emailRedirectTo: `${window.location.origin}/dashboard` },
      );
      if (error) throw error;
      if (data?.user) onUserUpdated?.(data.user);
      setEmail("");
      setEmailPassword("");
      setEmailResult({
        ok: true,
        text: `Check ${newEmail} for a confirmation link. Your email changes once you click it; until then, keep signing in with ${user.email}.`,
      });
    } catch (error) {
      setEmailResult({ ok: false, text: friendlyAuthError(error) });
    } finally {
      setSavingEmail(false);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    if (next.length < MIN_PASSWORD) return setPasswordResult({ ok: false, text: `Your new password needs at least ${MIN_PASSWORD} characters.` });
    if (next !== confirm) return setPasswordResult({ ok: false, text: "The new passwords don't match." });
    if (next === current) return setPasswordResult({ ok: false, text: "Your new password must be different from the current one." });

    setSavingPassword(true);
    setPasswordResult(null);
    try {
      await checkCurrentPassword(user.email, current);
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) throw error;
      setCurrent("");
      setNext("");
      setConfirm("");
      setPasswordResult({ ok: true, text: "Password changed. Use the new one next time you sign in." });
    } catch (error) {
      setPasswordResult({ ok: false, text: friendlyAuthError(error) });
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="panel account-settings" aria-labelledby="account-heading">
      <div className="panel-heading">
        <Icon name="user" />
        <div>
          <h4 id="account-heading">Account</h4>
          <p className="muted small">Signed in as <strong>{user.email}</strong></p>
        </div>
      </div>

      {user.new_email && (
        <p className="muted small account-pending">
          Waiting for you to confirm <strong>{user.new_email}</strong>. Check that inbox for the link.
        </p>
      )}

      <div className="account-forms">
        <form className="account-form" onSubmit={changeEmail} noValidate>
          <p className="setting-label">Change email</p>
          <div className="form-group">
            <label htmlFor="account-email">New email</label>
            <input id="account-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="form-group">
            <label htmlFor="account-email-password">Current password</label>
            <input id="account-email-password" type="password" autoComplete="current-password" value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} required />
          </div>
          <Message result={emailResult} />
          <button type="submit" className="btn btn-primary btn-inline" disabled={savingEmail || !email || !emailPassword}>
            {savingEmail ? "Sending…" : "Send confirmation link"}
          </button>
        </form>

        <form className="account-form" onSubmit={changePassword} noValidate>
          <p className="setting-label">Change password</p>
          <div className="form-group">
            <label htmlFor="account-current">Current password</label>
            <input id="account-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </div>
          <div className="form-group">
            <label htmlFor="account-new">New password</label>
            <input id="account-new" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} required />
          </div>
          <div className="form-group">
            <label htmlFor="account-confirm">Confirm new password</label>
            <input id="account-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </div>
          <Message result={passwordResult} />
          <button type="submit" className="btn btn-primary btn-inline" disabled={savingPassword || !current || !next || !confirm}>
            {savingPassword ? "Saving…" : "Change password"}
          </button>
        </form>
      </div>
    </section>
  );
}
