import Papa from 'papaparse';
import type { ParsedSet, SetKind, WeightUnit, Workout } from '../model/types';
import { sniffDelimiter } from './sniffDelimiter';
import { normalizeToken } from './classifyRow';
import { parseLooseDate } from './dates';
import { LB_TO_KG, dateKey, hash, toNumber, type ParseOptions, type ParseResult } from './parseCsv';
import { emptyReport } from './report';

/**
 * Hevy's workout export: one row per set, fourteen columns.
 *
 *   title, start_time, end_time, description, exercise_title, superset_id,
 *   exercise_notes, set_index, set_type, weight_kg, reps, distance_km,
 *   duration_seconds, rpe
 *
 * It maps onto the same `ParsedSet` Strong's does, with four differences worth
 * knowing:
 *
 *  - The UNIT IS IN THE HEADER. An imperial account exports `weight_lbs` and
 *    `distance_miles`, so the import-unit setting is never consulted.
 *  - Dates are written in the phone's language by the app and in US English by
 *    the website, with no seconds and no timezone -- see `ingest/dates.ts`.
 *  - A BLANK weight means "not recorded", which is how every bodyweight set
 *    arrives. It stays null; the load model adds bodyweight to a null as it
 *    does to Strong's zero.
 *  - There are no rest rows, and the set type is a word in its own column.
 *    `failure` is a working set taken to failure and is counted as one.
 *
 * Like every reader in this folder it must not import from `src/meta` or
 * `src/store`.
 */

type HevyColumn =
  | 'title'
  | 'start'
  | 'end'
  | 'description'
  | 'exercise'
  | 'exerciseNotes'
  | 'setIndex'
  | 'setType'
  | 'weight'
  | 'reps'
  | 'distance'
  | 'seconds'
  | 'rpe';

const HEVY_HEADERS: Record<string, HevyColumn> = {
  title: 'title',
  starttime: 'start',
  endtime: 'end',
  description: 'description',
  exercisetitle: 'exercise',
  exercisenotes: 'exerciseNotes',
  setindex: 'setIndex',
  settype: 'setType',
  weightkg: 'weight',
  weightlbs: 'weight',
  weightlb: 'weight',
  reps: 'reps',
  distancekm: 'distance',
  distancemiles: 'distance',
  durationseconds: 'seconds',
  rpe: 'rpe',
};

