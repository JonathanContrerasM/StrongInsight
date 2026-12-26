import { useMemo } from 'react';
import { Badge, Button, Card, EmptyState, Meter, SectionLabel, Tile } from '../../../src/ui/primitives';
import { formatDuration } from '../../../src/format';
import type { WeightUnit } from '../../../src/model/types';
import type { ExerciseMode, LoggedSet } from '../model';
import { RECORD_LABEL } from '../lib/records';
import { summarize } from '../lib/summary';
import { clock, distanceText, toUnit, weightText } from '../lib/units';
import { useStore } from '../state/store';
import { ChangeBadge, amountText } from './CompareLine';

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return n + tail;
}

function setText(s: LoggedSet, mode: ExerciseMode, unit: WeightUnit): string {
  const load = s.weightKg === null ? '' : weightText(s.weightKg, unit) + ' ' + unit + ' × ';
  if (mode === 'distance') {
    return (s.distanceKm != null ? distanceText(s.distanceKm, unit) : '-') + (s.seconds !== null ? ' in ' + clock(s.seconds) : '');
  }
  if (mode === 'time') return load + (s.seconds !== null ? clock(s.seconds) : '-');
  return load + (s.reps ?? '-') + (load ? '' : ' reps');
}

/** What a finished session came to. Shown after "Finish", and from any workout in the history. */
export function Summary({ id, onDetails, onDone }: { id: string; onDetails: () => void; onDone: () => void }) {
  const { workouts, library, profile } = useStore();
  const w = workouts.find((x) => x.id === id);
  const s = useMemo(() => (w ? summarize(w, workouts, library) : null), [w, workouts, library]);
  if (!w || !s) {
    return (
      <EmptyState title="Workout not found" action={<Button onClick={onDone}>Back to history</Button>}>
        It may have been deleted.
      </EmptyState>
    );
  }
  const unit = profile.unit;
  const most = s.muscles[0]?.sets ?? 0;
  return (
    <div className="space-y-4">
      <Card rail>
        <p className="hud-label text-accent-ink">Workout</p>
        <p className="num text-5xl font-bold tracking-tight text-ink">#{s.number}</p>
        <h1 className="mt-2 text-xl font-bold text-ink">{w.title}</h1>
        <p className="text-sm text-dim">
          {new Date(w.startedAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
          {' · '}
          {ordinal(s.ofWeek)} workout of the week
        </p>
        {s.records > 0 && (
          <p className="mt-3">
            <Badge tone="accent">
              {s.records} {s.records === 1 ? 'record set' : 'record sets'}
            </Badge>
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {s.seconds !== null && <Tile label="Time" value={formatDuration(s.seconds)} />}
        {s.volumeKg > 0 && (
          <Tile label="Total weight" value={Math.round(toUnit(s.volumeKg, unit)).toLocaleString('en-US') + ' ' + unit} />
        )}
        <Tile label="Working sets" value={s.sets} />
        {s.reps > 0 && <Tile label="Reps" value={s.reps} />}
        {s.rpe !== null && <Tile label="Average RPE" value={s.rpe.toFixed(1)} />}
      </div>

      <section>
        <SectionLabel>Exercises</SectionLabel>
        <Card padded={false}>
          <ul className="divide-y divide-line">
            {s.exercises.map((e) => (
              <li key={e.name} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 text-sm font-semibold text-ink">
                    {e.workingSets > 0 && <span className="num font-normal text-faint">{e.workingSets} × </span>}
                    {e.name}
                  </h2>
                  {e.versusLast?.change != null && <ChangeBadge change={e.versusLast.change} />}
                </div>
                {e.best && (
                  <p className="mt-1 text-sm text-dim">
                    Best set <span className="num font-medium text-ink">{setText(e.best, e.mode, unit)}</span>
                    {e.best.rpe !== null && <span className="num"> at RPE {e.best.rpe}</span>}
                  </p>
                )}
                {e.versusLast && (
                  <p className="mt-0.5 text-xs text-faint">
                    {amountText(e.versusLast.now, e.versusLast.metric, unit)}, last time {amountText(e.versusLast.full, e.versusLast.metric, unit)}
                  </p>
                )}
                {e.records.length > 0 && (
                  <p className="mt-1 text-xs font-medium text-accent-ink">New record: {e.records.map((r) => RECORD_LABEL[r]).join(', ')}</p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </section>

      {s.muscles.length > 0 && (
        <section>
          <SectionLabel>Muscles worked</SectionLabel>
          <Card>
            <ul className="space-y-2.5">
              {s.muscles.map((m) => (
                <li key={m.muscle}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="capitalize text-ink">{m.muscle.replace('-', ' ')}</span>
                    <span className="num text-dim">
                      {m.sets} {m.sets === 1 ? 'set' : 'sets'}
                    </span>
                  </div>
                  <Meter value={m.sets} max={most} label={m.muscle.replace('-', ' ')} />
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <div className="flex gap-2">
        <Button className="flex-1 py-2" onClick={onDetails}>
          All sets
        </Button>
        <Button variant="primary" className="flex-1 py-2" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
