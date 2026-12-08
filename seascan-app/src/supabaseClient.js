import { createClient } from '@supabase/supabase-js';
import { cookieStorage, clearLegacyLocalSessions } from './lib/cookieStorage';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

clearLegacyLocalSessions();

// What an email link (password reset, sign-up confirmation) brought back in the
// address bar. Read here, before createClient: Supabase reads the link and then
// clears it from the address bar, and its PASSWORD_RECOVERY event can fire
// before the app is listening, so this is the reliable record of it.
//   recovery: true when the user opened a password reset link
//   error:    the reason a link failed (expired, already used), or null
function readAuthLink() {
  if (typeof window === 'undefined') return { recovery: false, error: null };
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);
  const get = (key) => hash.get(key) ?? query.get(key);
  const code = get('error_code') || get('error');
  return {
    recovery: get('type') === 'recovery',
    error: code ? { code, description: get('error_description') || '' } : null,
  };
}
export const authLink = readAuthLink();

// The session (JWT access token + refresh token) lives in cookies; see
// lib/cookieStorage.js. Supabase refreshes the short-lived JWT automatically.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: cookieStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
