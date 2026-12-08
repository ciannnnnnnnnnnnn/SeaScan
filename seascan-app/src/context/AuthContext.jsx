// src/context/AuthContext.jsx
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase, authLink } from '../supabaseClient';
import { fetchProfile, fetchMyPermissions } from '../lib/api';
import { decodeJwt, isRemembered, setRemembered } from '../lib/cookieStorage';

const AuthContext = createContext(null);

// Where each role lands after signing in.
export const portalPathForRole = (role) => {
  if (role === 'admin') return '/admin';
  if (role === 'researcher') return '/researcher';
  return '/community';
};

export const USER_TYPES = [
  { value: 'student', label: 'Student / Academic' },
  { value: 'tourist', label: 'Tourist / Diver' },
  { value: 'fisherfolk', label: 'Local Fisherfolk' },
  { value: 'other', label: 'Other' },
];

// Signed-in sessions end after this much inactivity. Staff accounts always
// time out; community users only when "Keep me signed in" was not ticked.
export const IDLE_MINUTES = 30;
const ACTIVITY_KEY = 'seascan-last-activity';
const STAFF_ROLES = ['admin', 'researcher'];

// Password reset links work once. Opening one signs the user in only so they
// can choose a new password; that sign-in is ended when the password is
// changed, or when they leave or reload the reset page without changing it.
// This flag (kept across tabs and reloads) marks a reset sign-in still open.
export const RESET_PATH = '/reset-password';
const RECOVERY_KEY = 'seascan-recovery-pending';
const setRecoveryPending = (on) => {
  try {
    if (on) localStorage.setItem(RECOVERY_KEY, '1');
    else localStorage.removeItem(RECOVERY_KEY);
  } catch { /* storage blocked: the in-memory state still applies */ }
};
const recoveryPending = () => {
  try { return localStorage.getItem(RECOVERY_KEY) === '1'; } catch { return false; }
};

/** Message for an email link that failed (expired, already used, invalid). */
export function authLinkMessage(error) {
  if (!error) return null;
  if (/otp_expired|expired|invalid|access_denied/i.test(`${error.code} ${error.description}`)) {
    return 'This email link has expired or was already used. Each link works only once. Request a new one with "Forgot password?".';
  }
  return error.description || 'This email link could not be used. Please request a new one.';
}

/**
 * Build the app's user from a Supabase session.
 * - role: from public.profiles - the same table the database rules check, so
 *   it is always current.
 * - permissions: from the JWT's `permissions` claim (added by the
 *   custom_access_token_hook), falling back to the database when the hook is
 *   not enabled. They only drive what the UI shows; the database enforces them.
 */
async function buildUser(session) {
  const authUser = session?.user;
  if (!authUser) return null;

  let claims = decodeJwt(session.access_token);
  let profile = null;
  try {
    profile = await fetchProfile(authUser.id);
  } catch {
    // Profile unreadable (e.g. migrations not run yet): least privilege.
  }
  const role = profile?.role || 'community';

  // An admin changed this user's role since the token was issued: get a new
  // token so its claims match.
  if (claims.user_role && claims.user_role !== role) {
    const { data } = await supabase.auth.refreshSession();
    if (data?.session) claims = decodeJwt(data.session.access_token);
  }

  let permissions = Array.isArray(claims.permissions) ? claims.permissions : null;
  if (!permissions) {
    try { permissions = await fetchMyPermissions(); } catch { permissions = []; }
  }

  return {
    id: authUser.id,
    email: authUser.email,
    // Optional nickname; nothing in SeaScan requires a real name.
    displayName: profile?.display_name || null,
    userType: profile?.user_type || 'other',
    role,
    permissions,
    jwt: {
      role: claims.user_role || null,
      issuedAt: claims.iat ? new Date(claims.iat * 1000) : null,
      expiresAt: claims.exp ? new Date(claims.exp * 1000) : null,
      hookEnabled: Array.isArray(claims.permissions),
    },
    remembered: isRemembered(),
  };
}

