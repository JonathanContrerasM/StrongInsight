import Papa from 'papaparse';
import type { GenericMapping, ParsedSet, SetKind, WeightUnit, Workout } from '../model/types';
import { sniffDelimiter } from './sniffDelimiter';
import { normalizeHeader } from './headerMap';
import { normalizeToken } from './classifyRow';
import { parseLooseDate, sniffDateOrder } from './dates';
import { LB_TO_KG, dateKey, hash, toNumber, type ParseOptions, type ParseResult } from './parseCsv';
import { emptyReport } from './report';

/**
 * Any one-row-per-set CSV, read through a column mapping the user confirmed.
 *
 * This is what covers a spreadsheet log, FitNotes, MacroFactor and every app
 * whose export nobody has documented: the reader knows nothing about the file
 * except which header means what. It deliberately does NOT handle wide layouts
 * ("Set 1 reps, Set 1 kg, Set 2 reps ...") -- reshaping those is a different
 * job, and guessing at it would import rubbish quietly.
 *
 * Rows need not be sorted or grouped. A workout is every row sharing a start
 * (the date cell, to the minute when it carries a time) and a workout name.
 */

export type GenericField = Exclude<keyof GenericMapping, 'dateOrder'>;

export const GENERIC_FIELDS: ReadonlyArray<{ field: GenericField; label: string; required: boolean }> = [
  { field: 'date', label: 'Date', required: true },
  { field: 'exercise', label: 'Exercise', required: true },
  { field: 'weight', label: 'Weight', required: false },
  { field: 'reps', label: 'Reps', required: false },
  { field: 'workout', label: 'Workout name', required: false },
  { field: 'setType', label: 'Set type (warm-up, drop set)', required: false },
  { field: 'rpe', label: 'RPE', required: false },
  { field: 'seconds', label: 'Seconds held', required: false },
  { field: 'notes', label: 'Notes', required: false },
  { field: 'unitColumn', label: 'Weight unit column', required: false },
];

/** Normalised header -> field. First match per field wins, in file order. */
const GUESS: Record<string, GenericField> = {};
function guess(field: GenericField, ...names: string[]) {
  for (const n of names) GUESS[normalizeHeader(n)] = field;
}
guess('date', 'date', 'datum', 'day', 'workout date', 'start time', 'start_time', 'datetime', 'workout datetime', 'fecha');
guess('exercise', 'exercise', 'exercise name', 'exercise_title', 'exercise_name', 'movement', 'lift', 'übung', 'name der übung', 'ejercicio');
guess('weight', 'weight', 'load', 'gewicht', 'peso', 'kg', 'lbs', 'lb', 'weight_kg', 'weight_lbs', 'completed weight value');
guess('reps', 'reps', 'rep', 'repetitions', 'wiederholungen', 'wiederh.', 'completed reps', 'repeticiones');
guess('workout', 'workout', 'workout name', 'title', 'routine', 'session', 'day name', 'program');
guess('setType', 'set type', 'set_type', 'type', 'kind', 'iswarmup', 'is warmup set?', 'set order');
guess('rpe', 'rpe', 'completed rpe');
guess('seconds', 'seconds', 'duration_seconds', 'duration(s)', 'time held', 'sekunden');
guess('notes', 'notes', 'note', 'comment', 'comments', 'notizen', 'exercise_notes');
guess('unitColumn', 'weight unit', 'unit', 'completed weight unit', 'einheit');

export type HeaderPeek = {
  headers: string[];
  /** Up to `limit` data rows, as raw cells, for the mapping preview. */
  rows: string[][];
};

/** The header row and a few rows under it, without parsing the whole file. */
export function peekCsv(text: string, limit = 5): HeaderPeek {
  if (text.trim() === '') return { headers: [], rows: [] };
  const sniff = sniffDelimiter(text);
  const parsed = Papa.parse<string[]>(text, {
    delimiter: sniff.delimiter,
    skipEmptyLines: 'greedy',
    preview: limit + 1,
  }).data;
  const headers = (parsed[0] ?? []).map((h) => String(h ?? '').replace(/^\ufeff/, '').trim());
  return { headers, rows: parsed.slice(1).map((r) => r.map((c) => String(c ?? ''))) };
}

