import {
  emptySet,
  type BodyweightEntry,
  type ExerciseMode,
  type LoggedExercise,
  type LoggedSet,
  type Profile,
  type Routine,
  type User,
  type WorkoutDoc,
} from '../model';
import type { Backend } from '../backend/types';
import { routineFromWorkout } from './active';

/**
 * The demo account: eight weeks of a push / pull / legs routine, made up here
 * rather than copied from anyone.
 *
 * It is generated relative to "now" so the last session is always yesterday --
 * a demo whose newest workout is three years old would open StrongInsight's
 * recovery view on a stale-export notice. It is deterministic for a given day
 * (a seeded generator, never Math.random), which is what lets it be tested.
 *
 * The numbers are shaped to give StrongInsight something to say: most lifts
 * creep upward, the lateral raise sits still, and pull ups are logged with no
 * load so the bodyweight entries matter.
 */

export const DEMO_USER: User = { id: 'demo', email: 'demo@stronglog.example' };
export const DEMO_PROFILE: Profile = { displayName: 'Demo', unit: 'kg', restSeconds: 90 };

type Lift = {
  name: string;
  /** Starting load in kg; null for bodyweight, timed and the like. */
  start: number | null;
  /** Kilos added per week. 0 is a stalled lift. */
  perWeek: number;
  step: number;
  sets: number;
  reps: number;
  warmups?: number;
  mode?: ExerciseMode;
  seconds?: number;
  linkNext?: boolean;
};

const DAYS: Array<{ title: string; lifts: Lift[] }> = [
  {
    title: 'Push',
    lifts: [
      { name: 'Bench Press (Barbell)', start: 70, perWeek: 1.25, step: 2.5, sets: 3, reps: 6, warmups: 2 },
      { name: 'Overhead Press (Barbell)', start: 40, perWeek: 0.6, step: 2.5, sets: 3, reps: 8 },
      { name: 'Incline Bench Press (Dumbbell)', start: 22, perWeek: 0.5, step: 2, sets: 3, reps: 10 },
      { name: 'Lateral Raise (Dumbbell)', start: 8, perWeek: 0, step: 1, sets: 3, reps: 14 },
      { name: 'Triceps Pushdown (Cable - Straight Bar)', start: 25, perWeek: 0.6, step: 2.5, sets: 3, reps: 12 },
    ],
  },
  {
    title: 'Pull',
    lifts: [
      { name: 'Pull Up', start: null, perWeek: 0, step: 1, sets: 3, reps: 7 },
      { name: 'Seated Row (Cable)', start: 55, perWeek: 1.25, step: 2.5, sets: 3, reps: 10 },
      { name: 'Lat Pulldown (Cable)', start: 50, perWeek: 0.9, step: 2.5, sets: 3, reps: 10 },
      { name: 'Face Pull (Cable)', start: 20, perWeek: 0.4, step: 2.5, sets: 3, reps: 15 },
      { name: 'Bicep Curl (Barbell)', start: 25, perWeek: 0.4, step: 2.5, sets: 3, reps: 10 },
      { name: 'Plank', start: null, perWeek: 0, step: 1, sets: 3, reps: 0, mode: 'time', seconds: 45 },
    ],
  },
  {
    title: 'Legs',
    lifts: [
      { name: 'Squat (Barbell)', start: 90, perWeek: 2, step: 2.5, sets: 3, reps: 5, warmups: 3 },
      { name: 'Romanian Deadlift (Barbell)', start: 80, perWeek: 1.5, step: 2.5, sets: 3, reps: 8 },
      { name: 'Leg Press', start: 140, perWeek: 2.5, step: 5, sets: 3, reps: 10 },
      { name: 'Leg Extension (Machine)', start: 40, perWeek: 0.8, step: 2.5, sets: 3, reps: 12, linkNext: true },
      { name: 'Seated Leg Curl (Machine)', start: 35, perWeek: 0.8, step: 2.5, sets: 3, reps: 12 },
    ],
  },
];

const WEEKS = 8;

