import { useMemo } from 'react';
import { useWorkoutData } from '../store/useWorkoutData';
import { summariseAll } from '../derive';
import { formatDate, formatLoad, formatLoadSplit, formatVolume, formatWeight } from '../format';
import { Badge, Checkbox, EmptyState, Field, SearchInput, SectionLabel } from '../ui/primitives';
import { useRemembered } from '../ui/remember';
import { Td, Th } from '../ui/table';

type SortKey = 'sets' | 'name' | 'volume' | 'last' | 'e1rm';

/** The sanity-check surface: every exercise, its metadata, and what it derives to. */
export function ExerciseList({ onSelectExercise }: { onSelectExercise?: (name: string) => void }) {
  const data = useWorkoutData();
  // Remembered while the page is open: opening an exercise and coming back
  // finds the list as it was left, not reset to all of it.
  const [sort, setSort] = useRemembered<SortKey>('exercises.sort', 'sets');
  const [filter, setFilter] = useRemembered('exercises.filter', '');
  const [onlyUnconfirmed, setOnlyUnconfirmed] = useRemembered('exercises.unconfirmed', false);

  const summaries = useMemo(() => summariseAll(data.scopedSets), [data.scopedSets]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const out = summaries.filter((s) => {
      if (q && !s.name.toLowerCase().includes(q)) return false;
      if (onlyUnconfirmed && data.meta[s.name]?.confirmed === true) return false;
      return true;
    });
    out.sort((a, b) => {
      switch (sort) {
        case 'name':
          return a.name.localeCompare(b.name);
        case 'volume':
          return b.volume.volumeKg - a.volume.volumeKg;
        case 'last':
          return (b.lastDate?.getTime() ?? 0) - (a.lastDate?.getTime() ?? 0);
        case 'e1rm':
          return (b.bestE1rmKg ?? 0) - (a.bestE1rmKg ?? 0);
        default:
          return b.counts.total - a.counts.total;
      }
    });
    return out;
  }, [summaries, filter, onlyUnconfirmed, sort, data.meta]);

  /** Scales the inline volume bars. Recomputed per filter so the bars stay readable. */
  const maxVolume = useMemo(
    () => rows.reduce((m, s) => Math.max(m, s.volume.volumeKg), 0),
    [rows],
  );

  if (data.current === null) {
    return <EmptyState title="Nothing imported yet">Import a CSV first.</EmptyState>;
  }

  const unit = data.settings.displayUnit;

  return (
    <div className="space-y-4">
      <SectionLabel>Exercises</SectionLabel>

      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface p-3">
        <Field label="Filter" className="w-56">
          <SearchInput value={filter} onChange={setFilter} placeholder="exercise name" />
        </Field>
        <Checkbox
          label="only unconfirmed"
          className="pb-2"
          checked={onlyUnconfirmed}
          onChange={(e) => setOnlyUnconfirmed(e.target.checked)}
        />
        <p className="ml-auto pb-2 text-xs text-dim">
          <span className="num text-ink">{rows.length}</span> of{' '}
          <span className="num text-ink">{summaries.length}</span> exercises
          {onSelectExercise && (
            <span className="text-faint"> &mdash; click a row for its full history</span>
          )}
        </p>
      </div>

      {/* The height cap is what makes the sticky header below work at all:
          `overflow-x` forces `overflow-y` to compute to `auto`, so this div is
          already the header's scroll container. Unbounded it never scrolls, and
          a viewport-relative offset just shoved the header into the first rows. */}
      <div className="overflow-auto rounded-lg border border-line bg-surface md:max-h-[calc(100vh-13rem)]">
        <table className="table-pin w-full min-w-[64rem] border-collapse text-left text-sm">
          {/* Sortable headers replace the old sort dropdown: the sort belongs on
              the column it sorts, not in a control three feet away from it. */}
          {/* Sticky only from md up: below that the table has no height cap, so
              there is nothing to scroll it against. `top-0` is the top of the
              scroll box above, not of the viewport. */}
          <thead className="z-10 bg-sunken md:sticky md:top-0">
            <tr>
              <Th sortKey="name" sort={sort} onSort={setSort}>
                Exercise
              </Th>
              <Th>Equipment</Th>
              <Th>Load type</Th>
              <Th>Primary</Th>
              <Th>Pattern</Th>
              <Th sortKey="sets" sort={sort} onSort={setSort} align="right">
                Sets
              </Th>
              <Th sortKey="volume" sort={sort} onSort={setSort} align="right">
                Volume
              </Th>
              <Th sortKey="e1rm" sort={sort} onSort={setSort} align="right">
                Best e1RM
              </Th>
              <Th align="right">Heaviest</Th>
              <Th sortKey="last" sort={sort} onSort={setSort}>
                Range
              </Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((s) => {
              const m = data.meta[s.name];
              const confirmed = m?.confirmed === true;
              const excluded = s.volume.excludedSets;
              const pct = maxVolume > 0 ? (s.volume.volumeKg / maxVolume) * 100 : 0;
              return (
                <tr
                  key={s.name}
                  // The whole row is the target, and it reacts on hover: the name
                  // alone looked like static text, so the detail view went unnoticed.
                  onClick={() => onSelectExercise?.(s.name)}
                  className={
                    'group transition-colors ' +
                    (onSelectExercise ? 'cursor-pointer hover:bg-sunken ' : '')
                  }
                >
                  <td
                    className={
                      // An amber row tint does not survive a near-black surface;
                      // a warn-coloured leading rule does, in both themes.
                      'border-l-2 py-2 pl-3 pr-3 ' +
                      (confirmed ? 'border-l-transparent' : 'border-l-warn')
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink group-hover:text-accent-ink">
                        {s.name}
                      </span>
                      {!confirmed && (
                        <Badge tone="warn" dot title="Metadata is an unconfirmed guess">
                          unverified
                        </Badge>
                      )}
                      {m?.aliasOf && <span className="text-xs text-faint">&rarr; {m.aliasOf}</span>}
                    </div>
                  </td>
                  <Td muted>{m?.equipment ?? '-'}</Td>
                  <Td muted>{m?.loadType ?? '-'}</Td>
                  <Td muted>{m?.primaryMuscle ?? '-'}</Td>
                  <Td muted>{m?.pattern ?? '-'}</Td>
                  <Td align="right" mono>
                    {s.counts.total}
                    {s.counts.warmup > 0 && (
                      <span className="text-faint"> +{s.counts.warmup}w</span>
                    )}
                  </Td>
                  <td className="px-3 py-2 text-right">
                    <div className="num text-ink">
                      {s.volume.volumeKg > 0 ? formatVolume(s.volume.volumeKg, unit) : '-'}
                      {excluded > 0 && (
                        <span
                          className="ml-1 text-xs text-warn"
                          title={
                            excluded +
                            ' set(s) excluded: ' +
                            s.volume.excludedUnloaded +
                            ' unloaded, ' +
                            s.volume.excludedNoLoad +
                            ' no resolvable load, ' +
                            s.volume.excludedNoReps +
                            ' no reps'
                          }
                        >
                          ({excluded} excl.)
                        </span>
                      )}
                    </div>
                    {/* The table doubles as a bar chart of relative volume. */}
                    {pct > 0 && (
                      <div className="mt-1 ml-auto h-0.5 w-20 overflow-hidden rounded-full bg-sunken">
                        <span
                          className="block h-full rounded-full bg-accent opacity-70"
                          style={{ width: Math.max(2, pct) + '%' }}
                        />
                      </div>
                    )}
                  </td>
                  <Td align="right" mono>
                    {formatWeight(s.bestE1rmKg, unit, 0)}
                  </Td>
                  <td className="num px-3 py-2 text-right text-ink">
                    {formatWeight(s.heaviestKg, unit, 0)}
                    {s.heaviestParts && (
                      <span
                        className="ml-1 text-xs text-faint"
                        title={formatLoad(s.heaviestParts, s.heaviestKg, unit, 1)}
                      >
                        {formatLoadSplit(s.heaviestParts, unit, 0)}
                      </span>
                    )}
                  </td>
                  <Td mono muted>
                    {formatDate(s.firstDate)} - {formatDate(s.lastDate)}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
