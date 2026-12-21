import type { GenericMapping, ParsedSet, WeightUnit, Workout } from '../model/types';
import { parseCsv, type ParseOptions, type ParseResult } from './parseCsv';
import { isHevyHeader, parseHevyCsv } from './parseHevyCsv';
import { NeedsMappingError, parseGenericCsv, peekCsv } from './parseGenericCsv';
import { mapHeaders } from './headerMap';
import { emptyReport, type ImportReport, type SourceKind, type SourceSummary } from './report';

/**
 * One door for every workout file, and the merge behind it.
 *
 * Everything downstream of `ingest/` already runs on `ParsedSet`, which knows
 * nothing about Strong. So supporting another app is a reader that emits the
 * same shape plus this dispatcher; nothing in `model/`, `derive/` or the views
 * has to learn where a set came from.
 */

/** What a header row looks like, without reading the rows under it. */
export function detectSource(headers: string[]): SourceKind {
  if (isHevyHeader(headers)) return 'hevy';
  try {
    mapHeaders(headers);
    return 'strong';
  } catch {
    return 'generic';
  }
}

export type WorkoutParseOptions = ParseOptions & { mapping?: GenericMapping };

/**
 * Read any supported workout CSV. A stored mapping always wins; otherwise the
 * header decides, and a file that is neither Strong's nor Hevy's throws
 * `NeedsMappingError` carrying what the mapping UI needs to ask the user.
 *
 * Whatever the source, the result is oldest-first: Hevy exports newest-first,
 * and several derivations walk the sets in order.
 */
export function parseWorkoutCsv(text: string, opts: WorkoutParseOptions = {}): ParseResult {
  if (text.trim() === '') return parseCsv(text, opts);
  let result: ParseResult;
  if (opts.mapping) {
    result = parseGenericCsv(text, opts.mapping, opts);
  } else {
    const peek = peekCsv(text);
    const source = detectSource(peek.headers);
    if (source === 'hevy') result = parseHevyCsv(text, opts);
    else if (source === 'strong') result = parseCsv(text, opts);
    else throw new NeedsMappingError(peek);
  }
  const ordered = chronological(result.workouts, result.sets);
  const report = { ...result.report };
  report.sources = [summarise(report, ordered.workouts.length, ordered.sets.length, 0, 0)];
  return { ...ordered, report };
}

/** Workouts oldest-first; sets follow their workout and keep their order inside it. */
function chronological(workouts: Workout[], sets: ParsedSet[]): { workouts: Workout[]; sets: ParsedSet[] } {
  let sorted = true;
  for (let i = 1; i < workouts.length; i++) {
    if ((workouts[i] as Workout).date < (workouts[i - 1] as Workout).date) {
      sorted = false;
      break;
    }
  }
  // The common case -- a Strong export -- is returned untouched, by identity.
  if (sorted) return { workouts, sets };

  const order = workouts.map((w, i) => ({ w, i })).sort((a, b) => a.w.date.getTime() - b.w.date.getTime() || a.i - b.i);
  const rank = new Map(order.map((o, i) => [o.w.id, i]));
  const indexed = sets.map((s, i) => ({ s, i }));
  indexed.sort((a, b) => (rank.get(a.s.workoutId) ?? 0) - (rank.get(b.s.workoutId) ?? 0) || a.i - b.i);
  return { workouts: order.map((o) => o.w), sets: indexed.map((x) => x.s) };
}

function summarise(
  report: ImportReport,
  workouts: number,
  sets: number,
  duplicateWorkouts: number,
  renamedExercises: number,
): SourceSummary {
  return {
    filename: report.filename,
    source: report.source,
    sets,
    workouts,
    dateRange: report.dateRange,
    duplicateWorkouts,
    renamedExercises,
  };
}

// --- merging ------------------------------------------------------------------

/** `Bench Press (Barbell)` and `bench press  (barbell)` are one exercise. */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function dayKey(d: Date): string {
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}

/**
 * What a session consisted of, ignoring the app it was logged in: every set's
 * exercise, reps and load to the half kilo, order-free. Two files that agree on
 * this for the same day are describing the same workout.
 */
function signature(sets: ParsedSet[]): string {
  return sets
    .map((s) => nameKey(s.exerciseName) + ':' + (s.reps ?? 0) + ':' + Math.round((s.weightKg ?? 0) * 2) / 2)
    .sort()
    .join('|');
}

const SAME_START_MS = 90_000;

/**
 * Combine several parsed files into one history, first file wins.
 *
 * The case this exists for is someone who moved from Strong to Hevy: Hevy
 * imports the Strong history, so its export contains every old session AGAIN.
 * A later file's workout is dropped when an earlier file has one on the same
 * day that either starts within a minute and a half of it or has an identical
 * set-by-set content. Dropping is counted per file and shown.
 *
 * Exercise names that differ only by case, spacing or punctuation are respelled
 * to the first file's version, so they share one history and one set of tags.
 * Anything further apart is the tagging tray's alias feature, by hand.
 *
 * Ids from the second file onwards get a suffix: an id is a hash of date and
 * name, so two apps logging the same evening would otherwise collide.
 */
