import { useEffect, useRef, useState } from 'react';
import { backend } from '../backend';
import type { GenericMapping, WeightUnit } from '../../../src/model/types';
import { NeedsMappingError, type HeaderPeek } from '../../../src/ingest/parseGenericCsv';
import { parseWorkoutCsv } from '../../../src/ingest/sources';
import { parseBodyweightCsv } from '../../../src/ingest/parseBodyweightCsv';
import { CsvDropzone } from '../../../src/ui/CsvDropzone';
import { Button, Card, Field, Input, Notice, SegmentedControl, Select } from '../../../src/ui/primitives';
import { toDateInput } from '../../../src/format';
import { clock, fromUnit, parseNumber, weightText } from '../lib/units';
import { ColumnMapper } from '../../../src/views/ColumnMapper';
import { workoutsFromParse } from '../lib/convert';
import { workoutsToCsv } from '../lib/export';
import { clearDeviceCopy } from '../lib/offline';
import { INSIGHT_URL, sendToInsight, type HandoffResult } from '../lib/handoff';
import { downloadText } from '../../../src/ui/download';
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

/**
 * The way out: the whole history, to StrongInsight in one tap or to a file.
 * Exported for the History tab too, where people look for it first.
 */
export function AnalyseCard() {
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<HandoffResult | null>(null);
  const count = store.workouts.length;
  const filename = 'stronglog-' + new Date().toISOString().slice(0, 10) + '.csv';

  const open = () => {
    setBusy(true);
    setResult(null);
    // No await before window.open inside sendToInsight: the tab must open in the click itself.
    void sendToInsight(workoutsToCsv(store.workouts), filename, store.bodyweight).then((r) => {
      setResult(r);
      setBusy(false);
    });
  };

  return (
    <Card
      rail
      title="Analyse in StrongInsight"
      subtitle="Opens StrongInsight in a new tab with your whole history and bodyweight log loaded. It goes from this tab straight to that one; StrongInsight keeps it in the browser and sends it nowhere."
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy || count === 0} onClick={open}>
          {busy ? 'Waiting for StrongInsight...' : 'Open in StrongInsight'}
        </Button>
        <Button disabled={count === 0} onClick={() => downloadText(filename, 'text/csv', workoutsToCsv(store.workouts))}>
          Download CSV
        </Button>
      </div>
      {count === 0 && <p className="mt-2 text-xs text-faint">Log or import a workout first.</p>}
      {result && (
        <div className="mt-3">
          <Notice tone={result.ok ? 'good' : 'danger'} title={result.ok ? 'Handed over' : 'That did not go through'}>
            {result.ok && result.workouts > 0
              ? result.workouts.toLocaleString('en-US') + ' workouts are now open in the StrongInsight tab.'
              : result.message}
          </Notice>
        </div>
      )}
      <p className="mt-3 text-xs text-faint">Target: {new URL(INSIGHT_URL).origin}</p>
    </Card>
  );
}

/**
 * Everything about the account itself: a full copy of the data, the password,
 * signing out, and deleting the lot. Deletion asks for the email address to be
 * typed, because it cannot be undone and a mis-tap must not be enough.
 */
