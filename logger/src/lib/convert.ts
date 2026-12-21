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
    block.sets.push({
      type: KIND[s.setKind] ?? 'normal',
      weightKg: s.weightKg,
      reps: s.reps,
      rpe: s.rpe,
      seconds: s.seconds,
      done: true,
    });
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
