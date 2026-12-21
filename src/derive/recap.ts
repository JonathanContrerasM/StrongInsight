import type { EnrichedSet } from '../model/effectiveLoad';
import { loadParts, type LoadParts } from '../model/effectiveLoad';
import type { Workout } from '../model/types';
import { startOfDay, type WeekStart } from './buckets';
import { e1rm, volume } from './index';
import { records } from './records';
import { streaks } from './streaks';

/**
 * A stretch of training, reduced to the handful of numbers worth showing
 * someone else.
 *
 * Everything here is a plain count or a maximum over the sets handed in, so the
 * card and the text summary built from it can never disagree with the dashboard
 * for the same range. PURE: no clock, no rendering.
 */

/** A lift needs this many sessions before a "biggest gain" is more than one good day. */
export const RECAP_GAIN_MIN_SESSIONS = 5;

export type Recap = {
  from: Date;
  to: Date;
  sessions: number;
  trainedDays: number;
  /** Working and drop sets; warm-ups are not what anyone counts. */
  sets: number;
  volumeKg: number;
  /** Logged session time. Zero when the source records none. */
  hours: number;
  exercises: number;
  /** Personal records set inside the range; each exercise's first session in it sets none. */
  records: number;
  longestStreakWeeks: number;
  sessionsPerWeek: number;
  /** Most-trained lifts by working sets. */
  topLifts: Array<{ name: string; sets: number; sessions: number }>;
  /** The heaviest single set. */
  heaviest: { name: string; loadKg: number; reps: number; parts: LoadParts | null } | null;
  /** Largest rise in best estimated 1RM, first session of the range to its peak. */
  biggestGain: { name: string; fromKg: number; toKg: number; fraction: number } | null;
  /** 0 = Sunday. The weekday with the most sessions. */
  favouriteWeekday: number | null;
  /** First of the month with the most sessions. */
  busiestMonth: { start: Date; sessions: number } | null;
};

export function recap(sets: EnrichedSet[], workouts: Workout[], weekStartsOn: WeekStart): Recap | null {
  if (sets.length === 0) return null;

  let from = (sets[0] as EnrichedSet).date;
  let to = from;
  const days = new Set<number>();
  const sessionAt = new Map<string, Date>();
  for (const s of sets) {
    if (s.date < from) from = s.date;
    if (s.date > to) to = s.date;
    days.add(startOfDay(s.date).getTime());
    const cur = sessionAt.get(s.workoutId);
    if (!cur || s.date < cur) sessionAt.set(s.workoutId, s.date);
  }

  const counted = sets.filter((s) => s.setKind !== 'warmup');
  const inRange = new Set(sessionAt.keys());
  const seconds = workouts.reduce((a, w) => (inRange.has(w.id) ? a + w.durationSec : a), 0);

  // --- per lift ---------------------------------------------------------------
  type Lift = { sets: number; sessions: Map<string, { at: number; best: number | null }> };
  const lifts = new Map<string, Lift>();
  let heaviest: Recap['heaviest'] = null;
  for (const s of counted) {
    let lift = lifts.get(s.canonicalName);
    if (!lift) {
      lift = { sets: 0, sessions: new Map() };
      lifts.set(s.canonicalName, lift);
    }
    lift.sets++;
    const est = e1rm(s);
    const session = lift.sessions.get(s.workoutId);
    if (!session) lift.sessions.set(s.workoutId, { at: s.date.getTime(), best: est });
    else if (est !== null && (session.best === null || est > session.best)) session.best = est;

    const load = s.isUnloaded ? null : s.effectiveLoadKg;
    if (load !== null && load > 0 && (s.reps ?? 0) > 0 && (heaviest === null || load > heaviest.loadKg)) {
      heaviest = { name: s.canonicalName, loadKg: load, reps: s.reps as number, parts: loadParts(s) };
    }
  }

  const topLifts = [...lifts.entries()]
    .map(([name, l]) => ({ name, sets: l.sets, sessions: l.sessions.size }))
    .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name))
    .slice(0, 3);

  let biggestGain: Recap['biggestGain'] = null;
  for (const [name, l] of lifts) {
    const points = [...l.sessions.values()]
      .filter((p): p is { at: number; best: number } => p.best !== null)
      .sort((a, b) => a.at - b.at);
    if (points.length < RECAP_GAIN_MIN_SESSIONS) continue;
    const start = (points[0] as { best: number }).best;
    const peak = Math.max(...points.map((p) => p.best));
    const fraction = start > 0 ? (peak - start) / start : 0;
    if (fraction > 0 && (biggestGain === null || fraction > biggestGain.fraction)) {
      biggestGain = { name, fromKg: start, toKg: peak, fraction };
    }
  }

  // --- when --------------------------------------------------------------------
  const weekday = new Array<number>(7).fill(0);
  const months = new Map<number, number>();
  for (const at of sessionAt.values()) {
    weekday[at.getDay()] = (weekday[at.getDay()] as number) + 1;
    const m = new Date(at.getFullYear(), at.getMonth(), 1).getTime();
    months.set(m, (months.get(m) ?? 0) + 1);
  }
  const bestDay = Math.max(...weekday);
  const busiest = [...months.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];

  const streak = streaks(sets, weekStartsOn);

  return {
    from,
    to,
    sessions: sessionAt.size,
    trainedDays: days.size,
    sets: counted.length,
    volumeKg: volume(sets).volumeKg,
    hours: seconds / 3600,
    exercises: lifts.size,
    records: records(sets).length,
    longestStreakWeeks: streak.longest,
    sessionsPerWeek: streak.sessionsPerWeek,
    topLifts,
    heaviest,
    biggestGain,
    favouriteWeekday: sessionAt.size > 0 ? weekday.indexOf(bestDay) : null,
    busiestMonth: busiest ? { start: new Date(busiest[0]), sessions: busiest[1] } : null,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function monthLabel(d: Date): string {
  return (MONTHS[d.getMonth()] as string) + ' ' + d.getFullYear();
}

/**
 * What to call the stretch: "2026" when it sits inside one calendar year and
 * covers most of it, otherwise the months it runs between.
 */
export function recapTitle(r: Pick<Recap, 'from' | 'to'>): string {
  const sameYear = r.from.getFullYear() === r.to.getFullYear();
  if (sameYear && r.to.getMonth() - r.from.getMonth() >= 9) return String(r.from.getFullYear());
  if (sameYear && r.from.getMonth() === r.to.getMonth()) return monthLabel(r.from);
  return monthLabel(r.from) + ' – ' + monthLabel(r.to);
}
