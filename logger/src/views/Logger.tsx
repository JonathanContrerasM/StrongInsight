import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Field, Input, Notice, SegmentedControl, Select } from '../../../src/ui/primitives';
import { nameKey } from '../../../src/ingest/sources';
import type { WeightUnit } from '../../../src/model/types';
import { supersetGroups, type ExerciseMode, type LoggedExercise, type LoggedSet, type SetType } from '../model';
import {
  addExercise,
  addSet,
  alignPrevious,
  cycleType,
  finish,
  insertWarmups,
  moveExercise,
  removeExercise,
  removeSet,
  setExerciseNotes,
  setMode,
  startWorkout,
  toggleDone,
  toggleSuperset,
  updateSet,
  type ActiveWorkout,
} from '../lib/active';
import { newId } from '../lib/ids';
import { modeFor, previousSets, setsBefore } from '../lib/library';
import { BAR, platesPerSide, warmupSets } from '../lib/plates';
import { RECORD_LABEL, liveRecords } from '../lib/records';
import { clock, distanceText, distanceUnit, fromDistance, fromUnit, parseDuration, parseNumber, toDistance, toUnit, weightText } from '../lib/units';
import { useStore } from '../state/store';
import { ExercisePicker } from './ExercisePicker';
import { InstallHint } from './Install';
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

const GRID = 'grid grid-cols-[2rem_minmax(0,1fr)_4.25rem_3.5rem_2.75rem_2.25rem] items-center gap-1.5';
const CELL =
  'num h-9 w-full rounded-md border border-line bg-sunken px-1 text-center text-sm text-ink ' +
  'placeholder:text-faint focus:border-accent';

/**
 * A box that keeps what was typed. A controlled numeric input would turn "82."
 * back into "82" mid-keystroke; this holds the text and reports a parsed value
 * (or null) upward, re-syncing only when the value changes from outside. The
 * same box serves numbers and durations: only `parse` and `show` differ.
 */
function ValueCell({
  value,
  onChange,
  placeholder,
  label,
  parse = parseNumber,
  show = String,
  inputMode = 'decimal',
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  label: string;
  parse?: (text: string) => number | null;
  show?: (v: number) => string;
  inputMode?: 'decimal' | 'numeric' | 'text';
}) {
  const [text, setText] = useState(value === null ? '' : show(value));
  useEffect(() => {
    setText((cur) => (parse(cur) === value ? cur : value === null ? '' : show(value)));
    // parse and show are stable per cell; only an outside change of value matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={CELL}
      inputMode={inputMode}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parse(e.target.value));
      }}
    />
  );
}

