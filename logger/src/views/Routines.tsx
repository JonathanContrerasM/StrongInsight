import { useState } from 'react';
import { Button, Card, Field, Input, Notice } from '../../../src/ui/primitives';
import type { Routine } from '../model';
import { startFromRoutine } from '../lib/active';
import { newId } from '../lib/ids';
import { useStore } from '../state/store';
import { ExercisePicker } from './ExercisePicker';

/**
 * Create or change a routine: a name, exercises in order, and how many sets of
 * each. No weights are asked for -- the logging screen fills those from the last
 * time each lift was done.
 */
function RoutineEditor({ initial, onClose }: { initial: Routine | null; onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState(initial?.name ?? '');
  const [exercises, setExercises] = useState<Routine['exercises']>(initial?.exercises ?? []);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setCount = (i: number, count: number) =>
    setExercises((list) =>
      list.map((e, j) => {
        if (j !== i) return e;
        const n = Math.max(1, Math.min(12, count));
        // Shrinking drops from the end; growing repeats the last set's type.
        const sets = e.sets.slice(0, n);
        while (sets.length < n) sets.push(sets[sets.length - 1] === 'warmup' ? 'normal' : (sets[sets.length - 1] ?? 'normal'));
        return { ...e, sets };
      }),
    );
  const move = (i: number, by: -1 | 1) =>
    setExercises((list) => {
      const to = i + by;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(i, 1);
      next.splice(to, 0, item as Routine['exercises'][number]);
      return next;
    });

  const save = async () => {
    if (!name.trim()) return setError('Give the routine a name.');
    if (exercises.length === 0) return setError('Add at least one exercise.');
    setBusy(true);
    setError(null);
    try {
      await store.saveRoutine({ id: initial?.id ?? newId(), name: name.trim(), exercises, updatedAt: new Date().toISOString() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-canvas" role="dialog" aria-label="Routine">
      <div className="border-b border-line px-3 py-3">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
          <h2 className="flex-1 text-base font-semibold text-ink">{initial ? 'Edit routine' : 'New routine'}</h2>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl space-y-3 px-4 py-4">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Push day, Legs A, ..." />
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
          {exercises.map((e, i) => (
            <Card key={i} padded={false}>
              <div className="flex items-center gap-2 px-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{e.name}</span>
                <Button variant="ghost" size="sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </Button>
                <Button variant="ghost" size="sm" aria-label="Move down" disabled={i === exercises.length - 1} onClick={() => move(i, 1)}>
                  ↓
                </Button>
              </div>
              <div className="flex items-center gap-2 border-t border-line px-3 py-2">
                <Button size="sm" aria-label={'One set fewer of ' + e.name} onClick={() => setCount(i, e.sets.length - 1)}>
                  −
                </Button>
                <span className="num w-14 text-center text-sm text-ink">
                  {e.sets.length} {e.sets.length === 1 ? 'set' : 'sets'}
                </span>
                <Button size="sm" aria-label={'One set more of ' + e.name} onClick={() => setCount(i, e.sets.length + 1)}>
                  +
                </Button>
                <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setExercises((l) => l.filter((_, j) => j !== i))}>
                  Remove
                </Button>
              </div>
            </Card>
          ))}
          <Button className="w-full border-dashed py-2.5" onClick={() => setPicking(true)}>
            + Add exercise
          </Button>
        </div>
      </div>
      {picking && (
        <ExercisePicker
          onClose={() => setPicking(false)}
          onPick={(picked) => {
            setExercises((l) => [...l, { name: picked, notes: '', sets: ['normal', 'normal', 'normal'] }]);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** The routines on the start screen: tap one to begin it. */
export function RoutineList() {
  const store = useStore();
  const [editing, setEditing] = useState<Routine | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (r: Routine) => {
    if (!window.confirm('Delete the routine "' + r.name + '"? Workouts you logged with it are kept.')) return;
    try {
      await store.deleteRoutine(r.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="hud-label">Routines</h2>
        <Button size="sm" onClick={() => setEditing('new')}>
          New routine
        </Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {store.routines.length === 0 && (
        <p className="px-1 text-sm text-dim">
          A routine is a session you repeat. Build one here, or open a past workout in History and
          save it as a routine.
        </p>
      )}
      {store.routines.map((r) => (
        <Card key={r.id}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-semibold text-ink">{r.name}</h3>
              <p className="mt-0.5 line-clamp-2 text-sm text-dim">{r.exercises.map((e) => e.name).join(', ')}</p>
            </div>
            <Button variant="primary" onClick={() => store.setActive(startFromRoutine(newId(), new Date(), r))}>
              Start
            </Button>
          </div>
          <div className="mt-2 flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>
              Edit
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void remove(r)}>
              Delete
            </Button>
          </div>
        </Card>
      ))}
      {editing && <RoutineEditor initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
