import { supersetGroups, type SetType, type WorkoutDoc } from '../model';

/**
 * A history as a CSV in Hevy's column layout.
 *
 * That layout is used on purpose rather than a format of our own: StrongInsight
 * already reads it, and so does anything else that imports Hevy, so the same
 * text serves as the hand-off and as a portable export the user can keep.
 * Times are written as UTC instants, so the reader lands on the same moment
 * whatever the two browsers think the timezone is.
 */

const HEADER = [
  'title', 'start_time', 'end_time', 'description', 'exercise_title', 'superset_id', 'exercise_notes',
  'set_index', 'set_type', 'weight_kg', 'reps', 'distance_km', 'duration_seconds', 'rpe',
];
const TYPE: Record<SetType, string> = { normal: 'normal', warmup: 'warmup', drop: 'dropset', failure: 'failure' };

function cell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  // Hevy writes a line break inside a note as a literal backslash-n.
  return '"' + value.replace(/\r?\n/g, '\\n').replace(/"/g, '""') + '"';
}

export function workoutsToCsv(workouts: readonly WorkoutDoc[]): string {
  const lines = [HEADER.map((h) => '"' + h + '"').join(',')];
  for (const w of workouts) {
    const groups = supersetGroups(w.exercises);
    w.exercises.forEach((e, at) => {
      const group = groups[at] ?? null;
      e.sets.forEach((s, i) => {
        lines.push(
          [
            cell(w.title),
            cell(w.startedAt),
            cell(w.endedAt ?? w.startedAt),
            cell(w.notes),
            cell(e.name),
            cell(group),
            cell(e.notes),
            cell(i),
            cell(TYPE[s.type]),
            cell(s.weightKg),
            cell(s.reps),
            cell(s.distanceKm ?? null),
            cell(s.seconds),
            cell(s.rpe),
          ].join(','),
        );
      });
    });
  }
  return lines.join('\n') + '\n';
}