export function mergeParses(parts: ParseResult[]): ParseResult {
  if (parts.length === 0) return { workouts: [], sets: [], report: emptyReport('', 0) };
  if (parts.length === 1) return parts[0] as ParseResult;

  const first = (parts[0] as ParseResult).report;
  const report: ImportReport = { ...emptyReport(first.filename, first.importedAt), ...first };
  report.sources = [];
  report.unknownTokens = [];
  report.trimmedNames = [];
  report.nameCollisions = [];
  for (const k of SUMMED) report[k] = 0;

  const workouts: Workout[] = [];
  const sets: ParsedSet[] = [];
  const spelling = new Map<string, string>();
  const accepted = new Map<string, Array<{ at: number; sig: string }>>();

  parts.forEach((part, pi) => {
    const byWorkout = new Map<string, ParsedSet[]>();
    for (const s of part.sets) {
      const list = byWorkout.get(s.workoutId);
      if (list) list.push(s);
      else byWorkout.set(s.workoutId, [s]);
    }

    let dropped = 0;
    let keptSets = 0;
    let keptWorkouts = 0;
    const renamed = new Set<string>();
    const mine: Array<{ day: string; at: number; sig: string }> = [];
    let from: Date | null = null;
    let to: Date | null = null;

    for (const w of part.workouts) {
      const own = byWorkout.get(w.id) ?? [];
      const day = dayKey(w.date);
      const at = w.date.getTime();
      const sig = signature(own);
      if (pi > 0) {
        const clash = (accepted.get(day) ?? []).some(
          (a) => Math.abs(a.at - at) <= SAME_START_MS || (sig !== '' && a.sig === sig),
        );
        if (clash) {
          dropped++;
          continue;
        }
      }
      mine.push({ day, at, sig });

      const suffix = pi === 0 ? '' : '~' + pi;
      const setIds: string[] = [];
      for (const s of own) {
        const key = nameKey(s.exerciseName);
        let name = spelling.get(key);
        if (name === undefined) {
          spelling.set(key, s.exerciseName);
          name = s.exerciseName;
        } else if (name !== s.exerciseName) {
          renamed.add(s.exerciseName);
        }
        const id = s.id + suffix;
        setIds.push(id);
        sets.push({ ...s, id, workoutId: w.id + suffix, exerciseName: name });
      }
      workouts.push({ ...w, id: w.id + suffix, setIds });
      keptWorkouts++;
      keptSets += own.length;
      if (from === null || w.date < from) from = w.date;
      if (to === null || w.date > to) to = w.date;
    }

    // Registered after the file is done: a file is never de-duplicated against itself.
    for (const m of mine) {
      const list = accepted.get(m.day);
      if (list) list.push({ at: m.at, sig: m.sig });
      else accepted.set(m.day, [{ at: m.at, sig: m.sig }]);
    }

    const r = part.report;
    for (const k of SUMMED) report[k] += r[k];
    report.unknownTokens.push(...r.unknownTokens);
    for (const n of r.trimmedNames) if (!report.trimmedNames.includes(n)) report.trimmedNames.push(n);
    for (const n of r.nameCollisions) if (!report.nameCollisions.includes(n)) report.nameCollisions.push(n);
    report.sources.push({
      filename: r.filename,
      source: r.source,
      sets: keptSets,
      workouts: keptWorkouts,
      dateRange: from && to ? { from, to } : null,
      duplicateWorkouts: dropped,
      renamedExercises: renamed.size,
    });
  });

  const ordered = chronological(workouts, sets);

  // What survived, counted from the result rather than summed from the inputs.
  report.setsParsed = ordered.sets.length;
  report.workingSets = ordered.sets.filter((s) => s.setKind === 'working').length;
  report.warmupSets = ordered.sets.filter((s) => s.setKind === 'warmup').length;
  report.dropSets = ordered.sets.filter((s) => s.setKind === 'dropset').length;
  report.workoutCount = ordered.workouts.length;
  report.exerciseNames = [...new Set(ordered.sets.map((s) => s.exerciseName))].sort((a, b) => a.localeCompare(b));
  const firstW = ordered.workouts[0];
  const lastW = ordered.workouts[ordered.workouts.length - 1];
  report.dateRange = firstW && lastW ? { from: firstW.date, to: lastW.date } : null;

  return { ...ordered, report };
}

/** Counters that are simply additive across files. */
const SUMMED = [
  'rowsRead',
  'failureSets',
  'rowsSkipped',
  'restRowsSeen',
  'restRowsCollapsed',
  'orphanRestRows',
  'duplicateRestRows',
  'malformedRestRows',
  'dateParseFailures',
  'zeroRepSets',
  'isometricSets',
  'distanceRows',
] as const satisfies ReadonlyArray<keyof ImportReport>;

/** A stored import, as the store hands it over. */
export type StoredImport = { text: string; filename: string; unit: WeightUnit; mapping?: GenericMapping };

/** Parse every stored file and merge them, primary first. */
export function parseAll(imports: StoredImport[]): ParseResult {
  return mergeParses(
    imports.map((i) => parseWorkoutCsv(i.text, { filename: i.filename, unit: i.unit, mapping: i.mapping })),
  );
}
