// src/pages/ResetPasswordPage.jsx
// Where a password reset email link lands (/reset-password).
//
// The link works once: it signs the user in only so they can choose a new
// password here. Saving the password ends that sign-in (on every device) and
// asks them to log in with the new password. Leaving or reloading this page
// without saving also ends it, and the link cannot be used again; Supabase
// itself refuses a link the second time it is opened.
import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, RefreshCw } from 'lucide-react';
import { useAuth, authLinkMessage } from '../context/AuthContext';
import { authLink } from '../supabaseClient';

const field = 'w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 text-sm placeholder:text-slate-600 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/30';
const label = 'block text-xs font-semibold text-slate-400 mb-1.5';
const MIN_LENGTH = 8;

function Card({ icon: Icon, tone = 'teal', title, children }) {
  const tones = {
    teal: 'bg-teal-500/10 border-teal-500/20 text-teal-300',
    amber: 'bg-amber-500/10 border-amber-500/20 text-amber-300',
    green: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300',
  };
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-slate-900 rounded-2xl border border-slate-800 p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${tones[tone]}`}>
            <Icon className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-extrabold text-white">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  const { user, authLoading, recovering, completePasswordReset, openAuthModal } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const requestNew = (
    <button
      type="button"
      onClick={openAuthModal}
      className="w-full px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-bold"
    >
      Request a new link
    </button>
  );

  if (done) {
    return (
      <Card icon={CheckCircle2} tone="green" title="Password changed">
        <p className="text-sm text-slate-300" role="status">
          Your new password is saved. For your security you were logged out on all devices, and this
          reset link can no longer be used. Log in with your new password.
        </p>
        <button
          type="button"
          onClick={openAuthModal}
          className="w-full px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-bold"
        >
          Log in
        </button>
      </Card>
    );
  }

  if (recovering && authLoading) {
    return (
      <Card icon={RefreshCw} title="Checking your link">
        <p className="text-sm text-slate-400 flex items-center gap-2" role="status">
          <RefreshCw className="w-4 h-4 animate-spin text-teal-300" aria-hidden="true" /> One moment…
        </p>
      </Card>
    );
  }

  if (!recovering || !user) {
    return (
      <Card icon={AlertCircle} tone="amber" title="This link can't be used">
        <p className="text-sm text-slate-300" role="alert">
          {authLinkMessage(authLink.error)
            || 'This password reset link was already used or has expired. Each link works only once, and only until you leave this page. Request a new one with "Forgot password?" in the login window.'}
        </p>
        {requestNew}
      </Card>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_LENGTH) { setError(`Use at least ${MIN_LENGTH} characters.`); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      await completePasswordReset(password);
      setDone(true);
    } catch (err) {
      setError(err.message || 'The password could not be changed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card icon={KeyRound} title="Set a new password">
      <p className="text-sm text-slate-400">
        For <span className="text-slate-200">{user.email}</span>. This link works once: choose your new
        password now. Leaving this page without saving cancels the link.
      </p>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <p className="text-sm text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-xl px-3 py-2 flex gap-2" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> {error}
          </p>
        )}
        <div>
          <label htmlFor="reset-pw" className={label}>New password</label>
          <input id="reset-pw" type="password" autoComplete="new-password" minLength={MIN_LENGTH} required autoFocus
            value={password} onChange={(e) => setPassword(e.target.value)} placeholder={`At least ${MIN_LENGTH} characters`} className={field} />
        </div>
        <div>
          <label htmlFor="reset-pw2" className={label}>Repeat the new password</label>
          <input id="reset-pw2" type="password" autoComplete="new-password" required
            value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
        </div>
        <button type="submit" disabled={busy || !password}
          className="w-full px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-60 text-slate-950 text-sm font-bold flex items-center justify-center gap-2">
          {busy && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />} Save new password
        </button>
      </form>
    </Card>
  );
}
