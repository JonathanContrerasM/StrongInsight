/** Canonical domain types. See README "CSV quirks" for why several of these look odd. */

export type WeightUnit = 'kg' | 'lb';

export const LOAD_TYPES = [
  'external',
  'bodyweight',
  'bodyweight-plus',
  'assisted',
  'duration',
  'distance',
] as const;
export type LoadType = (typeof LOAD_TYPES)[number];

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'bodyweight',
  'kettlebell',
  'plate',
  'band',
  'other',
  'unknown',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const MUSCLES = [
  'chest',
  'back',
  'lats',
  'traps',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'abs',
  'obliques',
  'lower-back',
  'adductors',
  'abductors',
  'neck',
  'full-body',
  'unknown',
] as const;
export type Muscle = (typeof MUSCLES)[number];

export const MOVEMENT_PATTERNS = [
  'horiz-push',
  'vert-push',
  'horiz-pull',
  'vert-pull',
  'squat',
  'hinge',
  'lunge',
  'carry',
  'isolation',
  'core',
  'unknown',
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

export type SetKind = 'working' | 'warmup' | 'dropset';

/**
 * One logged set. Rest rows never appear here -- they are collapsed into
 * `restAfterSec` on the preceding set.
 *
 * `weightKg` is the RAW column value normalised to kg. Effective load is always
 * derived (see model/effectiveLoad.ts), never persisted, so that correcting a
 * loadType or a bodyweight entry retroactively fixes all history.
 */
export type SetRecord = {
  id: string;
  workoutId: string;
  date: Date;
  exerciseName: string;
  setKind: SetKind;
  /**
   * 1-based ordinal within (workoutId, exerciseName), counting warm-ups and drop
   * sets. NOT the CSV's set-order value -- W and D rows carry no ordinal.
   * FUTURE: a "top set" chart must re-rank on setKind === 'working'; setOrder === 1
   * does not mean "first working set".
   */
  setOrder: number;
  weightKg: number | null;
  reps: number | null;
  /**
   * RAW distance value, unit UNKNOWN -- deliberately not converted.
   * The fixture's `Running` rows read 0.8/1.0 against 420s/318s, which is plainly
   * kilometres, not the metres the unit setting claims. Multiplying by 1000 would
   * bake in a 1000x error. Excluded from every metric.
   */
  distanceRaw: number | null;
  seconds: number | null;
  rpe: number | null;
  notes: string;
  /** null means "unknown" (no rest row followed), never 0. */
  restAfterSec: number | null;
  /** External-load exercise logged at weight 0 -- real set, no quantifiable load. */
  isUnloaded: boolean;
};

/** Everything the parser can know without consulting metadata. */
export type ParsedSet = Omit<SetRecord, 'isUnloaded'>;

export type Workout = {
  id: string;
  date: Date;
  /** Strong's auto-generated time-of-day label. NOT a routine or split name. */
  name: string;
  durationSec: number;
  setIds: string[];
};

export type ExerciseMeta = {
  /** Join key: the trimmed CSV exercise name. */
  name: string;
  equipment: Equipment;
  loadType: LoadType;
  primaryMuscle: Muscle;
  secondaryMuscles: Muscle[];
  pattern: MovementPattern;
  unilateral: boolean;
  /** Merges renamed exercises into one history. Flattened in buildMetaIndex. */
  aliasOf?: string;
  /** false = heuristic guess awaiting user approval. */
  confirmed: boolean;
};

export type BodyweightEntry = { date: string; kg: number };

export type Settings = {
  inputUnit: WeightUnit;
  displayUnit: WeightUnit;
  weekStartsOn: 0 | 1;
  defaultBodyweightKg: number;
  /** Which outline the Recovery body map draws. Presentation only. */
  bodyFigure: BodyFigure;
};

export type BodyFigure = 'male' | 'female';

export const DEFAULT_SETTINGS: Settings = {
  inputUnit: 'kg',
  displayUnit: 'kg',
  weekStartsOn: 1,
  defaultBodyweightKg: 80,
  bodyFigure: 'male',
};

/**
 * How the columns of a CSV that is neither Strong's nor Hevy's map onto a set.
 *
 * Values are the file's own HEADER TEXT, not indexes, so the mapping survives a
 * re-export that reorders columns. Stored on the import because the raw text is
 * what is persisted: without it the file could not be re-read after a reload.
 */
export type GenericMapping = {
  date: string;
  exercise: string;
  weight?: string;
  reps?: string;
  /** Workout or routine name. Without one, each day is one workout. */
  workout?: string;
  /** A warm-up / drop-set marker column. */
  setType?: string;
  rpe?: string;
  notes?: string;
  /** Seconds held, for isometric work. */
  seconds?: string;
  /** A per-row unit cell ("kgs" / "lbs"), which beats the import's unit. */
  unitColumn?: string;
  /** Which number is the day in an all-numeric date such as 03/04/2025. */
  dateOrder: 'dmy' | 'mdy';
};

export type RawImport = {
  text: string;
  importedAt: number;
  filename: string;
  /**
   * Unit this particular export was in. Recorded per-import, not globally:
   * Strong rewrites the ENTIRE history when the unit setting changes, so any one
   * export is internally consistent, but an archived export may differ from the
   * current one. Tagging each import prevents a silent 2.2x error.
   */
  unit: WeightUnit;
  /** Present only on a user-mapped CSV. Strong and Hevy files are recognised by header. */
  mapping?: GenericMapping;
};

/** Absolute kilograms, or divided by each lifter's own bodyweight. */
export type CompareScale = 'absolute' | 'relative';

/**
 * The other person on the Compare tab.
 *
 * Persisted, which is a reversal: this used to be a module variable that died on
 * reload, on the argument that another person's training history has no business
 * in your database. It is stored now because re-dropping the file and re-typing a
 * bodyweight history on every visit made the tab unusable. Nothing leaves the
 * device -- there is not a network call in src/ -- and both Remove and Reset
 * everything delete the record.
 *
 * `import` is null while they have a name and a bodyweight but no export yet;
 * the whole record is null when there is no second person at all.
 */
export type ComparePerson = {
  label: string;
  scale: CompareScale;
  /** Same shape as your own history, so it resolves through makeBodyweightResolver. */
  bodyweight: BodyweightEntry[];
  /** Reuses RawImport for the `unit` stamp -- see the comment on that type. */
  import: RawImport | null;
};
