import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Input, Notice } from '../../../src/ui/primitives';
import type { WeightUnit } from '../../../src/model/types';
import type { LoggedSet, SetType } from '../model';
import {
  addExercise,
  addSet,
  cycleType,
  finish,
  moveExercise,
  removeExercise,
  removeSet,
  setExerciseNotes,
  startWorkout,
  toggleDone,
  updateSet,
  type ActiveWorkout,
} from '../lib/active';
import { newId } from '../lib/ids';
import { previousSets } from '../lib/library';
import { clock, fromUnit, parseNumber, toUnit, weightText } from '../lib/units';
import { useStore } from '../state/store';
import { ExercisePicker } from './ExercisePicker';
import { RestTimer } from './RestTimer';
import { RoutineList } from './Routines';

const TYPE_MARK: Record<SetType, string> = { normal: '', warmup: 'W', drop: 'D', failure: 'F' };
const TYPE_NAME: Record<SetType, string> = {
  normal: 'Normal set',
  warmup: 'Warm-up',
  drop: 'Drop set',
  failure: 'To failure',
};
const TYPE_CLASS: Record<SetType, string> = {
  normal: 'text-ink',
  warmup: 'text-warn',
  drop: 'text-accent-ink',
  failure: 'text-danger',
};

const GRID = 'grid grid-cols-[2rem_minmax(0,1fr)_4.25rem_3.25rem_2.75rem_2.25rem] items-center gap-1.5';
const CELL =
  'num h-9 w-full rounded-md border border-line bg-sunken px-1 text-center text-sm text-ink ' +
  'placeholder:text-faint focus:border-accent';

/**
 * A number box that keeps what was typed. A controlled numeric input would turn
 * "82." back into "82" mid-keystroke; this holds the text and reports a number
 * (or null) upward, re-syncing only when the value changes from outside.
 */
function NumberCell({
  value,
  onChange,
  placeholder,
  label,
  decimal = true,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  label: string;
  decimal?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setText((cur) => (parseNumber(cur) === value ? cur : value === null ? '' : String(value)));
  }, [value]);
  return (
    <input
      className={CELL}
      inputMode={decimal ? 'decimal' : 'numeric'}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseNumber(e.target.value));
      }}
    />
  );
}

function previousText(p: LoggedSet | undefined, unit: WeightUnit): string {
  if (!p) return '-';
  if (p.reps === null && p.seconds !== null) return clock(p.seconds);
  return (p.weightKg === null ? '' : weightText(p.weightKg, unit) + ' × ') + (p.reps ?? '-');
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return <span className="num">{clock((now - new Date(since).getTime()) / 1000)}</span>;
}

function StartScreen() {
  const store = useStore();
  const last = store.workouts[store.workouts.length - 1];
  return (
    <div className="space-y-4">
      <Card
        rail
        title="Ready when you are"
        subtitle="Start a session, add exercises as you go, and tick each set when it is done."
      >
        <Button
          variant="primary"
          className="w-full py-2.5 text-base"
          onClick={() => store.setActive(startWorkout(newId(), new Date()))}
        >
          Start an empty workout
        </Button>
      </Card>
      <RoutineList />
      {store.workouts.length === 0 ? (
        <Notice tone="good" title="Bring your history with you">
          Coming from Strong or Hevy? Import your export under Profile, and every workout lands in
          your account with its previous numbers ready beside each set.
        </Notice>
      ) : (
        last && (
          <p className="px-1 text-sm text-dim">
            {store.workouts.length} workouts logged. Last: {last.title},{' '}
            {new Date(last.startedAt).toLocaleDateString()}.
          </p>
        )
      )}
    </div>
  );
}

