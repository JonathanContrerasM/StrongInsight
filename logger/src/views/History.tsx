import { useState } from 'react';
import { Badge, Button, Card, EmptyState, Notice } from '../../../src/ui/primitives';
import { formatDuration } from '../../../src/format';
import { durationSec, supersetGroups, volumeKg, type SetType, type WorkoutDoc } from '../model';
import { reopen, routineFromWorkout } from '../lib/active';
import { newId } from '../lib/ids';
import { clock, toUnit, weightText, distanceText } from '../lib/units';
import { useStore } from '../state/store';

const TYPE_LABEL: Record<SetType, string> = { normal: '', warmup: 'warm-up', drop: 'drop', failure: 'failure' };

function when(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function Stats({ w }: { w: WorkoutDoc }) {
  const { profile } = useStore();
  const d = durationSec(w);
  const vol = toUnit(volumeKg(w), profile.unit);
  // Every logged set, warm-ups included: this line says what the session held.
  const sets = w.exercises.reduce((n, e) => n + e.sets.length, 0);
  return (
    <p className="num text-xs text-dim">
      {d !== null && formatDuration(d) + ' · '}
      {sets} {sets === 1 ? 'set' : 'sets'}
      {vol > 0 && ' · ' + Math.round(vol).toLocaleString('en-US') + ' ' + profile.unit}
    </p>
  );
}

export function History({ onOpen }: { onOpen: (id: string) => void }) {
  const { workouts } = useStore();
  const [shown, setShown] = useState(30);
  if (workouts.length === 0) {
    return (
      <EmptyState title="No workouts yet">
        Finish a session on the Log tab, or import your Strong or Hevy history under Profile.
      </EmptyState>
    );
  }
  const newestFirst = [...workouts].reverse();
  return (
    <div className="space-y-3">
      <p className="hud-label px-1">{workouts.length} workouts</p>
      {newestFirst.slice(0, shown).map((w) => (
        <button key={w.id} type="button" onClick={() => onOpen(w.id)} className="block w-full text-left">
          <Card className="transition-colors hover:border-line-strong">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="truncate text-sm font-semibold text-ink">{w.title}</h2>
              <span className="num shrink-0 text-xs text-faint">{when(w.startedAt)}</span>
            </div>
            <Stats w={w} />
            <ul className="mt-2 space-y-0.5 text-sm text-dim">
              {w.exercises.slice(0, 6).map((e, i) => (
                <li key={i} className="truncate">
                  <span className="num text-faint">{e.sets.length} ×</span> {e.name}
                </li>
              ))}
              {w.exercises.length > 6 && <li className="text-faint">and {w.exercises.length - 6} more</li>}
            </ul>
          </Card>
        </button>
      ))}
      {shown < newestFirst.length && (
        <Button className="w-full" onClick={() => setShown((n) => n + 30)}>
          Show older
        </Button>
      )}
    </div>
  );
}

export function WorkoutDetail({
  id,
  onBack,
  onEdit,
  onSummary,
}: {
  id: string;
  onBack: () => void;
  onEdit: () => void;
  onSummary: () => void;
}) {
  const store = useStore();
  const [error, setError] = useState<string | null>(null);
  const [savedRoutine, setSavedRoutine] = useState(false);
  const w = store.workouts.find((x) => x.id === id);
  if (!w) {
    return (
      <EmptyState title="Workout not found" action={<Button onClick={onBack}>Back to history</Button>}>
        It may have been deleted.
      </EmptyState>
    );
  }
  const unit = store.profile.unit;
  const groups = supersetGroups(w.exercises);

  const edit = () => {
    if (store.active && !window.confirm('A workout is in progress. Replace it with this one for editing?')) return;
    store.setActive(reopen(w));
    onEdit();
  };
  const asRoutine = async () => {
    try {
      await store.saveRoutine(routineFromWorkout(newId(), w, new Date()));
      setSavedRoutine(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const remove = async () => {
    if (!window.confirm('Delete "' + w.title + '" from ' + when(w.startedAt) + '? This cannot be undone.')) return;
    try {
      await store.deleteWorkout(w.id);
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-between">
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← History
        </Button>
        <Button size="sm" onClick={onSummary}>
          Summary
        </Button>
      </div>
      <div className="px-1">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-ink">{w.title}</h1>
          {w.source === 'import' && <Badge>imported</Badge>}
        </div>
        <p className="text-sm text-dim">{new Date(w.startedAt).toLocaleString()}</p>
        <Stats w={w} />
        {w.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-dim">{w.notes}</p>}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      {w.exercises.map((e, i) => (
        <Card
          key={i}
          rail={groups[i] !== null}
          title={e.name}
          subtitle={
            [groups[i] !== null ? 'Superset ' + String.fromCharCode(65 + (groups[i] as number)) : '', e.notes].filter(Boolean).join(' · ') ||
            undefined
          }
        >
          <ol className="space-y-1">
            {e.sets.map((s, j) => (
              <li key={j} className="num flex items-baseline gap-3 text-sm">
                <span className="w-5 text-right text-faint">{j + 1}</span>
                <span className="text-ink">
                  {(s.distanceKm ?? null) !== null
                    ? distanceText(s.distanceKm as number, unit) + (s.seconds !== null ? ' in ' + clock(s.seconds) : '')
                    : (s.weightKg === null ? '' : weightText(s.weightKg, unit) + ' ' + unit + ' × ') +
                      (s.reps === null && s.seconds !== null ? clock(s.seconds) : (s.reps ?? '-'))}
                </span>
                {s.rpe !== null && <span className="text-faint">RPE {s.rpe}</span>}
                {TYPE_LABEL[s.type] && <span className="text-xs text-dim">{TYPE_LABEL[s.type]}</span>}
              </li>
            ))}
          </ol>
        </Card>
      ))}

      <div className="flex gap-2">
        <Button className="flex-1" onClick={edit}>
          Edit
        </Button>
        <Button className="flex-1" disabled={savedRoutine} onClick={() => void asRoutine()}>
          {savedRoutine ? 'Saved as routine' : 'Save as routine'}
        </Button>
        <Button variant="danger" onClick={() => void remove()}>
          Delete
        </Button>
      </div>
    </div>
  );
}
