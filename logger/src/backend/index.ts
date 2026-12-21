import { LocalBackend } from './local';
import { SupabaseBackend } from './supabase';
import type { Backend } from './types';

/**
 * One backend for the life of the page. Supabase when the project is configured
 * (see .env.example), the in-browser stand-in otherwise or when the address
 * carries `?local`, which is how the app is driven in development and demos.
 */
function create(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
  const forceLocal = new URLSearchParams(location.search).has('local');
  if (url && key && !forceLocal) return new SupabaseBackend(url, key);
  return new LocalBackend();
}

export const backend: Backend = create();
export { SupabaseBackend } from './supabase';
export { BackendError, type Backend } from './types';