/** Turn Supabase Auth errors into messages a non-technical user can act on. */
export function friendlyAuthError(error) {
  const msg = error?.message || 'Something went wrong. Please try again.';
  if (/rate limit/i.test(msg) && /email/i.test(msg)) {
    return 'Too many emails were sent from SeaScan in the last hour (sign-up confirmations and password resets share a small hourly limit). Please wait an hour and try again, or ask an administrator to create your account.';
  }
  if (/rate limit|too many requests/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
  if (/error sending .*email/i.test(msg)) {
    return 'SeaScan could not send the email right now (the mail server refused it). Please try again later or contact the SeaScan team.';
  }
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first: open the link in the email SeaScan sent you, then log in.';
  if (/user already registered/i.test(msg)) return 'An account with this email already exists. Use Login instead, or "Forgot password?".';
  if (/failed to fetch|network/i.test(msg)) return 'Cannot reach the SeaScan server. Check your internet connection and try again.';
  return msg;
}

/** What to show for "signed in as": nickname, else a neutral label. */
export const accountLabel = (user) => user?.displayName || 'My account';

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Effects below run once; this keeps them using the current navigate().
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // True only in the page load where a reset link was opened: the one moment
  // the "set a new password" form may be used.
  const [recovering, setRecovering] = useState(authLink.recovery);
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [authNotice, setAuthNotice] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const userRef = useRef(null);
  useEffect(() => { userRef.current = user; }, [user]);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        const next = await buildUser(session);
        if (active) setUser(next);
      })
      .catch(() => {})
      .finally(() => { if (active) setAuthLoading(false); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Supabase advises against awaiting other Supabase calls inside this
      // callback, so the profile is fetched on the next tick.
      if (event === 'SIGNED_OUT') { setUser(null); return; }
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryPending(true);
        setRecovering(true);
        navigateRef.current(RESET_PATH, { replace: true });
      }
      setTimeout(async () => {
        const next = await buildUser(session);
        if (active) setUser(next);
      }, 0);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Email links, once per page load:
  // - a reset link opens the "set a new password" page (wherever Supabase sent
  //   the user, e.g. the home page if the reset address is not allowed yet);
  // - a reset sign-in left open from an earlier visit is ended (link used up);
  // - an expired or already used link explains itself in the login window.
  useEffect(() => {
    if (authLink.recovery) {
      setRecoveryPending(true);
      if (window.location.pathname !== RESET_PATH) navigateRef.current(RESET_PATH, { replace: true });
    } else if (recoveryPending()) {
      setRecoveryPending(false);
      supabase.auth.signOut().catch(() => {});
    }
    const linkError = authLinkMessage(authLink.error);
    if (linkError && window.location.pathname !== RESET_PATH) {
      setAuthError(linkError);
      setIsAuthModalOpen(true);
    }
    // Clear the link details from the address bar (Supabase leaves errors there).
    if (authLink.error) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // Leaving the reset page without changing the password uses the link up.
  const prevPath = useRef(pathname);
  useEffect(() => {
    const left = prevPath.current === RESET_PATH && pathname !== RESET_PATH;
    prevPath.current = pathname;
    if (left && recoveryPending()) {
      setRecoveryPending(false);
      setRecovering(false);
      supabase.auth.signOut().catch(() => {});
    }
  }, [pathname]);

  /** Set the new password from a reset link, then end the link's sign-in. */
  const completePasswordReset = useCallback(async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(friendlyAuthError(error));
    setRecoveryPending(false);
    setRecovering(false);
    // Global: also signs out any other device that was logged in, as the old
    // password may have been known to someone else.
    await supabase.auth.signOut({ scope: 'global' }).catch(() => supabase.auth.signOut());
    setUser(null);
  }, []);

  const openAuthModal = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  const markActive = () => {
    try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())); } catch { /* ignore */ }
  };

  const login = useCallback(async (email, password, remember = false) => {
    setAuthError(null);
    setRemembered(remember);
    markActive();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setAuthError(friendlyAuthError(error));
      throw error;
    }
    const signedIn = await buildUser(data.session);
    setUser(signedIn);
    setIsAuthModalOpen(false);
    return signedIn;
  }, []);

  const register = useCallback(async ({ displayName, email, password, userType }) => {
    setAuthError(null);
    setAuthNotice(null);
    setRemembered(false);
    markActive();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // Copied into public.profiles by a database trigger. Role is never
        // taken from here - every new account starts as 'community'.
        data: {
          display_name: displayName?.trim() || null,
          user_type: userType,
        },
      },
    });

    if (error) {
      setAuthError(friendlyAuthError(error));
      throw error;
    }

    // One account per email. When email confirmation is on, Supabase answers a
    // sign-up with an already registered email with a stand-in user that has no
    // identities (and sends no email) instead of an error; say so plainly.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      const taken = new Error('User already registered');
      setAuthError(friendlyAuthError(taken));
      throw taken;
    }

    if (data.session) {
      const signedIn = await buildUser(data.session);
      setUser(signedIn);
      setIsAuthModalOpen(false);
      return signedIn;
    }

    setAuthNotice('Account created. Check your email to confirm before logging in.');
    return null;
  }, []);

  const resetPassword = useCallback(async (email) => {
    setAuthError(null);
    setAuthNotice(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      // Must be allowed in Supabase: Authentication > URL Configuration > Redirect URLs.
      redirectTo: `${window.location.origin}${RESET_PATH}`,
    });
    if (error) {
      setAuthError(friendlyAuthError(error));
      return;
    }
    setAuthNotice('If that email has an account, a password reset link is on its way.');
  }, []);

  // Centralised so every log-out button behaves the same. `replace` keeps the
  // portal out of history - back should not return to a signed-out portal.
  const logout = useCallback(async (notice) => {
    await supabase.auth.signOut();
    setRemembered(false);
    setUser(null);
    navigate('/', { replace: true });
    if (typeof notice === 'string') {
      setAuthNotice(notice);
      setIsAuthModalOpen(true);
    }
  }, [navigate]);

  // Inactivity timeout. Activity is shared across tabs through localStorage,
  // so working in one tab keeps the others signed in too.
  useEffect(() => {
    if (!user) return undefined;
    const applies = STAFF_ROLES.includes(user.role) || !user.remembered;
    if (!applies) return undefined;

    const limit = IDLE_MINUTES * 60 * 1000;
    const last = () => Number(localStorage.getItem(ACTIVITY_KEY) || Date.now());
    let lastWrite = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite > 15000) { lastWrite = now; markActive(); }
    };
    const check = () => {
      if (Date.now() - last() > limit && userRef.current) {
        logout(`You were signed out after ${IDLE_MINUTES} minutes of inactivity. Please log in again.`);
      }
    };

    if (!localStorage.getItem(ACTIVITY_KEY)) markActive();
    check();
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, 30000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [user, logout]);

  /** RBAC check for the UI: does the signed-in user hold this permission? */
  const can = useCallback((permission) => !!user?.permissions?.includes(permission), [user]);

  /** Re-read the signed-in user's profile, e.g. after they changed their settings. */
  const refreshUser = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    setUser(await buildUser(session));
  }, []);

  const value = {
    user,
    authLoading,
    authError,
    authNotice,
    isAuthModalOpen,
    openAuthModal,
    closeAuthModal,
    login,
    register,
    resetPassword,
    recovering,
    completePasswordReset,
    logout,
    can,
    refreshUser,
    clearAuthError: () => setAuthError(null),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