/** `weight_lbs` must not lose its unit to the shared suffix-stripper, so match on the raw text. */
function hevyKey(header: string): string {
  return header.replace(/^\ufeff/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** True when a header row is Hevy's. The three names no other export shares. */
export function isHevyHeader(headers: string[]): boolean {
  const keys = new Set(headers.map(hevyKey));
  return keys.has('exercisetitle') && keys.has('starttime') && keys.has('settype');
}

const WARMUP = new Set(['warmup', 'warm up', 'warm-up']);
const DROPSET = new Set(['dropset', 'drop set', 'drop']);
const WORKING = new Set(['', 'normal', 'failure']);

export function parseHevyCsv(text: string, opts: ParseOptions = {}): ParseResult {
  const filename = opts.filename ?? 'unknown.csv';
  const report = emptyReport(filename, opts.importedAt ?? 0);
  report.source = 'hevy';

  const sets: ParsedSet[] = [];
  const workouts: Workout[] = [];
  if (text.trim() === '') return { workouts, sets, report };

  const sniff = sniffDelimiter(text);
  report.delimiter = sniff.delimiter;
  report.delimiterConfident = sniff.confident;

  const rows = Papa.parse<string[]>(text, { delimiter: sniff.delimiter, skipEmptyLines: 'greedy' }).data;
  if (rows.length === 0) return { workouts, sets, report };

  const headerRow = (rows[0] ?? []).map((h) => String(h ?? ''));
  const index: Partial<Record<HevyColumn, number>> = {};
  let unit: WeightUnit = 'kg';
  headerRow.forEach((h, i) => {
    const key = hevyKey(h);
    const col = HEVY_HEADERS[key];
    if (col === undefined) {
      // superset_id is known and deliberately unused; anything else is news.
      if (key !== 'supersetid' && h.trim() !== '') report.headersUnrecognised.push(h);
      return;
    }
    if (index[col] === undefined) index[col] = i;
    if (col === 'weight' && key !== 'weightkg') unit = 'lb';
  });
  report.headersRecognised = headerRow.filter((h) => !report.headersUnrecognised.includes(h));
  report.unit = unit;
  report.unitSource = 'header';
  const toKg = (w: number | null) => (w === null ? null : unit === 'lb' ? w * LB_TO_KG : w);

  const at = (row: string[], col: HevyColumn): string | undefined => {
    const i = index[col];
    return i === undefined ? undefined : row[i];
  };
  /** The app writes a line break in a note as the two characters `\n`. */
  const note = (raw: string | undefined) => (raw ?? '').replace(/\\n/g, '\n').trim();

  let curKey: string | null = null;
  let curWorkout: Workout | null = null;
  let curExercise: string | null = null;
  let ordinal = 0;

  const workoutDup = new Map<string, number>();
  const setDup = new Map<string, number>();
  const exerciseNames = new Set<string>();
  const trimmedToRaw = new Map<string, string>();
  let minDate: Date | null = null;
  let maxDate: Date | null = null;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    if (row.length === 1 && String(row[0] ?? '').trim() === '') continue;
    report.rowsRead++;
    const line = r + 1;

    const startRaw = at(row, 'start');
    const date = parseLooseDate(startRaw);
    if (date === null) {
      report.dateParseFailures++;
      continue;
    }

    const title = (at(row, 'title') ?? '').trim();
    const rawExercise = at(row, 'exercise') ?? '';
    const exerciseName = rawExercise.trim();
    if (rawExercise !== exerciseName && exerciseName !== '' && !report.trimmedNames.includes(rawExercise)) {
      report.trimmedNames.push(rawExercise);
    }
    const priorRaw = trimmedToRaw.get(exerciseName);
    if (priorRaw === undefined) trimmedToRaw.set(exerciseName, rawExercise);
    else if (priorRaw !== rawExercise && !report.nameCollisions.includes(exerciseName)) {
      report.nameCollisions.push(exerciseName);
    }

    const keyBase = dateKey(date) + '|' + title;
    if (keyBase !== curKey) {
      const seen = workoutDup.get(keyBase) ?? 0;
      workoutDup.set(keyBase, seen + 1);
      const end = parseLooseDate(at(row, 'end'));
      const durationSec = end ? Math.max(0, Math.round((end.getTime() - date.getTime()) / 1000)) : 0;
      curWorkout = {
        id: hash(seen === 0 ? keyBase : keyBase + '|' + seen),
        date,
        name: title,
        // A session left open overnight is a forgotten timer, not a 14-hour workout.
        durationSec: durationSec > 12 * 3600 ? 0 : durationSec,
        setIds: [],
      };
      workouts.push(curWorkout);
      curKey = keyBase;
      curExercise = null;
      ordinal = 0;
    }

    if (exerciseName !== curExercise) {
      curExercise = exerciseName;
      ordinal = 0;
    }

    const typeToken = normalizeToken(at(row, 'setType')).replace(/_/g, ' ');
    let setKind: SetKind;
    if (WARMUP.has(typeToken)) setKind = 'warmup';
    else if (DROPSET.has(typeToken)) setKind = 'dropset';
    else if (WORKING.has(typeToken)) setKind = 'working';
    else {
      report.unknownTokens.push({ raw: at(row, 'setType') ?? '', line, exerciseName });
      continue;
    }

    const weight = toKg(toNumber(at(row, 'weight')));
    const reps = toNumber(at(row, 'reps'));
    const seconds = toNumber(at(row, 'seconds'));
    const distance = toNumber(at(row, 'distance'));

    ordinal++;
    const idBase = dateKey(date) + '|' + exerciseName + '|' + ordinal;
    const dup = setDup.get(idBase) ?? 0;
    setDup.set(idBase, dup + 1);
    const id = hash(idBase + '|' + dup);

    sets.push({
      id,
      workoutId: curWorkout?.id ?? '',
      date,
      exerciseName,
      setKind,
      setOrder: ordinal,
      weightKg: weight,
      reps,
      distanceRaw: distance,
      seconds,
      rpe: toNumber(at(row, 'rpe')),
      notes: note(at(row, 'exerciseNotes')),
      restAfterSec: null,
    });
    curWorkout?.setIds.push(id);

    exerciseNames.add(exerciseName);
    report.setsParsed++;
    if (setKind === 'working') report.workingSets++;
    else if (setKind === 'warmup') report.warmupSets++;
    else report.dropSets++;
    if (typeToken === 'failure') report.failureSets++;

    if ((reps ?? 0) === 0 && (weight ?? 0) !== 0) report.zeroRepSets++;
    if ((seconds ?? 0) > 0 && (reps ?? 0) === 0 && (distance ?? 0) === 0) report.isometricSets++;
    if ((distance ?? 0) !== 0) report.distanceRows++;

    if (minDate === null || date < minDate) minDate = date;
    if (maxDate === null || date > maxDate) maxDate = date;
  }

  report.workoutCount = workouts.length;
  report.exerciseNames = [...exerciseNames].sort((a, b) => a.localeCompare(b));
  report.dateRange = minDate && maxDate ? { from: minDate, to: maxDate } : null;
  return { workouts, sets, report };
}