function AccountCard({ onPrivacy }: { onPrivacy: () => void }) {
  const store = useStore();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'danger'; text: string } | null>(null);

  const exportAll = () => {
    const data = {
      format: 'stronglog-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      account: { email: store.user.email },
      profile: store.profile,
      workouts: store.workouts,
      routines: store.routines,
      exercises: store.custom,
      bodyweight: store.bodyweight,
    };
    downloadText('stronglog-all-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json', JSON.stringify(data, null, 2));
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await backend.updatePassword(password);
      setPassword('');
      setNote({ tone: 'good', text: 'Password changed.' });
    } catch (err) {
      setNote({ tone: 'danger', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setNote(null);
    try {
      const id = store.user.id;
      await backend.deleteAccount();
      await clearDeviceCopy(id);
      // Nothing left to show: the sign-out the backend triggers takes over the screen.
    } catch (err) {
      setNote({ tone: 'danger', text: 'The account was not deleted: ' + (err instanceof Error ? err.message : String(err)) });
      setBusy(false);
    }
  };

  return (
    <Card title="Account" subtitle={store.user.email}>
      <div className="space-y-4">
        {backend.mode === 'local' && <p className="text-sm text-dim">Local demo mode: this data lives in this browser only.</p>}
        <div>
          <Button onClick={exportAll}>Download all my data</Button>
          <p className="mt-1.5 text-xs text-faint">
            One file with your profile, every workout, routine, custom exercise and weigh-in.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void backend.signOut()}>Sign out</Button>
          <Button variant="ghost" onClick={onPrivacy}>
            Privacy
          </Button>
        </div>

        <form onSubmit={(e) => void changePassword(e)} className="flex items-end gap-2">
          <Field label="New password" className="flex-1">
            <Input
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy || password.length < 6}>
            Change
          </Button>
        </form>

        {note && <Notice tone={note.tone}>{note.text}</Notice>}

        <div className="border-t border-line pt-4">
          {!deleting ? (
            <Button variant="danger" onClick={() => setDeleting(true)}>
              Delete account
            </Button>
          ) : (
            <div className="space-y-3">
              <Notice tone="danger" title="This cannot be undone">
                Your account and everything in it will be removed: {store.workouts.length.toLocaleString('en-US')} workouts,{' '}
                {store.routines.length} {store.routines.length === 1 ? 'routine' : 'routines'} and {store.bodyweight.length}{' '}
                {store.bodyweight.length === 1 ? 'weigh-in' : 'weigh-ins'}. Download your data first if you want to keep
                it. To confirm, type your email address, {store.user.email}, below.
              </Notice>
              <Field label="Your email address">
                <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
              </Field>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  disabled={busy || confirm.trim().toLowerCase() !== store.user.email.toLowerCase()}
                  onClick={() => void remove()}
                >
                  {busy ? 'Deleting...' : 'Delete everything'}
                </Button>
                <Button
                  onClick={() => {
                    setDeleting(false);
                    setConfirm('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Weigh-ins. They matter more than they look: a pull up or a dip is bodyweight
 * plus the belt, so without these StrongInsight has to assume a bodyweight.
 */
function BodyweightCard() {
  const store = useStore();
  const unit = store.profile.unit;
  const [date, setDate] = useState(() => toDateInput(new Date()));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const newestFirst = [...store.bodyweight].reverse();

  /**
   * Strong keeps weigh-ins in a separate "measurements" export. It is read by
   * the same reader StrongInsight uses, range checks and all; unlike there,
   * nothing is clipped to the training period, because the account keeps the
   * whole log.
   */
  const importFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setImported(null);
    try {
      const { entries, report } = parseBodyweightCsv(await file.text(), { filename: file.name, unit });
      if (entries.length === 0) {
        throw new Error('No bodyweight readings were found in ' + file.name + '. It should be the measurements export, with a date and a weight per row.');
      }
      const known = new Set(store.bodyweight.map((x) => x.date));
      await store.saveBodyweight(entries);
      const fresh = entries.filter((x) => !known.has(x.date)).length;
      const skipped = report.rowsRead - report.entriesKept;
      setImported(
        entries.length.toLocaleString('en-US') + ' weigh-ins from ' + file.name + ': ' + fresh.toLocaleString('en-US') + ' new, ' +
          (entries.length - fresh).toLocaleString('en-US') + ' updated' +
          (skipped > 0 ? '. ' + skipped.toLocaleString('en-US') + ' rows were left out (other measurements, a second reading on the same day, or values that are not a plausible bodyweight)' : '') + '.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseNumber(text);
    if (value === null || value <= 0 || !date) return setError('Enter a date and a weight.');
    setError(null);
    try {
      await store.saveBodyweight({ date, kg: Math.round(fromUnit(value, unit) * 100) / 100 });
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card
      title="Bodyweight"
      subtitle="One entry per day. Pull ups, dips and push ups are counted as bodyweight plus any added load, so these make that load real."
    >
      <form onSubmit={(e) => void add(e)} className="flex items-end gap-2">
        <Field label="Date" className="flex-1">
          <Input type="date" value={date} max={toDateInput(new Date())} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={'Weight (' + unit + ')'} className="w-28">
          <Input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary">
          Add
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-sunken px-3 py-2">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          aria-label="Weight CSV"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
            e.target.value = '';
          }}
        />
        <Button disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Importing...' : 'Import weight CSV'}
        </Button>
        <span className="min-w-0 flex-1 text-xs text-dim">
          Strong&rsquo;s measurements export, the second file it offers. One reading per day is kept.
        </span>
      </div>
      {imported && (
        <div className="mt-3">
          <Notice tone="good" title="Bodyweight imported">
            {imported}
          </Notice>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
      {newestFirst.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {newestFirst.slice(0, 8).map((entry) => (
            <li key={entry.date} className="num flex items-center gap-3 py-1.5 text-sm">
              <span className="text-dim">{entry.date}</span>
              <span className="flex-1 text-ink">
                {weightText(entry.kg, unit)} {unit}
              </span>
              <Button variant="ghost" size="sm" onClick={() => void store.deleteBodyweight(entry.date).catch(() => undefined)}>
                Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
      {newestFirst.length > 8 && (
        <p className="mt-2 text-xs text-faint">
          {newestFirst.length.toLocaleString('en-US')} entries in all, back to {newestFirst[newestFirst.length - 1]?.date}. The latest eight are shown.
        </p>
      )}
    </Card>
  );
}

export function Profile({ onPrivacy }: { onPrivacy: () => void }) {
  const store = useStore();
  const [name, setName] = useState(store.profile.displayName);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => setName(store.profile.displayName), [store.profile.displayName]);

  const save = async (patch: { displayName?: string; unit?: WeightUnit; restSeconds?: number }) => {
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
          <Field label="Rest timer" hint="Starts when you tick a set. It can only alert you while the app is on screen.">
            <Select value={String(store.profile.restSeconds)} onChange={(e) => void save({ restSeconds: Number(e.target.value) })}>
              <option value="0">Off</option>
              {[60, 90, 120, 150, 180, 240, 300].map((s) => (
                <option key={s} value={s}>
                  {clock(s)}
                </option>
              ))}
            </Select>
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Card>

      <AnalyseCard />

      <BodyweightCard />

      <ImportCard />

      <AccountCard onPrivacy={onPrivacy} />
    </div>
  );
}
