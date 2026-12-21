import type { EnrichedSet } from '../model/effectiveLoad';
import { isBodyweightRelative } from '../model/effectiveLoad';
import type { Equipment, WeightUnit } from '../model/types';
import type { MetaLookup } from './balance';
import { daysBetween } from './buckets';
import { e1rm, epley } from './index';
import { slopeWithError } from './stats';
import type { FatigueStimuli, TrackedMuscle } from './recovery';
import { TRACKED_MUSCLES, volumeStatus, type VolumeStatus } from './recovery';

/**
 * Where each lift stands right now, and the one thing to do about it.
 *
 * The findings engine in `insights.ts` answers "is there a pattern anywhere in
 * this history that survives a multiple-comparison correction", and most of the
 * time the honest answer is no. That is a statement about the history. A lifter
 * planning next week asks something narrower: of the lifts I am training NOW,
 * which are moving, which are stuck, and what do I change?
 *
 * So this looks only at the recent window, gives every active lift exactly one
 * state, and attaches a concrete next step to the states that need one.
 *
 * A state is called only when it is both statistically and practically real:
 * the fitted change has to clear the ordinary 1.96 bar AND be at least
 * `MIN_CHANGE_FRACTION` of the lift. "Stalled" is a claim too -- the fitted
 * gain has to be provably smaller than that minimum, not merely unproven.
 * Everything else is `unclear`, shown as such.
 *
 * PURE, like the rest of derive/: recency is measured against the last session
 * in the sets handed in, never the wall clock.
 */

/** How far back "now" reaches, in days before the last session. */
export const STATUS_WINDOW_DAYS = 84;
/** A lift not trained for this long is not being trained; it gets no state. */
export const STATUS_ACTIVE_DAYS = 42;
/** Sessions with a usable estimate inside the window before a state is called. */
export const STATUS_MIN_SESSIONS = 4;
/** ...spanning at least this long. Four sessions in one week are not a trend. */
export const STATUS_MIN_SPAN_DAYS = 21;
/** The least change over the window that counts as movement: 2.5% of the lift. */
export const MIN_CHANGE_FRACTION = 0.025;
/** Reps past which a stall is answered with more load rather than more reps. */
export const REPS_BEFORE_LOAD = 8;
/** On a bodyweight movement, reps before external load is worth adding. */
export const BODYWEIGHT_REPS_BEFORE_LOAD = 12;
const Z_TWO_SIDED = 1.96;
const Z_ONE_SIDED = 1.645;
/** The strength index accepts high-rep sets up to here; beyond it reps are endurance. */
const INDEX_REP_CAP = 30;

export type LiftState = 'regressing' | 'stalled' | 'progressing' | 'unclear' | 'thin';

export const LIFT_STATE_ORDER: readonly LiftState[] = ['regressing', 'stalled', 'progressing', 'unclear', 'thin'];

/** The best set of the most recent session: what the advice is phrased around. */
export type TopSet = {
  /** Effective load, bodyweight included. */
  loadKg: number;
  /** The weight column as logged: the bar, or the plates on the belt. */
  loggedKg: number | null;
  reps: number;
  bodyweightRelative: boolean;
};

export type Advice =
  /** Hold the load and add reps until the target, then add weight. */
  | { kind: 'add-reps'; fromReps: number; toReps: number }
  /** Enough reps in hand: move up a step and drop back to fewer reps. */
  | { kind: 'add-load'; reps: number; backToReps: number }
  /** Regressing while the lift is being trained less often than before. */
  | { kind: 'train-more'; recentSessions: number; priorSessions: number }
  /** Regressing at the same frequency: back off, then rebuild. */
  | { kind: 'ease-off' }
  /** Progressing: change nothing, here is the next rung. */
  | { kind: 'keep'; nextReps: number }
  | { kind: 'none' };

export type LiftStatus = {
  name: string;
  state: LiftState;
  /**
   * What the trend is measured in. `e1rm` is the usual estimate; `index` is the
   * same formula allowed past twelve reps, for a lift that is only ever trained
   * in high reps. It is a trend marker there, not a credible one-rep max.
   */
  metric: 'e1rm' | 'index';
  /** Sessions in the window that produced a value. */
  sessions: number;
  spanDays: number;
  /** Fitted value at the start and end of the window. */
  fromKg: number | null;
  toKg: number | null;
  /** Fitted change across the window, and as a fraction of the lift. */
  changeKg: number | null;
  changeFraction: number | null;
  perMonthKg: number | null;
  /** Standard errors behind the call, for the disclosure. Null on thin data. */
  z: number | null;
  /** Session bests in the window, oldest first, and the fitted line's ends. */
  series: number[];
  trend: [number, number] | null;
  top: TopSet | null;
  lastDate: Date;
  /** Sessions in the last 28 days of the window and in the 28 before. */
  recentSessions: number;
  priorSessions: number;
  equipment: Equipment;
  advice: Advice;
};

export type LiftStatusSummary = {
  lifts: LiftStatus[];
  counts: Record<LiftState, number>;
  /** The last session in the corpus: what "now" means here. */
  asOf: Date | null;
};

