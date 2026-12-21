import type { ParseResult } from '../../../src/ingest/parseCsv';
import type { LoggedExercise, SetType, WorkoutDoc } from '../model';
import { importId } from './ids';

/**
 * A parsed export (Strong, Hevy or a mapped CSV -- StrongInsight's readers all
 * produce the same shape) turned into StrongLog workouts.
 *
 * Nothing is recomputed or cleaned up on the way in: names keep the spelling
 * they had, a blank weight stays "not recorded", and every set arrives ticked,
 * because it happened.
 */

const KIND: Record<string, SetType> = { working: 'normal', warmup: 'warmup', dropset: 'drop' };

export async function workoutsFromParse(parsed: ParseResult, userId: string, now: Date): Promise<WorkoutDoc[]> {
  const byWorkout = new Map<string, LoggedExercise[]>();
  const hasReps = new WeakSet<LoggedExercise>();
  for (const s of parsed.sets) {
    let exercises = byWorkout.get(s.workoutId);
    if (!exercises) {
      exercises = [];
      byWorkout.set(s.workoutId, exercises);
    }
    // Consecutive rows of one name are one block; the same lift done again later
    // in the session is a second block, as it was logged.
    let block = exercises[exercises.length - 1];
    if (!block || block.name !== s.exerciseName) {
      block = { name: s.exerciseName, notes: '', sets: [] };
      exercises.push(block);
    }
    if (s.notes && !block.notes.includes(s.notes)) block.notes = block.notes ? block.notes + '\n' + s.notes : s.notes;
    // Strong writes 0, not blank, in the columns a set does not use: a plank is
    // "0 kg x 0 reps, 35 s". Zero reps, time or distance is no measurement at
    // all, and a zero load on a set without reps is the same placeholder. (A
    // zero load WITH reps is kept as exported.)
    const reps = s.reps !== null && s.reps > 0 ? s.reps : null;
    const seconds = s.seconds !== null && s.seconds > 0 ? s.seconds : null;
    const distanceKm = s.distanceRaw !== null && s.distanceRaw > 0 ? s.distanceRaw : null;
    block.sets.push({
      type: KIND[s.setKind] ?? 'normal',
      weightKg: reps === null && s.weightKg === 0 ? null : s.weightKg,
      reps,
      rpe: s.rpe,
      seconds,
      distanceKm,
      done: true,
    });
    // A block is timed or a distance when its sets say so and none of them has reps.
    if (reps !== null) hasReps.add(block);
    if (hasReps.has(block)) delete block.mode;
    else if (distanceKm !== null) block.mode = 'distance';
    else if (seconds !== null && block.mode !== 'distance') block.mode = 'time';
  }

  const stamp = now.toISOString();
  const out: WorkoutDoc[] = [];
  for (const w of parsed.workouts) {
    const exercises = byWorkout.get(w.id);
    if (!exercises || exercises.length === 0) continue;
    out.push({
      id: await importId(userId, w.id),
      title: w.name,
      startedAt: w.date.toISOString(),
      endedAt: w.durationSec > 0 ? new Date(w.date.getTime() + w.durationSec * 1000).toISOString() : null,
      notes: '',
      exercises,
      source: 'import',
      updatedAt: stamp,
    });
  }
  return out;
}