/** mulberry32: small, seeded, and good enough to jitter a rep count. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const done = (s: Partial<LoggedSet>): LoggedSet => ({ ...emptySet(s.type ?? 'normal'), ...s, done: true });

function block(lift: Lift, week: number, rand: () => number): LoggedExercise {
  const sets: LoggedSet[] = [];
  const load = lift.start === null ? null : roundTo(lift.start + lift.perWeek * week, lift.step);
  if (load !== null) {
    for (let w = 0; w < (lift.warmups ?? 0); w++) {
      const share = [0.4, 0.6, 0.8][w + 3 - (lift.warmups ?? 0)] as number;
      sets.push(done({ type: 'warmup', weightKg: roundTo(load * share, 2.5), reps: [8, 5, 3][w + 3 - (lift.warmups ?? 0)] as number }));
    }
  }
  for (let i = 0; i < lift.sets; i++) {
    if (lift.mode === 'time') {
      sets.push(done({ seconds: (lift.seconds ?? 30) + week * 5 - i * 5 }));
      continue;
    }
    // Reps fall a little across sets and wobble a little between sessions, as they do.
    const wobble = rand() < 0.3 ? 1 : rand() < 0.2 ? -1 : 0;
    const bodyweightGain = lift.start === null ? Math.floor(week / 3) : 0;
    const reps = Math.max(3, lift.reps + bodyweightGain + wobble - (i === lift.sets - 1 ? 1 : 0));
    sets.push(done({ weightKg: load, reps, rpe: i === lift.sets - 1 && rand() < 0.5 ? 9 : null }));
  }
  return {
    name: lift.name,
    notes: '',
    sets,
    ...(lift.mode ? { mode: lift.mode } : {}),
    ...(lift.linkNext ? { linkNext: true } : {}),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

export type DemoData = { profile: Profile; workouts: WorkoutDoc[]; routines: Routine[]; bodyweight: BodyweightEntry[] };

export function demoData(now: Date): DemoData {
  const rand = rng(20260105);
  const workouts: WorkoutDoc[] = [];
  // Three sessions a week, the newest one yesterday: days 1, 3 and 5 back, then the week before.
  const offsets: number[] = [];
  for (let week = 0; week < WEEKS; week++) for (const d of [5, 3, 1]) offsets.push(week * 7 + d);
  offsets.sort((a, b) => b - a);

  offsets.forEach((daysAgo, n) => {
    const day = DAYS[n % DAYS.length] as (typeof DAYS)[number];
    const week = Math.floor(n / DAYS.length);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 18, Math.floor(rand() * 40), 0);
    const end = new Date(start.getTime() + (52 + Math.floor(rand() * 20)) * 60000);
    workouts.push({
      id: 'demo-workout-' + pad(n + 1),
      title: day.title,
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      notes: '',
      exercises: day.lifts.map((lift) => block(lift, week, rand)),
      source: 'logged',
      updatedAt: end.toISOString(),
    });
  });

  const routines = DAYS.map((day, i) => {
    const last = [...workouts].reverse().find((w) => w.title === day.title) as WorkoutDoc;
    return { ...routineFromWorkout('demo-routine-' + (i + 1), last, now), folder: 'Push pull legs' };
  });

  const bodyweight: BodyweightEntry[] = [];
  for (let week = WEEKS; week >= 0; week--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - week * 7 - 1);
    bodyweight.push({ date: dayKey(d), kg: Math.round((80.4 + week * 0.15 + (rand() - 0.5) * 0.4) * 10) / 10 });
  }

  return { profile: DEMO_PROFILE, workouts, routines, bodyweight };
}

const SEEDED = 'stronglog:demo-seeded';

/**
 * Fill the demo account, once. The marker (not "is it empty?") decides, so a
 * visitor who deletes every workout to see what happens is not handed them back.
 */
export async function seedDemo(backend: Backend, now: Date): Promise<void> {
  if (localStorage.getItem(SEEDED) === '1') return;
  const data = demoData(now);
  await backend.saveProfile(data.profile);
  await backend.saveWorkouts(data.workouts);
  for (const r of data.routines) await backend.saveRoutine(r);
  await backend.saveBodyweight(data.bodyweight);
  localStorage.setItem(SEEDED, '1');
}

export function forgetDemoSeed(): void {
  localStorage.removeItem(SEEDED);
}
