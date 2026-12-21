import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { backend } from '../backend';
import { clearDeviceCopy } from '../lib/offline';
import { useStore } from '../state/store';
import { Button, Field, Input, SectionLabel } from '../../../src/ui/primitives';

/**
 * The two irreversible actions, kept apart from everything else and behind
 * three deliberate steps, so no single mis-tap can reach them:
 *
 *  1. the section is folded away, and opens folded on every visit;
 *  2. each action opens a dialog that says exactly what will go;
 *  3. its button stays disabled until a phrase is typed -- "delete weigh-ins"
 *     for the bodyweight log, "delete my data" for the data, the account's
 *     email address for the account.
 */

/** What deleting the data keeps: the account, and the way in. */
export const DATA_PHRASE = 'delete my data';
/** The bodyweight log alone, typically after importing the wrong file. */
export const BODYWEIGHT_PHRASE = 'delete weigh-ins';

export function matchesPhrase(typed: string, phrase: string): boolean {
  return typed.trim().toLowerCase() === phrase.trim().toLowerCase();
}

function plural(n: number, one: string, many: string): string {
  return n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
}

/**
 * A modal that cannot be confirmed by reflex. Escape, Cancel or a click
 * outside close it; Tab stays inside it; focus returns to whatever opened it.
 */
