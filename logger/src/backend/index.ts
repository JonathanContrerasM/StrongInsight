import { DEMO_USER, forgetDemoSeed } from '../lib/demo';
import { clearDeviceCopy } from '../lib/offline';
import { LocalBackend } from './local';
import { SupabaseBackend } from './supabase';
import type { Backend } from './types';

const DEMO_FLAG = 'stronglog:demo';

function readDemoFlag(): boolean {
  try {
    return localStorage.getItem(DEMO_FLAG) === '1';
  } catch {
    return false;
  }
}

/**
 * True while the visitor is in the demo account. The demo is the in-browser
 * stand-in with a fixed, pre-filled user: it runs even on a deployment with a
 * real database configured, and never talks to it.
 */
export const isDemo = readDemoFlag();

/**
 * One backend for the life of the page. Supabase when the project is configured
 * (see .env.example), the in-browser stand-in otherwise or when the address
 * carries `?local`, which is how the app is driven in development. Switching in
 * or out of the demo reloads the page, so "one backend per page" stays true.
 */
function create(): Backend {
  if (isDemo) return new LocalBackend(DEMO_USER);
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
  const forceLocal = new URLSearchParams(location.search).has('local');
  if (url && key && !forceLocal) return new SupabaseBackend(url, key);
  return new LocalBackend();
}

export const backend: Backend = create();

export function enterDemo(): void {
  localStorage.setItem(DEMO_FLAG, '1');
  location.hash = '#log';
  location.reload();
}

/** Leave the demo and remove everything it kept in this browser. */
export async function exitDemo(): Promise<void> {
  if (!isDemo) return;
  await backend.deleteAccount().catch(() => undefined);
  await clearDeviceCopy(DEMO_USER.id);
  forgetDemoSeed();
  localStorage.removeItem(DEMO_FLAG);
  location.hash = '';
  location.reload();
}

export { SupabaseBackend } from './supabase';
export { BackendError, type Backend } from './types';