/** Estimate for one set: the capped e1RM, or the uncapped index when asked. */
function strength(s: EnrichedSet, allowHighRep: boolean): number | null {
  const capped = e1rm(s);
  if (capped !== null || !allowHighRep) return capped;
  if (s.isUnloaded || s.effectiveLoadKg === null || s.effectiveLoadKg <= 0) return null;
  if (s.reps === null || s.reps <= 0 || s.reps > INDEX_REP_CAP) return null;
  return epley(s.effectiveLoadKg, s.reps);
}

type Point = { date: Date; value: number; top: EnrichedSet };

/** Best non-warm-up set per session, oldest first. */
function sessionPoints(sets: EnrichedSet[], allowHighRep: boolean): Point[] {
  const by = new Map<string, Point>();
  for (const s of sets) {
    if (s.setKind === 'warmup') continue;
    const v = strength(s, allowHighRep);
    if (v === null) continue;
    const cur = by.get(s.workoutId);
    if (!cur || v > cur.value) by.set(s.workoutId, { date: s.date, value: v, top: s });
  }
  return [...by.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

function adviceFor(state: LiftState, top: TopSet | null, recent: number, prior: number): Advice {
  if (top === null) return { kind: 'none' };
  const reps = Math.round(top.reps);
  if (state === 'stalled') {
    const ceiling = top.bodyweightRelative && !top.loggedKg ? BODYWEIGHT_REPS_BEFORE_LOAD : REPS_BEFORE_LOAD;
    if (reps < ceiling) return { kind: 'add-reps', fromReps: reps, toReps: Math.min(ceiling, reps + 2) };
    return { kind: 'add-load', reps, backToReps: Math.max(5, reps - 3) };
  }
  if (state === 'regressing') {
    // Training it a third less often is the first thing to rule out.
    if (prior >= 2 && recent <= prior * (2 / 3)) {
      return { kind: 'train-more', recentSessions: recent, priorSessions: prior };
    }
    return { kind: 'ease-off' };
  }
  if (state === 'progressing') return { kind: 'keep', nextReps: reps + 1 };
  return { kind: 'none' };
}

export function liftStatuses(sets: EnrichedSet[], meta: MetaLookup): LiftStatusSummary {
  const counts: Record<LiftState, number> = { regressing: 0, stalled: 0, progressing: 0, unclear: 0, thin: 0 };
  let asOf: Date | null = null;
  for (const s of sets) if (asOf === null || s.date > asOf) asOf = s.date;
  if (asOf === null) return { lifts: [], counts, asOf };
  const end = asOf;

  const byName = new Map<string, EnrichedSet[]>();
  for (const s of sets) {
    const list = byName.get(s.canonicalName);
    if (list) list.push(s);
    else byName.set(s.canonicalName, [s]);
  }

  const lifts: LiftStatus[] = [];
  for (const [name, all] of byName) {
    const inWindow = all.filter((s) => daysBetween(s.date, end) <= STATUS_WINDOW_DAYS);
    if (inWindow.length === 0) continue;

    // The capped estimate where the lift supports it; the index only for a lift
    // trained almost entirely above twelve reps, where the cap leaves nothing.
    let metric: LiftStatus['metric'] = 'e1rm';
    let points = sessionPoints(inWindow, false);
    if (points.length < STATUS_MIN_SESSIONS) {
      const indexed = sessionPoints(inWindow, true);
      if (indexed.length > points.length) {
        points = indexed;
        metric = 'index';
      }
    }
    // Holds and distance work have no load to estimate from.
    if (points.length === 0) continue;

    const last = points[points.length - 1] as Point;
    if (daysBetween(last.date, end) > STATUS_ACTIVE_DAYS) continue;

    const first = points[0] as Point;
    const spanDays = daysBetween(first.date, last.date);
    const series = points.map((p) => p.value);
    const m = meta(name);

    const recentSessions = points.filter((p) => daysBetween(p.date, end) < 28).length;
    const priorSessions = points.filter((p) => {
      const ago = daysBetween(p.date, end);
      return ago >= 28 && ago < 56;
    }).length;

    const top: TopSet = {
      loadKg: last.top.effectiveLoadKg as number,
      loggedKg: last.top.weightKg,
      reps: last.top.reps as number,
      bodyweightRelative: isBodyweightRelative(last.top.loadType),
    };

    const base = {
      name,
      metric,
      sessions: points.length,
      spanDays,
      series,
      top,
      lastDate: last.date,
      recentSessions,
      priorSessions,
      equipment: m?.equipment ?? 'unknown',
    };
    const thin = (): LiftStatus => ({
      ...base,
      state: 'thin',
      fromKg: null,
      toKg: null,
      changeKg: null,
      changeFraction: null,
      perMonthKg: null,
      z: null,
      trend: null,
      advice: { kind: 'none' },
    });

    if (points.length < STATUS_MIN_SESSIONS || spanDays < STATUS_MIN_SPAN_DAYS) {
      lifts.push(thin());
      continue;
    }
    const fit = slopeWithError(points.map((p) => ({ x: daysBetween(first.date, p.date), y: p.value })));
    if (fit === null) {
      lifts.push(thin());
      continue;
    }

    const mean = series.reduce((a, b) => a + b, 0) / series.length;
    const changeKg = fit.slope * spanDays;
    const changeFraction = mean > 0 ? changeKg / mean : 0;
    const minSlope = (MIN_CHANGE_FRACTION * mean) / spanDays;

    let state: LiftState = 'unclear';
    let z: number | null = fit.stdErr === 0 ? null : fit.z;
    if (fit.stdErr === 0) {
      // No scatter at all: the points lie on a line, so the line is the answer.
      if (Math.abs(changeFraction) < MIN_CHANGE_FRACTION) state = 'stalled';
      else state = changeKg > 0 ? 'progressing' : 'regressing';
    } else if (Math.abs(changeFraction) >= MIN_CHANGE_FRACTION && Math.abs(fit.z) >= Z_TWO_SIDED) {
      state = changeKg > 0 ? 'progressing' : 'regressing';
    } else {
      // Flat, tested: how far the slope sits BELOW the least meaningful gain
      // and, symmetrically, above the least meaningful loss.
      const below = (minSlope - fit.slope) / fit.stdErr;
      const above = (fit.slope + minSlope) / fit.stdErr;
      if (below >= Z_ONE_SIDED && above >= Z_ONE_SIDED) {
        state = 'stalled';
        z = Math.min(below, above);
      }
    }

    lifts.push({
      ...base,
      state,
      fromKg: fit.intercept,
      toKg: fit.intercept + changeKg,
      changeKg,
      changeFraction,
      perMonthKg: fit.slope * 30,
      z,
      trend: [fit.intercept, fit.intercept + changeKg],
      advice: adviceFor(state, top, recentSessions, priorSessions),
    });
  }

  const rank = (l: LiftStatus) => LIFT_STATE_ORDER.indexOf(l.state);
  lifts.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    // Worst first among the falling, best first among the rising, most-trained
    // first where there is no direction to sort by.
    if (a.state === 'regressing') return (a.changeFraction ?? 0) - (b.changeFraction ?? 0);
    if (a.state === 'progressing') return (b.changeFraction ?? 0) - (a.changeFraction ?? 0);
    return b.sessions - a.sessions || a.name.localeCompare(b.name);
  });
  for (const l of lifts) counts[l.state]++;
  return { lifts, counts, asOf };
}

