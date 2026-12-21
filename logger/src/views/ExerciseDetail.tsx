import { useMemo } from 'react';
import { Button, Card, EmptyState, Tile } from '../../../src/ui/primitives';
import { Sparkline } from '../../../src/viz/Insights';
import type { LoggedSet } from '../model';
import { exerciseSessions } from '../lib/library';
import { e1rm } from '../lib/records';
import { clock, distanceText, toUnit, weightText } from '../lib/units';
import { useStore } from '../state/store';

/**
 * One exercise: its bests and every session it appears in. A quick look between
 * sets -- the real analysis (trends tested against noise, bodyweight counted)
 * is StrongInsight's job, and this page does not try to duplicate it.
 */
export function ExerciseDetail({
  name,
  onBack,
  onOpenWorkout,
}: {
  name: string;
  onBack: () => void;
  onOpenWorkout: (id: string) => void;
}) {
  const store = useStore();
  const unit = store.profile.unit;
  const sessions = useMemo(() => exerciseSessions(store.workouts, name), [store.workouts, name]);
  const entry = store.library.find((e) => e.name === name);

  if (sessions.length === 0) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← Exercises
        </Button>
        <EmptyState title={name}>You have not logged this exercise yet. Its history will appear here once you have.</EmptyState>
      </div>
    );
  }

  const mode = sessions[0]?.mode ?? 'reps';
  const counted = (s: LoggedSet) => s.type !== 'warmup';
  const all = sessions.flatMap((s) => s.sets).filter(counted);

  const heaviest = all.reduce<LoggedSet | null>((best, s) => (s.weightKg !== null && (best === null || s.weightKg > (best.weightKg ?? 0)) ? s : best), null);
  const bestEst = all.reduce<number | null>((best, s) => {
    const est = e1rm(s.weightKg, s.reps);
    return est !== null && (best === null || est > best) ? est : best;
  }, null);
  const mostReps = all.reduce((m, s) => Math.max(m, s.reps ?? 0), 0);
  const longest = all.reduce((m, s) => Math.max(m, s.seconds ?? 0), 0);
  const farthest = all.reduce((m, s) => Math.max(m, s.distanceKm ?? 0), 0);

  // One point per session, oldest first: the best the session produced on the lift's own measure.
  const measure = (s: LoggedSet): number | null =>
    mode === 'time' ? s.seconds : mode === 'distance' ? (s.distanceKm ?? null) : (e1rm(s.weightKg, s.reps) ?? (s.weightKg === null ? s.reps : null));
  const trend = [...sessions]
    .reverse()
    .map((session) => session.sets.filter(counted).reduce<number | null>((best, s) => {
      const v = measure(s);
      return v !== null && (best === null || v > best) ? v : best;
    }, null))
    .filter((v): v is number => v !== null);
  const trendLabel =
    mode === 'time' ? 'Longest hold per session' : mode === 'distance' ? 'Longest distance per session' : bestEst !== null ? 'Best estimated 1RM per session' : 'Most reps per session';

  const setText = (s: LoggedSet) =>
    mode === 'distance'
      ? (s.distanceKm != null ? distanceText(s.distanceKm, unit) : '-') + (s.seconds !== null ? ' in ' + clock(s.seconds) : '')
      : mode === 'time'
        ? (s.weightKg === null ? '' : weightText(s.weightKg, unit) + ' ' + unit + ' × ') + (s.seconds !== null ? clock(s.seconds) : '-')
        : (s.weightKg === null ? '' : weightText(s.weightKg, unit) + ' × ') + (s.reps ?? '-');

  return (
    <div className="space-y-3">
      <Button variant="ghost" size="sm" onClick={onBack}>
        ← Exercises
      </Button>
      <div className="px-1">
        <h1 className="text-xl font-bold text-ink">{name}</h1>
        <p className="text-sm text-dim">
          {entry && entry.primaryMuscle !== 'unknown' ? entry.primaryMuscle.replace('-', ' ') + ' · ' : ''}
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {mode === 'reps' && heaviest && heaviest.weightKg !== null && (
          <Tile label="Heaviest" value={weightText(heaviest.weightKg, unit) + ' ' + unit} hint={'× ' + (heaviest.reps ?? '-')} />
        )}
        {mode === 'reps' && bestEst !== null && <Tile label="Best est. 1RM" value={String(Math.round(toUnit(bestEst, unit) * 10) / 10) + ' ' + unit} />}
        {mode === 'reps' && mostReps > 0 && <Tile label="Most reps" value={String(mostReps)} />}
        {mode === 'time' && longest > 0 && <Tile label="Longest" value={clock(longest)} />}
        {mode === 'distance' && farthest > 0 && <Tile label="Farthest" value={distanceText(farthest, unit)} />}
      </div>

      {trend.length >= 2 && (
        <Card title={trendLabel} subtitle="Oldest on the left. For whether this is a real trend, open StrongInsight.">
          <Sparkline values={trend} label={trendLabel + ' for ' + name} height={72} />
        </Card>
      )}

      <p className="hud-label px-1">History</p>
      {sessions.slice(0, 40).map((session) => (
        <button key={session.workoutId} type="button" className="block w-full text-left" onClick={() => onOpenWorkout(session.workoutId)}>
          <Card className="transition-colors hover:border-line-strong">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-sm font-semibold text-ink">{session.title}</span>
              <span className="num shrink-0 text-xs text-faint">{new Date(session.startedAt).toLocaleDateString()}</span>
            </div>
            <p className="num mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-dim">
              {session.sets.map((s, i) => (
                <span key={i} className={s.type === 'warmup' ? 'text-faint' : ''}>
                  {setText(s)}
                  {s.type === 'warmup' ? ' w' : ''}
                </span>
              ))}
            </p>
          </Card>
        </button>
      ))}
      {sessions.length > 40 && <p className="px-1 text-xs text-faint">Showing the latest 40 of {sessions.length} sessions.</p>}
    </div>
  );
}
