import { useEffect, useState } from 'react';
import { backend } from '../backend';
import type { GenericMapping, WeightUnit } from '../../../src/model/types';
import { NeedsMappingError, type HeaderPeek } from '../../../src/ingest/parseGenericCsv';
import { parseWorkoutCsv } from '../../../src/ingest/sources';
import { CsvDropzone } from '../../../src/ui/CsvDropzone';
import { Button, Card, Field, Input, Notice, SegmentedControl } from '../../../src/ui/primitives';
import { ColumnMapper } from '../../../src/views/ColumnMapper';
import { workoutsFromParse } from '../lib/convert';
import { useStore } from '../state/store';

type Pending = { text: string; filename: string; peek: HeaderPeek };
type Outcome = { filename: string; workouts: number; sets: number; replaced: number; from: Date | null; to: Date | null };

/**
 * Bring an existing history in. The file is read by StrongInsight's own readers
 * -- Strong, Hevy, or any one-row-per-set CSV through the column mapper -- so
 * the two apps agree on what an export says. Importing the same file again
 * overwrites what it brought the first time instead of doubling it.
 */
function ImportCard() {
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const run = async (text: string, filename: string, mapping?: GenericMapping) => {
    setBusy(true);
    setError(null);
    setOutcome(null);
    try {
      const parsed = parseWorkoutCsv(text, { filename, unit: store.profile.unit, mapping });
      const docs = await workoutsFromParse(parsed, store.user.id, new Date());
      if (docs.length === 0) throw new Error('No workouts were found in that file.');
      const existing = new Set(store.workouts.map((w) => w.id));
      await store.saveWorkouts(docs);
      setPending(null);
      setOutcome({
        filename,
        workouts: docs.length,
        sets: parsed.sets.length,
        replaced: docs.filter((d) => existing.has(d.id)).length,
        from: parsed.report.dateRange?.from ?? null,
        to: parsed.report.dateRange?.to ?? null,
      });
    } catch (err) {
      if (err instanceof NeedsMappingError) setPending({ text, filename, peek: err.peek });
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Import your history"
      subtitle="Drop a Strong or Hevy export and every workout in it is added to your account. Any other one-row-per-set CSV works once you say which column is which."
    >
      <div className="space-y-3">
        <CsvDropzone
          compact
          busy={busy}
          title="Drop your export here"
          busyTitle="Importing..."
          subtitle={'or tap to choose a file · weights are read as ' + store.profile.unit + ' unless the file says otherwise'}
          onFile={(file) => void file.text().then((text) => run(text, file.name))}
        />
        {pending && (
          <ColumnMapper
            filename={pending.filename}
            peek={pending.peek}
            unit={store.profile.unit}
            busy={busy}
            onConfirm={(mapping) => void run(pending.text, pending.filename, mapping)}
            onCancel={() => setPending(null)}
          />
        )}
        {error && (
          <Notice tone="danger" title="That file could not be imported">
            {error}
          </Notice>
        )}
        {outcome && (
          <Notice tone="good" title={'Imported ' + outcome.filename}>
            {outcome.workouts.toLocaleString('en-US')} workouts and {outcome.sets.toLocaleString('en-US')} sets
            {outcome.from && outcome.to
              ? ', from ' + outcome.from.toLocaleDateString() + ' to ' + outcome.to.toLocaleDateString()
              : ''}
            .
            {outcome.replaced > 0 &&
              ' ' + outcome.replaced.toLocaleString('en-US') + ' of them were already here from an earlier import and were overwritten, not duplicated.'}
          </Notice>
        )}
      </div>
    </Card>
  );
}

export function Profile() {
  const store = useStore();
  const [name, setName] = useState(store.profile.displayName);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => setName(store.profile.displayName), [store.profile.displayName]);

  const save = async (patch: { displayName?: string; unit?: WeightUnit }) => {
    setError(null);
    try {
      await store.saveProfile({ ...store.profile, ...patch });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Profile" subtitle={store.user.email}>
        <div className="space-y-3">
          <Field label="Display name">
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="What should we call you?" />
              <Button disabled={name.trim() === store.profile.displayName} onClick={() => void save({ displayName: name.trim() })}>
                {saved ? 'Saved' : 'Save'}
              </Button>
            </div>
          </Field>
          <Field label="Weight unit" hint="Changes what you type and read. Stored weights are not altered.">
            <SegmentedControl
              label="Weight unit"
              value={store.profile.unit}
              options={[
                { value: 'kg', label: 'kg' },
                { value: 'lb', label: 'lb' },
              ]}
              onChange={(unit) => void save({ unit })}
            />
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Card>

      <ImportCard />

      <Card title="Account">
        {backend.mode === 'local' && (
          <p className="mb-3 text-sm text-dim">Local demo mode: this data lives in this browser only.</p>
        )}
        <Button onClick={() => void backend.signOut()}>Sign out</Button>
      </Card>
    </div>
  );
}
