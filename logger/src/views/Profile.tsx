import { useEffect, useRef, useState } from 'react';
import { backend, exitDemo, isDemo } from '../backend';
import { MIN_PASSWORD, type Passkey } from '../backend/types';
import { PasskeyCancelled } from '../lib/webauthn';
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
import { INSIGHT_URL, sendToInsight, type HandoffResult } from '../lib/handoff';
import { downloadText } from '../../../src/ui/download';
import { useStore } from '../state/store';
import { DangerZone } from './DangerZone';
import { InstallCard } from './Install';
import { RestAlerts } from './RestAlerts';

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
    // Muscle groups set here go along: the CSV is names and numbers only.
    const tagged = store.custom.filter((c) => c.primaryMuscle !== 'unknown').map((c) => ({ name: c.name, primaryMuscle: c.primaryMuscle }));
    void sendToInsight(workoutsToCsv(store.workouts), filename, store.bodyweight, tagged).then((r) => {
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
 * signing out, and -- folded away in the danger zone -- deleting the data or
 * the account.
 */
function AccountCard({ onPrivacy }: { onPrivacy: () => void }) {
  // The demo has no password to change and no account to delete: leaving it removes it.
  if (isDemo) {
    return (
      <Card title="Demo account" subtitle="Everything here lives in this browser and nowhere else.">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void exitDemo()}>
            Exit the demo
          </Button>
          <Button variant="ghost" onClick={onPrivacy}>
            Privacy
          </Button>
        </div>
        <p className="mt-2 text-xs text-faint">Exiting removes the demo data from this browser and takes you to sign-in.</p>
      </Card>
    );
  }
  return <RealAccountCard onPrivacy={onPrivacy} />;
}

function RealAccountCard({ onPrivacy }: { onPrivacy: () => void }) {
  const store = useStore();
  const [password, setPassword] = useState('');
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
              minLength={MIN_PASSWORD}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy || password.length < MIN_PASSWORD}>
            Change
          </Button>
        </form>

        {note && <Notice tone={note.tone}>{note.text}</Notice>}

        {backend.passkeysSupported?.() === true && <Passkeys />}

        <DangerZone onDownload={exportAll} />
      </div>
    </Card>
  );
}

/**
 * Passkeys for this account: add one on this device, see the ones that exist,
 * remove one. The password keeps working whatever happens here.
 */
function Passkeys() {
  const [list, setList] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'danger'; text: string } | null>(null);
  /** The passkey whose removal is waiting for a second tap. */
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    backend.listPasskeys?.().then(
      (rows) => live && setList(rows),
      // Not being able to list them (offline, say) must not get in the way of the rest of the page.
      () => live && setList([]),
    );
    return () => {
      live = false;
    };
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (err) {
      if (!(err instanceof PasskeyCancelled)) setNote({ tone: 'danger', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const made = await backend.addPasskey!();
      setList((rows) => [...(rows ?? []), made]);
      setNote({ tone: 'good', text: 'Passkey added. Next time, choose "Sign in with a passkey" on the sign-in screen.' });
    });

  const remove = (id: string) =>
    run(async () => {
      await backend.removePasskey!(id);
      setList((rows) => (rows ?? []).filter((p) => p.id !== id));
      setRemoving(null);
    });

  const day = (iso: string) => toDateInput(new Date(iso));

  return (
    <div className="border-t border-line pt-4">
      <p className="hud-label">Passkeys</p>
      <p className="mt-1.5 text-xs text-faint">
        Sign in with Face ID, your fingerprint or your device PIN instead of typing the password. Your password keeps
        working, and is how you get in on a new device.
      </p>
      {list && list.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{p.name}</span>
                <span className="block text-xs text-faint">
                  Added {day(p.createdAt)}
                  {p.lastUsedAt ? ', last used ' + day(p.lastUsedAt) : ', not used yet'}
                </span>
              </span>
              {removing === p.id ? (
                <>
                  <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)}>
                    Keep
                  </Button>
                  <Button disabled={busy} onClick={() => void remove(p.id)}>
                    Remove
                  </Button>
                </>
              ) : (
                <Button variant="ghost" disabled={busy} onClick={() => setRemoving(p.id)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button className="mt-3" disabled={busy || list === null} onClick={() => void add()}>
        {busy ? 'One moment...' : 'Add a passkey on this device'}
      </Button>
      {removing && (
        <p className="mt-2 text-xs text-faint">
          Removing it here stops it from signing in. The entry in your phone's or browser's password manager stays until
          you delete it there.
        </p>
      )}
      {note && (
        <div className="mt-3">
          <Notice tone={note.tone}>{note.text}</Notice>
        </div>
      )}
    </div>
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
      {/* A grid with min-w-0 cells, not flex: iOS gives a date field a width of
          its own that a flex row will not shrink, so it ran under the weight. */}
      <form onSubmit={(e) => void add(e)} className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto] items-end gap-2">
        <Field label="Date" className="min-w-0">
          <Input type="date" value={date} max={toDateInput(new Date())} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={'Weight (' + unit + ')'} className="min-w-0">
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
          <Field label="Rest timer" hint="Starts when you tick a set. Beeps while the app is on screen.">
            <Select value={String(store.profile.restSeconds)} onChange={(e) => void save({ restSeconds: Number(e.target.value) })}>
              <option value="0">Off</option>
              {[60, 90, 120, 150, 180, 240, 300].map((s) => (
                <option key={s} value={s}>
                  {clock(s)}
                </option>
              ))}
            </Select>
          </Field>
          {store.profile.restSeconds > 0 && <RestAlerts />}
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Card>

      <AnalyseCard />

      <BodyweightCard />

      <ImportCard />

      <InstallCard />
      <AccountCard onPrivacy={onPrivacy} />
    </div>
  );
}