/**
 * The next load up, in the unit the lifter reads: one plate pair on a barbell,
 * the next dumbbell, and never less than about 2.5% so a 200 kg lift is not
 * told to add a single small plate.
 */
export function nextLoadKg(loadKg: number, equipment: Equipment, unit: WeightUnit): number {
  const KG_PER_LB = 0.45359237;
  const stepKg = unit === 'lb' ? (equipment === 'dumbbell' ? 2.5 : 5) * KG_PER_LB : equipment === 'dumbbell' ? 1 : 2.5;
  const steps = Math.max(1, Math.round((loadKg * 0.025) / stepKg));
  return loadKg + steps * stepKg;
}

// --- weekly sets, over time ---------------------------------------------------

export type MuscleSetsHistory = {
  muscle: TrackedMuscle;
  /** Hard sets per 7-day window, oldest first; the last window ends at `asOf`. */
  weeks: number[];
  /** Mean of the last four windows, and of the four before them. */
  recent: number;
  prior: number;
  status: VolumeStatus;
};

/**
 * Weekly hard sets per muscle for the last `weeks` weeks, from the same
 * per-session stimuli the Recovery tab counts with -- so "12.5 sets" means the
 * same thing in both places. Recovery shows the latest week; this shows whether
 * that week is typical, and which way the dose has been moving.
 *
 * Windows are 7 days back from `asOf`, not calendar weeks, so the newest one is
 * never a partial week that reads as a collapse. Muscles untrained across the
 * whole span are left out. Highest recent dose first.
 */
export function weeklySetsHistory(stimuli: FatigueStimuli, asOf: Date, weeks = 12): MuscleSetsHistory[] {
  const DAY = 86_400_000;
  const end = asOf.getTime();
  const out: MuscleSetsHistory[] = [];
  for (const muscle of TRACKED_MUSCLES) {
    const buckets = new Array<number>(weeks).fill(0);
    let any = false;
    for (const s of stimuli.byMuscle.get(muscle) ?? []) {
      if (s.at > end) continue;
      const back = Math.floor((end - s.at) / (7 * DAY));
      if (back >= weeks) continue;
      const i = weeks - 1 - back;
      buckets[i] = (buckets[i] as number) + s.sets;
      any = true;
    }
    if (!any) continue;
    const avg = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
    const recent = avg(buckets.slice(-4));
    const prior = avg(buckets.slice(-8, -4));
    out.push({ muscle, weeks: buckets, recent, prior, status: volumeStatus(recent) });
  }
  return out.sort((a, b) => b.recent - a.recent);
}
