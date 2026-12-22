import { MUSCLES, type Muscle } from '../model/types';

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
export type HandoffBodyweight = { date: string; kg: number };
export type ImportMessage = {
  type: 'stronginsight:import';
  version: number;
  filename: string;
  csv: string;
  /** Weigh-ins, one per local day (YYYY-MM-DD). Absent or empty leaves the receiver's own untouched. */
  bodyweight?: HandoffBodyweight[];
  /**
   * What the sender knows about its exercises that the CSV cannot say: the
   * muscle group the user chose for a name. A CSV row is a name and numbers,
   * so without this a lift the name-guesser cannot read ("VTUC") arrives as
   * "unknown" however carefully it was set up on the other side.
   */
  exercises?: HandoffExercise[];
};
export type HandoffExercise = { name: string; primaryMuscle: Muscle };
export type ResultMessage = { type: 'stronginsight:imported'; ok: boolean; workouts: number; message: string };

export const READY: ReadyMessage = { type: 'stronginsight:ready', version: PROTOCOL_VERSION };

/**
 * The two public deployments, so they find each other with no build settings.
 * A build setting on either side adds to (StrongInsight) or replaces
 * (StrongLog) these; in development the local servers are used instead.
 */
export const DEPLOYED_INSIGHT_URL = 'https://strong-insight.vercel.app/app.html';
export const DEPLOYED_LOG_ORIGIN = 'https://strong-logger.vercel.app';

/** Development addresses StrongLog is served from. */
const DEV_ORIGINS = ['http://localhost:5174', 'http://127.0.0.1:5174'];

/**
 * The origins allowed to hand data in: the deployed StrongLog, a
 * comma-separated build setting, and the local development addresses when
 * `dev` is true. Anything that is not a bare http(s) origin is dropped rather
 * than guessed at.
 */
export function allowedOrigins(setting: string | undefined, dev: boolean): string[] {
  const out = new Set<string>([DEPLOYED_LOG_ORIGIN, ...(dev ? DEV_ORIGINS : [])]);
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

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isExerciseList(value: unknown): value is HandoffExercise[] {
  return (
    Array.isArray(value) &&
    value.length <= 5_000 &&
    value.every(
      (e: unknown) =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as HandoffExercise).name === 'string' &&
        (e as HandoffExercise).name.length > 0 &&
        (e as HandoffExercise).name.length <= 200 &&
        (MUSCLES as readonly string[]).includes((e as HandoffExercise).primaryMuscle),
    )
  );
}

function isBodyweightList(value: unknown): value is HandoffBodyweight[] {
  return (
    Array.isArray(value) &&
    value.length <= 20_000 &&
    value.every(
      (e: unknown) =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as HandoffBodyweight).date === 'string' &&
        DAY.test((e as HandoffBodyweight).date) &&
        Number.isFinite((e as HandoffBodyweight).kg) &&
        (e as HandoffBodyweight).kg > 0 &&
        (e as HandoffBodyweight).kg < 700,
    )
  );
}

/** A well-formed import: the right type, a filename, CSV text of a sane size, and plausible weigh-ins if any. */
export function isImportMessage(data: unknown): data is ImportMessage {
  if (typeof data !== 'object' || data === null) return false;
  const m = data as Partial<ImportMessage>;
  return (
    m.type === 'stronginsight:import' &&
    typeof m.filename === 'string' &&
    typeof m.csv === 'string' &&
    m.csv.length > 0 &&
    m.csv.length <= MAX_CSV_BYTES &&
    (m.bodyweight === undefined || isBodyweightList(m.bodyweight)) &&
    (m.exercises === undefined || isExerciseList(m.exercises))
  );
}
