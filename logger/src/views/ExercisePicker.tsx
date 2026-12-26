import { useMemo, useState } from 'react';
import { guessMeta } from '../../../src/meta/guessMeta';
import { nameKey } from '../../../src/ingest/sources';
import { Badge, Button, SearchInput } from '../../../src/ui/primitives';
import { searchLibrary, type LibraryEntry } from '../lib/library';
import { useStore } from '../state/store';

/** One library row. Shared by the picker and the Exercises tab so they read alike. */
export function ExerciseRow({ entry, onPick, selected }: { entry: LibraryEntry; onPick?: () => void; selected?: boolean }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{entry.name}</span>
        <span className="block truncate text-xs text-faint">
          {entry.primaryMuscle === 'unknown' ? 'muscle not set' : entry.primaryMuscle.replace('-', ' ')}
          {entry.equipment !== 'unknown' && entry.equipment !== 'other' ? ' · ' + entry.equipment : ''}
        </span>
      </span>
      {entry.uses > 0 && (
        <Badge tone="accent" className="num shrink-0">
          {entry.uses}×
        </Badge>
      )}
      {selected !== undefined && (
        <span
          aria-hidden
          className={
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ' +
            (selected ? 'border-accent bg-accent text-accent-on' : 'border-line-strong text-transparent')
          }
        >
          ✓
        </span>
      )}
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-3 py-2.5 text-left';
  return onPick ? (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      className={cls + ' transition-colors ' + (selected ? 'bg-accent-bg' : 'hover:bg-sunken')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Full-screen exercise search. Yours first (most used on top), the catalogue
 * under it, and a "create" row whenever the typed name matches nothing exactly.
 *
 * Tapping ticks; "Add" hands over everything ticked, in the order it was
 * tapped. Ticking clears the search so the next name can be typed straight away,
 * and the chips under the search box keep what is ticked in sight.
 */
export function ExercisePicker({ onAdd, onClose }: { onAdd: (names: string[]) => void; onClose: () => void }) {
  const store = useStore();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const results = useMemo(() => searchLibrary(store.library, query, 80), [store.library, query]);
  const typed = query.trim().replace(/\s+/g, ' ');
  const exact = typed !== '' && store.library.some((e) => nameKey(e.name) === nameKey(typed));
  const pickedKeys = new Set(picked.map(nameKey));

  const toggle = (name: string) => {
    setPicked((list) => {
      const without = list.filter((n) => nameKey(n) !== nameKey(name));
      return without.length < list.length ? without : [...list, name];
    });
    setQuery('');
  };

  const create = () => {
    const guess = guessMeta(typed);
    // Saved so the name survives even if the workout it is first used in is discarded.
    void store
      .saveExercise({ name: typed, equipment: guess.equipment, primaryMuscle: guess.primaryMuscle })
      .catch(() => undefined);
    toggle(typed);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-canvas" role="dialog" aria-label="Add exercises">
      <div className="border-b border-line px-3 py-3">
        <div className="mx-auto w-full max-w-2xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <h2 className="text-sm font-semibold text-ink">Add exercises</h2>
            <Button variant="primary" disabled={picked.length === 0} onClick={() => onAdd(picked)}>
              {picked.length === 0 ? 'Add' : 'Add (' + picked.length + ')'}
            </Button>
          </div>
          <SearchInput autoFocus placeholder="Search exercises" value={query} onChange={setQuery} inputClassName="py-2" />
          {picked.length > 0 && (
            <ul aria-label="Selected" className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {picked.map((name) => (
                <li key={name} className="shrink-0">
                  <button
                    type="button"
                    aria-label={'Unselect ' + name}
                    onClick={() => toggle(name)}
                    className="rounded-full bg-accent-bg px-2.5 py-1 text-xs font-medium text-accent-ink"
                  >
                    {name} ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {/* Tapping a row keeps the focus in the search box, so typing the next name needs no extra tap. */}
        <div className="mx-auto w-full max-w-2xl divide-y divide-line" onMouseDown={(e) => e.preventDefault()}>
          {typed !== '' && !exact && !pickedKeys.has(nameKey(typed)) && (
            <button
              type="button"
              onClick={create}
              className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm text-accent-ink hover:bg-sunken"
            >
              <span className="font-semibold">+ Create</span>
              <span className="truncate">&ldquo;{typed}&rdquo;</span>
            </button>
          )}
          {results.map((e) => (
            <ExerciseRow key={e.origin + e.name} entry={e} selected={pickedKeys.has(nameKey(e.name))} onPick={() => toggle(e.name)} />
          ))}
          {results.length === 0 && typed === '' && (
            <p className="px-3 py-6 text-sm text-dim">Nothing in the library yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