export function ConfirmDialog({
  title,
  children,
  phrase,
  phraseLabel,
  confirmLabel,
  busyLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  /** What must be typed before the action unlocks. */
  phrase: string;
  phraseLabel: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  /** Rejects with the reason to show; the dialog stays open on failure. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  // Read through refs so the effect below runs once: re-running it would hand
  // focus back to the opener on every keystroke.
  const busyRef = useRef(false);
  busyRef.current = busy;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === 'Tab' && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])');
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  const unlocked = matchesPhrase(typed, phrase);
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlocked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="w-full max-w-md rounded-xl border border-danger-line bg-surface p-5 shadow-2xl"
      >
        <h2 id={titleId} className="text-base font-semibold text-danger">
          {title}
        </h2>
        <div id={bodyId} className="mt-2 space-y-2 text-sm text-dim">
          {children}
        </div>
        <form onSubmit={(e) => void confirm(e)} className="mt-4 space-y-3">
          <Field label={phraseLabel}>
            <Input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
            />
          </Field>
          {error && <p className="rounded-md border border-danger-line bg-danger-bg p-2 text-sm text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={!unlocked || busy}>
              {busy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

type Open = 'bodyweight' | 'data' | 'account' | null;
type Done = 'bodyweight' | 'data' | null;

const DONE_TEXT: Record<Exclude<Done, null>, string> = {
  bodyweight: 'All your weigh-ins were deleted. Workouts and everything else are untouched.',
  data: 'All your data was deleted. Your account is still here.',
};

export function DangerZone({ onDownload }: { onDownload: () => void }) {
  const store = useStore();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [done, setDone] = useState<Done>(null);
  const regionId = useId();

  const counts = (
    <ul className="list-disc space-y-0.5 pl-5">
      <li>{plural(store.workouts.length, 'workout', 'workouts')}</li>
      <li>{plural(store.routines.length, 'routine', 'routines')}</li>
      <li>{plural(store.custom.length, 'custom exercise', 'custom exercises')}</li>
      <li>{plural(store.bodyweight.length, 'weigh-in', 'weigh-ins')}</li>
      <li>your profile settings{store.active ? ', and the workout in progress' : ''}</li>
    </ul>
  );
  const download = (
    <p>
      Want a copy first?{' '}
      <button type="button" onClick={onDownload} className="font-medium text-ink underline underline-offset-2">
        Download all my data
      </button>
      .
    </p>
  );

  const deleteData = async () => {
    try {
      await store.deleteAllData();
    } catch (err) {
      throw new Error(
        'Not everything was deleted: ' + (err instanceof Error ? err.message : String(err)) + '. Some of it may already be gone; try again to finish.',
      );
    }
    setOpen(null);
    setDone('data');
  };

  const deleteBodyweight = async () => {
    try {
      await store.deleteAllBodyweight();
    } catch (err) {
      throw new Error('The weigh-ins were not deleted: ' + (err instanceof Error ? err.message : String(err)));
    }
    setOpen(null);
    setDone('bodyweight');
  };

  const deleteAccount = async () => {
    const id = store.user.id;
    try {
      await backend.deleteAccount();
    } catch (err) {
      throw new Error('The account was not deleted: ' + (err instanceof Error ? err.message : String(err)));
    }
    // Nothing left to show: the sign-out the backend triggers takes over the screen.
    await clearDeviceCopy(id);
  };

  return (
    <section className="border-t border-line pt-4">
      <SectionLabel expanded={expanded} onToggle={() => setExpanded((v) => !v)} controls={regionId}>
        Danger zone
      </SectionLabel>
      {done && <p className="mb-3 text-sm text-good">{DONE_TEXT[done]}</p>}
      {expanded && (
        <div id={regionId} className="space-y-3">
          <div className="rounded-lg border border-danger-line p-3">
            <p className="text-sm font-semibold text-ink">Delete all weigh-ins</p>
            <p className="mt-1 text-xs text-dim">
              Empties the bodyweight log, for instance after importing the wrong file. Workouts, routines and everything else
              stay.
            </p>
            <Button
              variant="danger"
              size="sm"
              className="mt-2"
              disabled={store.bodyweight.length === 0}
              onClick={() => setOpen('bodyweight')}
            >
              Delete all weigh-ins...
            </Button>
          </div>
          <div className="rounded-lg border border-danger-line p-3">
            <p className="text-sm font-semibold text-ink">Delete all my data</p>
            <p className="mt-1 text-xs text-dim">
              Empties the account: every workout, routine, custom exercise and weigh-in, and your settings. You stay signed in
              and can start again or import a history.
            </p>
            <Button variant="danger" size="sm" className="mt-2" onClick={() => setOpen('data')}>
              Delete all my data...
            </Button>
          </div>
          <div className="rounded-lg border border-danger-line p-3">
            <p className="text-sm font-semibold text-ink">Delete account</p>
            <p className="mt-1 text-xs text-dim">
              Removes the account itself and everything in it. You are signed out and this email address can sign up afresh.
            </p>
            <Button variant="danger" size="sm" className="mt-2" onClick={() => setOpen('account')}>
              Delete account...
            </Button>
          </div>
        </div>
      )}

      {open === 'bodyweight' && (
        <ConfirmDialog
          title="Delete all your weigh-ins?"
          phrase={BODYWEIGHT_PHRASE}
          phraseLabel={<>Type &ldquo;{BODYWEIGHT_PHRASE}&rdquo; to confirm</>}
          confirmLabel="Delete all weigh-ins"
          busyLabel="Deleting..."
          onConfirm={deleteBodyweight}
          onClose={() => setOpen(null)}
        >
          <p>
            This cannot be undone. {plural(store.bodyweight.length, 'weigh-in', 'weigh-ins')}
            {store.bodyweight.length > 0
              ? ', from ' + store.bodyweight[0]?.date + ' to ' + store.bodyweight[store.bodyweight.length - 1]?.date
              : ''}
            , will be removed. Workouts, routines and everything else stay.
          </p>
          {download}
        </ConfirmDialog>
      )}
      {open === 'data' && (
        <ConfirmDialog
          title="Delete all your data?"
          phrase={DATA_PHRASE}
          phraseLabel={<>Type &ldquo;{DATA_PHRASE}&rdquo; to confirm</>}
          confirmLabel="Delete all my data"
          busyLabel="Deleting..."
          onConfirm={deleteData}
          onClose={() => setOpen(null)}
        >
          <p>This cannot be undone. Your account stays, but everything in it is removed:</p>
          {counts}
          {download}
        </ConfirmDialog>
      )}
      {open === 'account' && (
        <ConfirmDialog
          title="Delete your account?"
          phrase={store.user.email}
          phraseLabel={<>Type your email address, {store.user.email}, to confirm</>}
          confirmLabel="Delete account"
          busyLabel="Deleting..."
          onConfirm={deleteAccount}
          onClose={() => setOpen(null)}
        >
          <p>This cannot be undone. The account and everything in it are removed, and you are signed out:</p>
          {counts}
          {download}
        </ConfirmDialog>
      )}
    </section>
  );
}