function previousText(p: LoggedSet | undefined, unit: WeightUnit, mode: ExerciseMode): string {
  if (!p) return '-';
  if (mode === 'distance') return (p.distanceKm != null ? distanceText(p.distanceKm, unit) : '-') + (p.seconds !== null ? ' · ' + clock(p.seconds) : '');
  if (mode === 'time') return (p.weightKg === null ? '' : weightText(p.weightKg, unit) + ' × ') + (p.seconds !== null ? clock(p.seconds) : '-');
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

/** An ISO instant as the value of a `datetime-local` input, in the device's timezone, and back. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fromLocalInput(value: string): string | null {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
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
      <InstallHint />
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

/** What to put on the bar for one weight. Shown inside an exercise's options. */
function PlatePanel({ targetKg, unit }: { targetKg: number | null; unit: WeightUnit }) {
  const [bar, setBar] = useState(BAR[unit][0] as number);
  const [text, setText] = useState(targetKg === null ? '' : String(toUnit(targetKg, unit)));
  const total = parseNumber(text);
  const load = total === null ? null : platesPerSide(total, bar, unit);
  return (
    <div className="rounded-md bg-sunken p-3">
      <div className="flex items-end gap-2">
        <Field label={'Total (' + unit + ')'} className="flex-1">
          <Input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Bar" className="w-24">
          <Select value={String(bar)} onChange={(e) => setBar(Number(e.target.value))}>
            {BAR[unit].map((b) => (
              <option key={b} value={b}>
                {b} {unit}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="num mt-2 text-sm text-ink">
        {total === null
          ? 'Enter the total weight.'
          : load === null
            ? 'That is lighter than the bar.'
            : load.perSide.length === 0
              ? 'Just the bar.'
              : 'Each side: ' + load.perSide.join(' + ')}
      </p>
      {load && load.remainder > 0 && (
        <p className="mt-1 text-xs text-warn">
          {load.remainder} {unit} cannot be made with standard plates; this loads {(total as number) - load.remainder} {unit}.
        </p>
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
  const [menu, setMenu] = useState<number | null>(null);
  const [plates, setPlates] = useState<number | null>(null);

  const previous = useMemo(() => {
    if (!active) return [];
    return active.exercises.map((e) => alignPrevious(e.sets, previousSets(store.workouts, e.name, active.startedAt, active.id)));
  }, [active, store.workouts]);

  const records = useMemo(() => {
    if (!active) return [];
    return active.exercises.map((e) =>
      liveRecords(setsBefore(store.workouts, e.name, active.startedAt, active.id), e.sets, e.mode ?? 'reps'),
    );
  }, [active, store.workouts]);

  if (!active) return <StartScreen />;

  const change = (fn: (a: ActiveWorkout) => ActiveWorkout) => setActive((cur) => (cur ? fn(cur) : cur));
  const done = active.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
  const groups = supersetGroups(active.exercises);
  const equipmentOf = (name: string) => store.library.find((l) => nameKey(l.name) === nameKey(name))?.equipment ?? 'unknown';

  const onFinish = async () => {
    const result = finish(active, new Date());
    if (result.kept === 0) {
      setError('Fill in and tick at least one set before finishing, or discard the workout.');
      return;
    }
    if (
      result.dropped > 0 &&
      !window.confirm(
        result.dropped + (result.dropped === 1 ? ' set is' : ' sets are') + ' empty or not ticked and will be left out. Finish anyway?',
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

  const addWarmups = (i: number, exercise: LoggedExercise) => {
    const firstWork = exercise.sets.find((s) => s.type !== 'warmup');
    const prevWork = previous[i]?.find((s) => s !== undefined && s.type !== 'warmup');
    const workKg = firstWork?.weightKg ?? prevWork?.weightKg ?? null;
    if (workKg === null) {
      setError('Enter the weight of the first working set of ' + exercise.name + ', then add warm-ups.');
      return;
    }
    const bar = equipmentOf(exercise.name) === 'barbell' ? (BAR[unit][0] as number) : 0;
    const ramp = warmupSets(toUnit(workKg, unit), bar, unit);
    if (ramp.length === 0) {
      setError('That weight is too light to need a warm-up ramp.');
      return;
    }
    setError(null);
    change((a) => insertWarmups(a, i, ramp.map((w) => ({ weightKg: fromUnit(w.weight, unit), reps: w.reps }))));
  };

  return (
    <div className={'space-y-4 ' + (rest ? 'pb-24' : 'pb-4')}>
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
          'Editing a saved workout'
        ) : (
          <>
            <Elapsed since={active.startedAt} /> elapsed
          </>
        )}
        {' · '}
        <span className="num">{done}</span> sets done
      </p>

      <details className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
        <summary className="cursor-pointer text-dim">Date, time and notes</summary>
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Started">
              <Input
                type="datetime-local"
                value={toLocalInput(active.startedAt)}
                onChange={(e) => {
                  const iso = fromLocalInput(e.target.value);
                  if (!iso) return;
                  // Moving the start of a saved workout moves its end with it: the session keeps its length.
                  change((a) => {
                    const shift = new Date(iso).getTime() - new Date(a.startedAt).getTime();
                    const end = a.editing?.endedAt ? new Date(new Date(a.editing.endedAt).getTime() + shift).toISOString() : null;
                    return { ...a, startedAt: iso, ...(a.editing ? { editing: { ...a.editing, endedAt: end } } : {}) };
                  });
                }}
              />
            </Field>
            {active.editing && (
              <Field label="Ended" hint="Leave empty if you do not know.">
                <Input
                  type="datetime-local"
                  value={active.editing.endedAt ? toLocalInput(active.editing.endedAt) : ''}
                  min={toLocalInput(active.startedAt)}
                  onChange={(e) => {
                    const iso = e.target.value === '' ? null : fromLocalInput(e.target.value);
                    change((a) => (a.editing ? { ...a, editing: { ...a.editing, endedAt: iso } } : a));
                  }}
                />
              </Field>
            )}
          </div>
          <Field label="Workout notes">
            <Input value={active.notes} onChange={(e) => change((a) => ({ ...a, notes: e.target.value }))} placeholder="How it went" />
          </Field>
        </div>
      </details>

      {error && <Notice tone="danger">{error}</Notice>}

      {active.exercises.map((exercise, i) => {
        const mode = exercise.mode ?? 'reps';
        const group = groups[i] ?? null;
        const isBarbell = equipmentOf(exercise.name) === 'barbell';
        const hits = (records[i] ?? []).flat();
        const nextWeight = exercise.sets.find((s) => !s.done && s.type !== 'warmup')?.weightKg ?? previous[i]?.find((s) => s !== undefined && s.type !== 'warmup')?.weightKg ?? null;
        return (
          <Card key={i} padded={false} rail={group !== null}>
            <div className="flex items-start gap-2 px-3 pt-3">
              <div className="min-w-0 flex-1">
                {group !== null && (
                  <p className="hud-label text-accent-ink">Superset {String.fromCharCode(65 + group)}</p>
                )}
                <h2 className="text-base font-semibold leading-snug text-accent-ink">{exercise.name}</h2>
              </div>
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
                  aria-expanded={menu === i}
                  aria-label={'Options for ' + exercise.name}
                  onClick={() => {
                    setMenu(menu === i ? null : i);
                    setPlates(null);
                  }}
                >
                  Options
                </Button>
              </div>
            </div>

            {menu === i && (
              <div className="mx-3 mt-2 space-y-3 rounded-md border border-line p-3">
                <Field label="Measured in">
                  <SegmentedControl
                    label="Measured in"
                    value={mode}
                    options={[
                      { value: 'reps', label: 'Weight & reps' },
                      { value: 'time', label: 'Time' },
                      { value: 'distance', label: 'Distance' },
                    ]}
                    onChange={(m) => change((a) => setMode(a, i, m))}
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  {i < active.exercises.length - 1 && (
                    <Button size="sm" onClick={() => change((a) => toggleSuperset(a, i))}>
                      {exercise.linkNext ? 'Unlink from next' : 'Superset with next'}
                    </Button>
                  )}
                  {mode === 'reps' && (
                    <Button size="sm" onClick={() => addWarmups(i, exercise)}>
                      Add warm-ups
                    </Button>
                  )}
                  {mode === 'reps' && isBarbell && (
                    <Button size="sm" onClick={() => setPlates(plates === i ? null : i)}>
                      Plates
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (exercise.sets.every((s) => !s.done) || window.confirm('Remove ' + exercise.name + ' and its sets?')) {
                        change((a) => removeExercise(a, i));
                        setMenu(null);
                      }
                    }}
                  >
                    Remove exercise
                  </Button>
                </div>
                {plates === i && <PlatePanel targetKg={nextWeight} unit={unit} />}
              </div>
            )}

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
                <span>{mode === 'distance' ? distanceUnit(unit) : unit}</span>
                <span>{mode === 'reps' ? 'Reps' : 'Time'}</span>
                <span>RPE</span>
                <span aria-hidden>✓</span>
              </div>
              <div className="space-y-1.5">
                {exercise.sets.map((s, j) => {
                  const prev = previous[i]?.[j];
                  const record = records[i]?.[j] ?? [];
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
                      {record.length > 0 ? (
                        <span title={record.map((r) => RECORD_LABEL[r]).join(', ')}>
                          <Badge tone="accent" className="num">
                            PR
                          </Badge>
                        </span>
                      ) : (
                        <span className="num truncate text-xs text-faint">{previousText(prev, unit, mode)}</span>
                      )}
                      {mode === 'distance' ? (
                        <ValueCell
                          label="Distance"
                          value={s.distanceKm == null ? null : toDistance(s.distanceKm, unit)}
                          placeholder={prev?.distanceKm != null ? String(toDistance(prev.distanceKm, unit)) : ''}
                          onChange={(v) => change((a) => updateSet(a, i, j, { distanceKm: v === null ? null : fromDistance(v, unit) }))}
                        />
                      ) : (
                        <ValueCell
                          label="Weight"
                          value={s.weightKg === null ? null : toUnit(s.weightKg, unit)}
                          placeholder={prev && prev.weightKg !== null ? weightText(prev.weightKg, unit) : ''}
                          onChange={(v) => change((a) => updateSet(a, i, j, { weightKg: v === null ? null : fromUnit(v, unit) }))}
                        />
                      )}
                      {mode === 'reps' ? (
                        <ValueCell
                          label="Reps"
                          inputMode="numeric"
                          value={s.reps}
                          placeholder={prev && prev.reps !== null ? String(prev.reps) : ''}
                          onChange={(v) => change((a) => updateSet(a, i, j, { reps: v }))}
                        />
                      ) : (
                        <ValueCell
                          label="Time"
                          inputMode="text"
                          parse={parseDuration}
                          show={clock}
                          value={s.seconds}
                          placeholder={prev && prev.seconds !== null ? clock(prev.seconds) : 'm:ss'}
                          onChange={(v) => change((a) => updateSet(a, i, j, { seconds: v }))}
                        />
                      )}
                      <ValueCell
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
                          // Ticking a set starts the rest; un-ticking one does not. Inside a
                          // superset the rest comes after the LAST exercise of the round.
                          const midSuperset = exercise.linkNext === true && i < active.exercises.length - 1;
                          if (!s.done && !midSuperset && store.profile.restSeconds > 0) {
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
              {hits.length > 0 && (
                <p className="mt-2 text-xs text-accent-ink">
                  New record: {[...new Set(hits)].map((r) => RECORD_LABEL[r]).join(', ')}.
                </p>
              )}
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
        );
      })}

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
            change((a) =>
              addExercise(a, name, previousSets(store.workouts, name, a.startedAt, a.id), modeFor(store.workouts, name)),
            );
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
