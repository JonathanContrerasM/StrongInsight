import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWorkoutData, type ImportOptions } from '../store/useWorkoutData';
import { NeedsMappingError, type HeaderPeek } from '../ingest/parseGenericCsv';
import { ColumnMapper, SOURCE_LABEL } from './ColumnMapper';
import { formatDate, formatDuration } from '../format';
import { isBodyweightRelative } from '../model/effectiveLoad';
import { Badge, Button, Card, Field, Input, Notice, SectionLabel, Tile, type Tone } from '../ui/primitives';
import { CsvDropzone } from '../ui/CsvDropzone';
import { BodyweightEditor } from './BodyweightEditor';

export function Import() {
  const data = useWorkoutData();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** A file that is neither Strong's nor Hevy's, waiting for its columns to be named. */
  const [pending, setPending] = useState<{
    text: string;
    filename: string;
    peek: HeaderPeek;
    mode: 'replace' | 'add';
  } | null>(null);
  const addRef = useRef<HTMLInputElement>(null);

  const runImport = useCallback(
    async (text: string, filename: string, opts: ImportOptions) => {
      setError(null);
      setBusy(true);
      try {
        await data.importCsv(text, filename, opts);
        setPending(null);
      } catch (err) {
        if (err instanceof NeedsMappingError && !opts.mapping) {
          setPending({ text, filename, peek: err.peek, mode: opts.mode ?? 'replace' });
        } else {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setBusy(false);
      }
    },
    [data],
  );

  const handleFile = useCallback(
    async (file: File, mode: 'replace' | 'add' = 'replace') => {
      setPending(null);
      await runImport(await file.text(), file.name, { mode });
    },
    [runImport],
  );

  const mapper = pending && (
    <ColumnMapper
      filename={pending.filename}
      peek={pending.peek}
      unit={data.settings.inputUnit}
      busy={busy}
      onCancel={() => setPending(null)}
      onConfirm={(mapping) => void runImport(pending.text, pending.filename, { mode: pending.mode, mapping })}
    />
  );

  const r = data.report;
  const hasImport = data.current !== null;

  /**
   * What the bodyweight history is FOR, in this export's own numbers. "Add your
   * bodyweight" is a chore; "1,233 sets of Pull Up are counted at an assumed
   * 80 kg" is a reason.
   */
  const needsBodyweight = useMemo(() => {
    let sets = 0;
    const names = new Set<string>();
    for (const s of data.sets) {
      if (!isBodyweightRelative(s.loadType)) continue;
      sets++;
      names.add(s.canonicalName);
    }
    return { sets, names: [...names].sort() };
  }, [data.sets]);
  const blocked = data.sets.filter((s) => s.effectiveLoadKg === null && !s.isUnloaded).length;
  const unconfirmedSets = data.sets.filter((s) => !s.metaConfirmed).length;

  const dropzone = (
    <CsvDropzone
      onFile={(f) => void handleFile(f)}
      busy={busy}
      compact={hasImport}
      title="Drop your Strong or Hevy export here"
      busyTitle="Reading your export..."
      subtitle={
        hasImport
          ? 'or click to choose a file · this replaces your main export, and the previous one is archived'
          : 'or click to choose a file · any other one-row-per-set CSV works too, you just say which column is which'
      }
    />
  );

  // --- the landing, before anything has been imported -------------------------
  if (!hasImport && !data.parseError) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="pb-8 pt-6 text-center sm:pt-12">
          <Badge tone="accent" dot className="mb-5">
            Nothing leaves this browser
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Every set you&rsquo;ve logged,
            <br />
            <span className="text-accent-ink">read properly.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-dim">
            StrongInsight turns a Strong or Hevy export into the analysis the app itself never
            shows you &mdash; real volume with bodyweight counted, split detection, balance, and how your
            training actually changed over time.
          </p>
        </div>

        {dropzone}

        {mapper && <div className="mt-4">{mapper}</div>}

        {error && (
          <div className="mt-4">
            <Notice tone="danger" title="Import failed">
              <p className="whitespace-pre-wrap">{error}</p>
            </Notice>
          </div>
        )}

        {/*
          * The three-step walkthrough that used to sit here now lives on the
          * landing page at `/`, along with everything else that explains the
          * app. Two copies of that copy is one copy too many -- this view is the
          * empty state, not the pitch.
          */}
        <p className="mt-8 text-center text-xs text-faint">
          No export handy? The repository ships a synthetic one at{' '}
          <code className="num rounded bg-sunken px-1 py-0.5 text-ink">
            fixtures/sample_workouts.csv
          </code>
          .
        </p>

        <p className="mt-3 text-center text-xs text-faint">
          New here?{' '}
          <a className="text-dim underline underline-offset-2 hover:text-ink" href="/">
            Read the overview
          </a>{' '}
          &mdash; what it does, and what it refuses to do.
        </p>
      </div>
    );
  }

  // --- the ingest report, once something is loaded -----------------------------
  return (
    <div className="space-y-6">
      {dropzone}

      {mapper}

      {error && (
        <Notice tone="danger" title="Import failed">
          <p className="whitespace-pre-wrap">{error}</p>
        </Notice>
      )}

      {hasImport && !data.parseError && (
        <Card
          title="What this history is built from"
          subtitle="Add a second export -- another app, or an older file -- and it is merged in. A session both files describe is counted once, and names that differ only by capitals or spacing are treated as one exercise."
          actions={
            <>
              <input
                ref={addRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file, 'add');
                  e.target.value = '';
                }}
              />
              <Button size="sm" onClick={() => addRef.current?.click()} disabled={busy}>
                Add another export
              </Button>
            </>
          }
        >
          <ul className="divide-y divide-line">
            {r.sources.map((src, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <Badge tone={i === 0 ? 'accent' : 'neutral'}>{SOURCE_LABEL[src.source]}</Badge>
                <span className="font-medium text-ink">{src.filename}</span>
                <span className="num text-dim">
                  {src.workouts.toLocaleString()} workouts &middot; {src.sets.toLocaleString()} sets
                  {src.dateRange &&
                    ' · ' + formatDate(src.dateRange.from) + ' → ' + formatDate(src.dateRange.to)}
                </span>
                {src.duplicateWorkouts > 0 && (
                  <span className="text-xs text-faint">
                    {src.duplicateWorkouts.toLocaleString()} already in an earlier file, skipped
                  </span>
                )}
                {src.renamedExercises > 0 && (
                  <span className="text-xs text-faint">
                    {src.renamedExercises} {src.renamedExercises === 1 ? 'name' : 'names'} matched to
                    an earlier spelling
                  </span>
                )}
                {i > 0 && (
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => data.removeExtra(i - 1)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {data.parseError && (
        <Notice tone="danger" title="The stored import could not be parsed">
          <p className="whitespace-pre-wrap">{data.parseError}</p>
        </Notice>
      )}

      {/*
        * Bodyweight sits with the export it resolves against, the way the Compare
        * tab already pairs the other person's file with theirs. It used to live
        * in Settings, where a first-time user never saw that every pull up was
        * being counted at an assumed 80 kg. Above the report, because it is the
        * one action a new import asks for; the report is detail.
        */}
      {hasImport && !data.parseError && (
        <div className="space-y-4">
          <SectionLabel>Bodyweight</SectionLabel>
          <Card
            title="Your bodyweight"
            subtitle="Bodyweight movements are logged at zero load, so without a recorded bodyweight every pull up, dip and push up computes to zero volume. Values are interpolated linearly between entries and clamped outside the recorded range."
          >
            {data.bodyweight.length === 0 &&
              (needsBodyweight.sets > 0 ? (
                <Notice tone="warn" title="No bodyweight recorded yet.">
                  <p>
                    <span className="num text-ink">{needsBodyweight.sets.toLocaleString()}</span>{' '}
                    sets across {needsBodyweight.names.length} bodyweight{' '}
                    {needsBodyweight.names.length === 1 ? 'exercise' : 'exercises'} (
                    {needsBodyweight.names.slice(0, 4).join(', ')}
                    {needsBodyweight.names.length > 4 ? ', …' : ''}) are counted at an assumed{' '}
                    <strong>{data.settings.defaultBodyweightKg} kg</strong>. Import Strong&rsquo;s
                    measurements export or add one entry below to make those loads real.
                  </p>
                  <div className="mt-2 w-40">
                    <Field label="Assumed bodyweight (kg)">
                      <Input
                        type="number"
                        value={data.settings.defaultBodyweightKg}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) data.updateSettings({ defaultBodyweightKg: v });
                        }}
                      />
                    </Field>
                  </div>
                </Notice>
              ) : (
                <p className="text-xs text-dim">
                  Nothing in this export needs a bodyweight yet. Tag an exercise as bodyweight in
                  the tray and it will.
                </p>
              ))}
            <div className={data.bodyweight.length === 0 ? 'mt-4' : ''}>
              <BodyweightEditor
                entries={data.bodyweight}
                onChange={data.setBodyweight}
                span={r.dateRange}
                unit={data.settings.inputUnit}
              />
            </div>
          </Card>

          <SectionLabel>Import report</SectionLabel>

          <Card rail>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-semibold text-ink">{data.current?.filename}</span>
              <span className="text-faint">&middot;</span>
              <span className="text-dim">
                imported {formatDate(new Date(data.current?.importedAt ?? 0))}
              </span>
              <span className="text-faint">&middot;</span>
              <span className="text-dim">
                delimiter{' '}
                <code className="num rounded bg-sunken px-1 text-ink">
                  {r.delimiter === '\t' ? 'tab' : r.delimiter}
                </code>
              </span>
              {!r.delimiterConfident && <Badge tone="warn">low confidence</Badge>}
              <span className="text-faint">&middot;</span>
              <span className="text-dim">
                weight read as <span className="font-medium text-ink">{r.unit}</span>{' '}
                <span className="text-faint">
                  ({r.unitSource === 'header' ? 'from header' : 'from settings'})
                </span>
              </span>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            <Tile label="Rows read" value={r.rowsRead.toLocaleString()} />
            <Tile label="Sets parsed" value={r.setsParsed.toLocaleString()} />
            <Tile label="Working sets" value={r.workingSets.toLocaleString()} />
            <Tile label="Warm-ups" value={r.warmupSets.toLocaleString()} />
            <Tile label="Drop sets" value={r.dropSets.toLocaleString()} />
            {r.failureSets > 0 ? (
              <Tile label="Sets to failure" value={r.failureSets.toLocaleString()} />
            ) : (
              <Tile label="Rest rows collapsed" value={r.restRowsCollapsed.toLocaleString()} />
            )}
            <Tile label="Workouts" value={r.workoutCount.toLocaleString()} />
            <Tile label="Distinct exercises" value={r.exerciseNames.length.toLocaleString()} />
            <Tile
              label="Unknown tokens"
              value={r.unknownTokens.length}
              tone={tone(r.unknownTokens.length > 0, 'danger')}
            />
            <Tile
              label="Sets blocked from volume"
              value={blocked.toLocaleString()}
              tone={tone(blocked > 0, 'warn')}
            />
            <Tile
              label="Sets with unconfirmed tags"
              value={unconfirmedSets.toLocaleString()}
              tone={tone(unconfirmedSets > 0, 'warn')}
            />
            <Tile
              label="Date range"
              value={
                r.dateRange ? formatDate(r.dateRange.from) + ' - ' + formatDate(r.dateRange.to) : '-'
              }
              size="sm"
              className="flex flex-col justify-center"
            />
          </div>

          {r.unknownTokens.length > 0 && (
            <Notice
              tone="danger"
              title={
                r.unknownTokens.length +
                ' row(s) had a set-order or set-type value we do not recognise. They were NOT imported.'
              }
            >
              <div className="mt-2 overflow-x-auto rounded-md border border-danger-line">
                <table className="w-full text-left text-xs">
                  <thead className="bg-danger-bg">
                    <tr className="hud-label">
                      <th className="px-2 py-1.5 font-medium">Line</th>
                      <th className="px-2 py-1.5 font-medium">Value</th>
                      <th className="px-2 py-1.5 font-medium">Exercise</th>
                    </tr>
                  </thead>
                  <tbody className="num">
                    {r.unknownTokens.slice(0, 50).map((t, i) => (
                      <tr key={i} className="border-t border-danger-line">
                        <td className="px-2 py-1">{t.line}</td>
                        <td className="px-2 py-1">
                          <code className="rounded bg-surface px-1">{t.raw}</code>
                        </td>
                        <td className="px-2 py-1 font-sans">{t.exerciseName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Notice>
          )}

          <Disclosure summary="Parser details and anomalies">
            <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              <Row label="Rest rows seen" value={r.restRowsSeen} />
              <Row label="Rest rows collapsed onto a set" value={r.restRowsCollapsed} />
              <Row
                label="Rest rows with no preceding set (dropped)"
                value={r.orphanRestRows}
                warn={r.orphanRestRows > 0}
              />
              <Row
                label="Rest rows overwriting an earlier value"
                value={r.duplicateRestRows}
                warn={r.duplicateRestRows > 0}
              />
              <Row
                label="Rest rows with no usable duration"
                value={r.malformedRestRows}
                warn={r.malformedRestRows > 0}
              />
              <Row label="Isometric sets (seconds logged)" value={r.isometricSets} />
              <Row
                label="Sets with load but zero reps"
                value={r.zeroRepSets}
                warn={r.zeroRepSets > 0}
              />
              <Row label="Rows with a distance value" value={r.distanceRows} />
              <Row
                label="Rows with no exercise or nothing logged (skipped)"
                value={r.rowsSkipped}
                warn={r.rowsSkipped > 0}
              />
              <Row
                label="Date parse failures"
                value={r.dateParseFailures}
                warn={r.dateParseFailures > 0}
              />
              <Row
                label="Headers not recognised"
                value={r.headersUnrecognised.length}
                warn={r.headersUnrecognised.length > 0}
              />
            </dl>

            {r.trimmedNames.length > 0 && (
              <div className="mt-4">
                <Notice tone="warn" title="Exercise names with stray whitespace (trimmed):">
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {r.trimmedNames.map((n) => (
                      <li key={n}>
                        <code className="num rounded bg-surface px-1 py-0.5 text-ink">[{n}]</code>
                      </li>
                    ))}
                  </ul>
                </Notice>
              </div>
            )}

            {r.nameCollisions.length > 0 && (
              <div className="mt-3">
                <Notice
                  tone="danger"
                  title="Trimming merged two different raw names into one. Check these:"
                >
                  <ul className="mt-1 list-inside list-disc">
                    {r.nameCollisions.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </Notice>
              </div>
            )}

            {r.distanceRows > 0 && (
              <p className="mt-3 rounded-md bg-sunken p-2.5 text-xs leading-relaxed text-dim">
                Distance values are stored raw and excluded from every metric: Strong does not
                record which unit they are in, and this export&apos;s running distances look like
                kilometres despite the metric setting claiming metres.
              </p>
            )}
          </Disclosure>

          {data.workouts.length > 0 && (
            <Disclosure summary="Most recent workouts">
              <ul className="divide-y divide-line">
                {[...data.workouts]
                  .sort((a, b) => b.date.getTime() - a.date.getTime())
                  .slice(0, 10)
                  .map((w) => (
                    <li key={w.id} className="flex justify-between gap-4 py-1.5 text-sm">
                      <span className="text-ink">
                        <span className="num text-dim">{formatDate(w.date)}</span> &middot; {w.name}
                      </span>
                      <span className="num shrink-0 text-dim">
                        {w.setIds.length} sets &middot; {formatDuration(w.durationSec)}
                      </span>
                    </li>
                  ))}
              </ul>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}

function tone(active: boolean, t: Tone): Tone {
  return active ? t : 'good';
}

function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group overflow-hidden rounded-lg border border-line bg-surface">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium text-ink marker:content-['']">
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          className="text-faint transition-transform group-open:rotate-90"
        >
          <path d="M4.5 2.5 8 6l-3.5 3.5" />
        </svg>
        {summary}
      </summary>
      <div className="border-t border-line p-4 text-sm">{children}</div>
    </details>
  );
}

function Row({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-1">
      <dt className="text-dim">{label}</dt>
      <dd className={'num ' + (warn ? 'font-semibold text-warn' : 'text-ink')}>
        {value.toLocaleString()}
      </dd>
    </div>
  );
}