/** A starting mapping from the header names alone. Date and exercise may come back empty. */
export function guessMapping(peek: HeaderPeek): GenericMapping {
  const found: Partial<Record<GenericField, string>> = {};
  for (const h of peek.headers) {
    const field = GUESS[normalizeHeader(h)];
    if (field !== undefined && found[field] === undefined) found[field] = h;
  }
  const dateCol = found.date === undefined ? -1 : peek.headers.indexOf(found.date);
  const order = dateCol === -1 ? null : sniffDateOrder(peek.rows.map((r) => r[dateCol] ?? ''));
  return { ...found, date: found.date ?? '', exercise: found.exercise ?? '', dateOrder: order ?? 'dmy' };
}

/** Raised when a file is neither Strong's nor Hevy's and no mapping was supplied. */
export class NeedsMappingError extends Error {
  constructor(readonly peek: HeaderPeek) {
    super(
      'This file is not a Strong or Hevy export. Import it from the Import tab, where you can say ' +
        'which column is which.',
    );
    this.name = 'NeedsMappingError';
  }
}

function unitOf(cell: string | undefined, fallback: WeightUnit): WeightUnit {
  const t = normalizeToken(cell);
  if (t.startsWith('lb') || t.startsWith('pound')) return 'lb';
  if (t.startsWith('kg') || t.startsWith('kilo')) return 'kg';
  return fallback;
}

function kindOf(cell: string | undefined): SetKind {
  const t = normalizeToken(cell);
  if (t === 'w' || t === 'true' || t === '1' || t.includes('warm') || t.includes('aufw')) return 'warmup';
  if (t === 'd' || t.includes('drop')) return 'dropset';
  return 'working';
}

