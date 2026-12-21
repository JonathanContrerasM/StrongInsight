import { useMemo, useState } from 'react';
import { guessMeta } from '../../../src/meta/guessMeta';
import { nameKey } from '../../../src/ingest/sources';
import { Badge, Button, Input } from '../../../src/ui/primitives';
import { searchLibrary, type LibraryEntry } from '../lib/library';
import { useStore } from '../state/store';

/** One library row. Shared by the picker and the Exercises tab so they read alike. */
export function ExerciseRow({ entry, onPick }: { entry: LibraryEntry; onPick?: () => void }) {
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
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-3 py-2.5 text-left';
  return onPick ? (
    <button type="button" onClick={onPick} className={cls + ' transition-colors hover:bg-sunken'}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Full-screen exercise search. Yours first (most used on top), the catalogue
 * under it, and a "create" row whenever the typed name matches nothing exactly.
 */
export function ExercisePicker({ onPick, onClose }: { onPick: (name: string) => void; onClose: () => void }) {
  const store = useStore();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchLibrary(store.library, query, 80), [store.library, query]);
  const typed = query.trim().replace(/\s+/g, ' ');
  const exact = typed !== '' && store.library.some((e) => nameKey(e.name) === nameKey(typed));

  const create = async () => {
    const guess = guessMeta(typed);
    // Saved so the name survives even if the workout it is first used in is discarded.
    await store
      .saveExercise({ name: typed, equipment: guess.equipment, primaryMuscle: guess.primaryMuscle })
      .catch(() => undefined);
    onPick(typed);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-canvas" role="dialog" aria-label="Add exercise">
      <div className="border-b border-line px-3 py-3">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
          <Input
            autoFocus
            placeholder="Search exercises"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="py-2"
          />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl divide-y divide-line">
          {typed !== '' && !exact && (
            <button
              type="button"
              onClick={() => void create()}
              className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm text-accent-ink hover:bg-sunken"
            >
              <span className="font-semibold">+ Create</span>
              <span className="truncate">&ldquo;{typed}&rdquo;</span>
            </button>
          )}
          {results.map((e) => (
            <ExerciseRow key={e.origin + e.name} entry={e} onPick={() => onPick(e.name)} />
          ))}
          {results.length === 0 && typed === '' && (
            <p className="px-3 py-6 text-sm text-dim">Nothing in the library yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
