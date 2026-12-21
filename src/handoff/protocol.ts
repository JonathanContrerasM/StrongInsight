/**
 * The hand-off from StrongLog: one browser tab passing a CSV to another.
 *
 * StrongLog opens this app at `#receive` in a new tab. This app announces it is
 * ready, StrongLog answers with the export, and this app imports it exactly as
 * if the file had been dropped on the page. The data crosses between two tabs
 * of the same browser through `postMessage`; no server sees it, and nothing in
 * `src/` makes a network call to make it happen.
 *
 * Both apps import this file, so the message shapes cannot drift apart.
 * PURE: no window, no React -- the checks are plain functions so they can be
 * tested without a browser.
 */

export const RECEIVE_HASH = '#receive';
export const PROTOCOL_VERSION = 1;
/** Far above any real history (ten years of training is a few megabytes), far below a nuisance. */
export const MAX_CSV_BYTES = 50 * 1024 * 1024;

export type ReadyMessage = { type: 'stronginsight:ready'; version: number };
export type ImportMessage = { type: 'stronginsight:import'; version: number; filename: string; csv: string };
export type ResultMessage = { type: 'stronginsight:imported'; ok: boolean; workouts: number; message: string };

export const READY: ReadyMessage = { type: 'stronginsight:ready', version: PROTOCOL_VERSION };

/** Development addresses StrongLog is served from. A deployment adds its own through the build setting. */
const DEV_ORIGINS = ['http://localhost:5174', 'http://127.0.0.1:5174'];

/**
 * The origins allowed to hand data in: a comma-separated build setting, plus
 * the local development addresses when `dev` is true. Anything that is not a
 * bare http(s) origin is dropped rather than guessed at.
 */
export function allowedOrigins(setting: string | undefined, dev: boolean): string[] {
  const out = new Set<string>(dev ? DEV_ORIGINS : []);
  for (const raw of (setting ?? '').split(',')) {
    const value = raw.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') out.add(url.origin);
    } catch {
      /* not a URL: ignore */
    }
  }
  return [...out];
}

export function isReadyMessage(data: unknown): data is ReadyMessage {
  return typeof data === 'object' && data !== null && (data as ReadyMessage).type === 'stronginsight:ready';
}

export function isResultMessage(data: unknown): data is ResultMessage {
  const m = data as ResultMessage;
  return typeof data === 'object' && data !== null && m.type === 'stronginsight:imported' && typeof m.ok === 'boolean';
}

/** A well-formed import: the right type, a filename, and CSV text of a sane size. */
export function isImportMessage(data: unknown): data is ImportMessage {
  if (typeof data !== 'object' || data === null) return false;
  const m = data as Partial<ImportMessage>;
  return (
    m.type === 'stronginsight:import' &&
    typeof m.filename === 'string' &&
    typeof m.csv === 'string' &&
    m.csv.length > 0 &&
    m.csv.length <= MAX_CSV_BYTES
  );
}