export function Logger({ onFinished }: { onFinished: (id: string) => void }) {
  const store = useStore();
  const { active, setActive } = store;
  const unit = store.profile.unit;
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null);

  const previous = useMemo(() => {
    if (!active) return [];
    return active.exercises.map((e) => previousSets(store.workouts, e.name, active.startedAt, active.id));
  }, [active, store.workouts]);

  if (!active) return <StartScreen />;

  const change = (fn: (a: ActiveWorkout) => ActiveWorkout) => setActive((cur) => (cur ? fn(cur) : cur));
  const done = active.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

  const onFinish = async () => {
    const result = finish(active, new Date());
    if (result.kept === 0) {
      setError('Tick at least one set before finishing, or discard the workout.');
      return;
    }
    if (
      result.dropped > 0 &&
      !window.confirm(
        result.dropped + (result.dropped === 1 ? ' set is' : ' sets are') + ' not ticked and will be left out. Finish anyway?',
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await store.saveWorkouts([result.doc]);
      setActive(null);
      onFinished(result.doc.id);
    } catch (err) {
      // The workout is still in localStorage: nothing typed is lost on a failed save.
      setError('Could not save: ' + (err instanceof Error ? err.message : String(err)) + ' Your workout is kept on this device; try again.');
    } finally {
      setSaving(false);
    }
  };

  const onDiscard = () => {
    const what = active.editing ? 'Discard your changes to this workout?' : 'Discard this workout? Nothing will be saved.';
    if (window.confirm(what)) setActive(null);
  };

  return (
    <div className={"space-y-4 " + (rest ? "pb-24" : "pb-4")}>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Workout name"
          value={active.title}
          onChange={(e) => change((a) => ({ ...a, title: e.target.value }))}
          className="border-transparent bg-transparent px-1 text-lg font-semibold hover:border-line"
        />
        <Button variant="primary" disabled={saving} onClick={() => void onFinish()}>
          {saving ? 'Saving...' : active.editing ? 'Save' : 'Finish'}
        </Button>
      </div>
      <p className="-mt-2 px-1 text-xs text-dim">
        {active.editing ? (
          'Editing ' + new Date(active.startedAt).toLocaleString()
        ) : (
          <>
            <Elapsed since={active.startedAt} /> elapsed
          </>
        )}
        {' · '}
        <span className="num">{done}</span> sets done
      </p>

      {error && <Notice tone="danger">{error}</Notice>}

      {active.exercises.map((exercise, i) => (
        <Card key={i} padded={false}>
          <div className="flex items-start gap-2 px-3 pt-3">
            <h2 className="min-w-0 flex-1 text-base font-semibold leading-snug text-accent-ink">{exercise.name}</h2>
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="sm" aria-label="Move up" disabled={i === 0} onClick={() => change((a) => moveExercise(a, i, -1))}>
                ↑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Move down"
                disabled={i === active.exercises.length - 1}
                onClick={() => change((a) => moveExercise(a, i, 1))}
              >
                ↓
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={'Remove ' + exercise.name}
                onClick={() => {
                  if (exercise.sets.every((s) => !s.done) || window.confirm('Remove ' + exercise.name + ' and its sets?')) {
                    change((a) => removeExercise(a, i));
                  }
                }}
              >
                Remove
              </Button>
            </div>
          </div>
          <div className="px-3 pt-1">
            <input
              aria-label={'Notes for ' + exercise.name}
              placeholder="Add a note"
              value={exercise.notes}
              onChange={(e) => change((a) => setExerciseNotes(a, i, e.target.value))}
              className="w-full bg-transparent py-1 text-sm text-dim placeholder:text-faint"
            />
          </div>

          <div className="px-3 pb-3 pt-1">
            <div className={GRID + ' hud-label pb-1 text-center'}>
              <span>Set</span>
              <span className="text-left">Previous</span>
              <span>{unit}</span>
              <span>Reps</span>
              <span>RPE</span>
              <span aria-hidden>✓</span>
            </div>
            <div className="space-y-1.5">
              {exercise.sets.map((s, j) => {
                const prev = previous[i]?.[j];
                // Warm-ups are not numbered: "2" means the second set that counts.
                const ordinal = exercise.sets.slice(0, j + 1).filter((x) => x.type !== 'warmup').length;
                return (
                  <div key={j} className={GRID + (s.done ? ' rounded-md bg-good-bg' : '')}>
                    <button
                      type="button"
                      title={TYPE_NAME[s.type] + ' (tap to change)'}
                      aria-label={'Set ' + (j + 1) + ', ' + TYPE_NAME[s.type] + '. Tap to change type.'}
                      onClick={() => change((a) => cycleType(a, i, j))}
                      className={'num h-9 rounded-md text-sm font-semibold hover:bg-sunken ' + TYPE_CLASS[s.type]}
                    >
                      {TYPE_MARK[s.type] || ordinal}
                    </button>
                    <span className="num truncate text-xs text-faint">{previousText(prev, unit)}</span>
                    <NumberCell
                      label="Weight"
                      value={s.weightKg === null ? null : toUnit(s.weightKg, unit)}
                      placeholder={prev && prev.weightKg !== null ? weightText(prev.weightKg, unit) : ''}
                      onChange={(v) => change((a) => updateSet(a, i, j, { weightKg: v === null ? null : fromUnit(v, unit) }))}
                    />
                    <NumberCell
                      label="Reps"
                      decimal={false}
                      value={s.reps}
                      placeholder={prev && prev.reps !== null ? String(prev.reps) : ''}
                      onChange={(v) => change((a) => updateSet(a, i, j, { reps: v }))}
                    />
                    <NumberCell
                      label="RPE"
                      value={s.rpe}
                      onChange={(v) => change((a) => updateSet(a, i, j, { rpe: v !== null && v <= 10 ? v : null }))}
                    />
                    <button
                      type="button"
                      aria-label={s.done ? 'Mark set not done' : 'Mark set done'}
                      aria-pressed={s.done}
                      onClick={() => {
                        change((a) => toggleDone(a, i, j, prev));
                        // Ticking a set starts the rest; un-ticking one does not.
                        if (!s.done && store.profile.restSeconds > 0) {
                          setRest({ endsAt: Date.now() + store.profile.restSeconds * 1000, total: store.profile.restSeconds });
                        }
                      }}
                      className={
                        'h-9 rounded-md border text-sm font-bold transition-colors ' +
                        (s.done ? 'border-good bg-good text-surface' : 'border-line-strong bg-surface text-faint hover:border-good')
                      }
                    >
                      ✓
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <Button className="flex-1" onClick={() => change((a) => addSet(a, i))}>
                + Add set
              </Button>
              {exercise.sets.length > 0 && (
                <Button variant="ghost" onClick={() => change((a) => removeSet(a, i, exercise.sets.length - 1))}>
                  Remove last
                </Button>
              )}
            </div>
          </div>
        </Card>
      ))}

      <Button className="w-full border-dashed py-2.5" onClick={() => setPicking(true)}>
        + Add exercise
      </Button>
      <Button variant="ghost" className="w-full text-danger" onClick={onDiscard}>
        {active.editing ? 'Discard changes' : 'Discard workout'}
      </Button>

      <RestTimer
        endsAt={rest?.endsAt ?? null}
        total={rest?.total ?? 0}
        onChange={(endsAt) => setRest((r) => (endsAt === null || !r ? null : { ...r, endsAt }))}
      />

      {picking && (
        <ExercisePicker
          onClose={() => setPicking(false)}
          onPick={(name) => {
            change((a) => addExercise(a, name, previousSets(store.workouts, name, a.startedAt, a.id)));
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
