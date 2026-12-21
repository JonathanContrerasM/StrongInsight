import type { WeightUnit } from '../model/types';

/**
 * Everything the parser noticed. Nothing is ever silently dropped: every row the
 * parser refuses to turn into a set increments a counter here, so a future Strong
 * version cannot corrupt the history without the user being told.
 */
export type UnknownToken = { raw: string; line: number; exerciseName: string };

/** Which app's export shape a file was read as. `generic` is a user-mapped CSV. */
export type SourceKind = 'strong' | 'hevy' | 'generic';

/** One imported file, as it ended up in the merged history. */
export type SourceSummary = {
  filename: string;
  source: SourceKind;
  /** Sets and workouts this file contributed AFTER de-duplication. */
  sets: number;
  workouts: number;
  dateRange: { from: Date; to: Date } | null;
  /** Workouts dropped because an earlier file already had the same session. */
  duplicateWorkouts: number;
  /** Exercise names respelled to match an earlier file ("bench press (barbell)"). */
  renamedExercises: number;
};

export type ImportReport = {
  filename: string;
  importedAt: number;
  source: SourceKind;
  /** Every file behind this history, primary first. One entry for a single import. */
  sources: SourceSummary[];

  delimiter: string;
  delimiterConfident: boolean;
  headersRecognised: string[];
  headersUnrecognised: string[];
  usedPositionalFallback: boolean;
  unit: WeightUnit;
  unitSource: 'header' | 'setting';

  rowsRead: number;
  setsParsed: number;
  workingSets: number;
  warmupSets: number;
  dropSets: number;
  /** Sets the source marked as taken to failure. Counted as working sets. */
  failureSets: number;
  /** Rows with no exercise or nothing logged, skipped by the generic reader. */
  rowsSkipped: number;

  /** Every row classified as rest, including malformed ones we could not attach. */
  restRowsSeen: number;
  restRowsCollapsed: number;
  orphanRestRows: number;
  duplicateRestRows: number;
  malformedRestRows: number;

  unknownTokens: UnknownToken[];
  dateParseFailures: number;
  /** Sets logged with load but zero reps -- abandoned sets. Real, but zero volume. */
  zeroRepSets: number;
  /** Non-rest rows carrying a seconds value: isometric holds. */
  isometricSets: number;
  /** Rows with a non-zero distance value (unit ambiguous -- see SetRecord.distanceRaw). */
  distanceRows: number;
  /** Exercise names that had leading/trailing whitespace trimmed for the join key. */
  trimmedNames: string[];
  /** Trimming caused two distinct raw names to collapse into one. */
  nameCollisions: string[];

  workoutCount: number;
  exerciseNames: string[];
  dateRange: { from: Date; to: Date } | null;
};

export function emptyReport(filename: string, importedAt: number): ImportReport {
  return {
    filename,
    importedAt,
    source: 'strong',
    sources: [],
    delimiter: ',',
    delimiterConfident: false,
    headersRecognised: [],
    headersUnrecognised: [],
    usedPositionalFallback: false,
    unit: 'kg',
    unitSource: 'setting',
    rowsRead: 0,
    setsParsed: 0,
    workingSets: 0,
    warmupSets: 0,
    dropSets: 0,
    failureSets: 0,
    rowsSkipped: 0,
    restRowsSeen: 0,
    restRowsCollapsed: 0,
    orphanRestRows: 0,
    duplicateRestRows: 0,
    malformedRestRows: 0,
    unknownTokens: [],
    dateParseFailures: 0,
    zeroRepSets: 0,
    isometricSets: 0,
    distanceRows: 0,
    trimmedNames: [],
    nameCollisions: [],
    workoutCount: 0,
    exerciseNames: [],
    dateRange: null,
  };
}
