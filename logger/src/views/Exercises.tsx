import { useMemo, useState } from 'react';
import { EQUIPMENT, MUSCLES, type Equipment, type Muscle } from '../../../src/model/types';
import { guessMeta } from '../../../src/meta/guessMeta';
import { nameKey } from '../../../src/ingest/sources';
import { Button, Card, Field, Input, Notice, SearchInput, Select } from '../../../src/ui/primitives';
import { useRemembered } from '../../../src/ui/remember';
import { searchLibrary } from '../lib/library';
import { useStore } from '../state/store';
import { ExerciseRow } from './ExercisePicker';

/** The library: what you have trained, what you defined, and the built-in catalogue. */
export function Exercises({ onOpen }: { onOpen: (name: string) => void }) {
  const store = useStore();
  // Remembered while the page is open: back from an exercise, the search is still there.
  const [query, setQuery] = useRemembered('exercises.query', '');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [equipment, setEquipment] = useState<Equipment>('unknown');
  const [muscle, setMuscle] = useState<Muscle>('unknown');
  const [error, setError] = useState<string | null>(null);

  const results = useMemo(() => searchLibrary(store.library, query, 100), [store.library, query]);
  const yours = store.library.filter((e) => e.origin === 'yours').length;
  const customNames = new Set(store.custom.map((c) => nameKey(c.name)));

  const onName = (value: string) => {
    setName(value);
    // Pre-fill from the name ("... (Dumbbell)") until the user picks for themselves.
    const guess = guessMeta(value);
    setEquipment(guess.equipment);
    setMuscle(guess.primaryMuscle);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (store.library.some((x) => x.origin === 'yours' && nameKey(x.name) === nameKey(clean) && x.name !== clean)) {
      setError('You already have an exercise with that name.');
      return;
    }
    try {
      await store.saveExercise({ name: clean, equipment, primaryMuscle: muscle });
      setAdding(false);
      setName('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SearchInput placeholder="Search exercises" value={query} onChange={setQuery} inputClassName="py-2" />
        <Button onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : 'New'}</Button>
      </div>

      {adding && (
        <Card title="New exercise" rail>
          <form onSubmit={(e) => void save(e)} className="space-y-3">
            <Field label="Name" hint='Put the equipment in brackets, as in "Bench Press (Barbell)", and StrongInsight reads it too.'>
              <Input required value={name} onChange={(e) => onName(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Equipment">
                <Select value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment)}>
                  {EQUIPMENT.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Main muscle">
                <Select value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle)}>
                  {MUSCLES.map((x) => (
                    <option key={x} value={x}>
                      {x.replace('-', ' ')}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            <Button type="submit" variant="primary">
              Save exercise
            </Button>
          </form>
        </Card>
      )}

      <p className="hud-label px-1">
        {yours} yours · {store.library.length - yours} in the catalogue
      </p>
      <Card padded={false}>
        <div className="divide-y divide-line">
          {results.map((e) => (
            <div key={e.origin + e.name} className="flex items-center">
              <div className="min-w-0 flex-1">
                <ExerciseRow entry={e} onPick={() => onOpen(e.name)} />
              </div>
              {e.uses === 0 && customNames.has(nameKey(e.name)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mr-2"
                  onClick={() => void store.deleteExercise(e.name).catch(() => undefined)}
                >
                  Delete
                </Button>
              )}
            </div>
          ))}
          {results.length === 0 && <p className="px-3 py-6 text-sm text-dim">No exercise matches that.</p>}
        </div>
      </Card>
      {results.length === 100 && <p className="px-1 text-xs text-faint">Showing the first 100. Search to narrow it down.</p>}
    </div>
  );
}