export function parseGenericCsv(
  text: string,
  mapping: GenericMapping,
  opts: ParseOptions = {},
): ParseResult {
  const filename = opts.filename ?? 'unknown.csv';
  const report = emptyReport(filename, opts.importedAt ?? 0);
  report.source = 'generic';

  if (text.trim() === '') return { workouts: [], sets: [], report };

  const sniff = sniffDelimiter(text);
  report.delimiter = sniff.delimiter;
  report.delimiterConfident = sniff.confident;
  const rows = Papa.parse<string[]>(text, { delimiter: sniff.delimiter, skipEmptyLines: 'greedy' }).data;
  if (rows.length === 0) return { workouts: [], sets: [], report };

  const headers = (rows[0] ?? []).map((h) => String(h ?? '').replace(/^\ufeff/, '').trim());
  const col = (name: string | undefined): number => (name ? headers.indexOf(name) : -1);
  const idx = {
    date: col(mapping.date),
    exercise: col(mapping.exercise),
    weight: col(mapping.weight),
    reps: col(mapping.reps),
    workout: col(mapping.workout),
    setType: col(mapping.setType),
    rpe: col(mapping.rpe),
    notes: col(mapping.notes),
    seconds: col(mapping.seconds),
    unit: col(mapping.unitColumn),
  };
  if (idx.date === -1 || idx.exercise === -1) {
    throw new Error(
      'The column mapping names a date or exercise column this file does not have. ' +
        'Headers found: ' + headers.join(', '),
    );
  }
  const used = new Set(Object.values(idx).filter((i) => i >= 0));
  report.headersRecognised = headers.filter((_, i) => used.has(i));
  report.headersUnrecognised = headers.filter((h, i) => !used.has(i) && h !== '');

  // A unit in the weight header ("Weight (lbs)") beats the setting, as in Strong's reader.
  const weightHeader = idx.weight >= 0 ? (headers[idx.weight] as string) : '';
  const headerUnit = /\b(lbs?|pounds?)\b/i.test(weightHeader) ? 'lb' : /\bkgs?\b/i.test(weightHeader) ? 'kg' : null;
  const baseUnit: WeightUnit = headerUnit ?? opts.unit ?? 'kg';
  report.unit = baseUnit;
  report.unitSource = headerUnit ? 'header' : 'setting';

  const cell = (row: string[], i: number): string | undefined => (i === -1 ? undefined : row[i]);

  type Group = { workout: Workout; rows: Array<{ set: Omit<ParsedSet, 'id' | 'setOrder' | 'workoutId'> }> };
  const groups = new Map<string, Group>();
  const exerciseNames = new Set<string>();
  let minDate: Date | null = null;
  let maxDate: Date | null = null;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    if (row.length === 1 && String(row[0] ?? '').trim() === '') continue;
    report.rowsRead++;

    const date = parseLooseDate(cell(row, idx.date), mapping.dateOrder);
    if (date === null) {
      report.dateParseFailures++;
      continue;
    }
    const exerciseName = (cell(row, idx.exercise) ?? '').trim();
    const rawWeight = toNumber(cell(row, idx.weight));
    const reps = toNumber(cell(row, idx.reps));
    const seconds = toNumber(cell(row, idx.seconds));
    if (exerciseName === '' || (rawWeight === null && reps === null && seconds === null)) {
      report.rowsSkipped++;
      continue;
    }

    const unit = unitOf(cell(row, idx.unit), baseUnit);
    const weightKg = rawWeight === null ? null : unit === 'lb' ? rawWeight * LB_TO_KG : rawWeight;
    const workoutName = (cell(row, idx.workout) ?? '').trim();

    // To the minute: a file that stamps each set with its own second would
    // otherwise turn one session into forty.
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes());
    const dayOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const hasName = workoutName !== '';
    // With a workout name, the name and the day identify the session; without
    // one the start minute has to.
    const key = hasName ? dateKey(dayOnly) + '|' + workoutName : dateKey(start) + '|';

    let g = groups.get(key);
    if (!g) {
      g = {
        workout: { id: hash('generic|' + key), date: start, name: workoutName || 'Workout', durationSec: 0, setIds: [] },
        rows: [],
      };
      groups.set(key, g);
    } else if (start < g.workout.date) {
      g.workout.date = start;
    }

    g.rows.push({
      set: {
        date: start,
        exerciseName,
        setKind: kindOf(cell(row, idx.setType)),
        weightKg,
        reps,
        distanceRaw: null,
        seconds,
        rpe: toNumber(cell(row, idx.rpe)),
        notes: (cell(row, idx.notes) ?? '').trim(),
        restAfterSec: null,
      },
    });
    exerciseNames.add(exerciseName);
    if (minDate === null || start < minDate) minDate = start;
    if (maxDate === null || start > maxDate) maxDate = start;
  }

  const workouts: Workout[] = [];
  const sets: ParsedSet[] = [];
  const ordered = [...groups.values()].sort((a, b) => a.workout.date.getTime() - b.workout.date.getTime());
  for (const g of ordered) {
    const ordinals = new Map<string, number>();
    for (const { set } of g.rows) {
      const ordinal = (ordinals.get(set.exerciseName) ?? 0) + 1;
      ordinals.set(set.exerciseName, ordinal);
      const id = hash(g.workout.id + '|' + set.exerciseName + '|' + ordinal);
      // Every set of a session carries the session's start, as in the other readers.
      sets.push({ ...set, date: g.workout.date, id, workoutId: g.workout.id, setOrder: ordinal });
      g.workout.setIds.push(id);

      report.setsParsed++;
      if (set.setKind === 'working') report.workingSets++;
      else if (set.setKind === 'warmup') report.warmupSets++;
      else report.dropSets++;
      if ((set.reps ?? 0) === 0 && (set.weightKg ?? 0) !== 0) report.zeroRepSets++;
      if ((set.seconds ?? 0) > 0) report.isometricSets++;
    }
    workouts.push(g.workout);
  }

  report.workoutCount = workouts.length;
  report.exerciseNames = [...exerciseNames].sort((a, b) => a.localeCompare(b));
  report.dateRange = minDate && maxDate ? { from: minDate, to: maxDate } : null;
  return { workouts, sets, report };
}
