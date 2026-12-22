import { useEffect, useState } from 'react';
import { Button } from '../../../src/ui/primitives';
import { enterDemo, isDemo } from '../backend';

const SEEN = 'stronglog:welcomed';

/** True until the visitor has closed the welcome once on this device. */
export function welcomePending(): boolean {
  try {
    return localStorage.getItem(SEEN) !== '1';
  } catch {
    return false;
  }
}

const STEPS: Array<[string, string]> = [
  ['Log', 'Start a workout, add exercises and tick each set as you do it. Or bring your history over from Strong or Hevy first.'],
  ['Keep', 'Your workouts, routines and weigh-ins are saved to your account, and the app keeps working in the gym without signal.'],
  ['Install', 'Add StrongLog to your phone’s home screen and it opens like an app. The Log tab shows how, for your phone.'],
  ['Analyse', 'One tap opens StrongInsight in a new tab with your whole history loaded: trends, records, recovery, weak points.'],
];

const PRIVACY: string[] = [
  'StrongLog stores only what you type in, in a database where each account can read its own rows and nobody else’s.',
  'No analytics, no ads, no tracking, nothing sold or shared.',
  'StrongInsight has no server at all. The hand-over happens between two tabs of your browser; your history is not uploaded to it.',
  'You can download everything, or delete your account and all of it, at any time under Profile.',
];

/**
 * What StrongLog is, in one screen: how the two apps fit together and what
 * happens to the data. Opens by itself on a first visit and from "How it
 * works" afterwards.
 */
export function Welcome({ onClose, onPrivacy, signedIn }: { onClose: () => void; onPrivacy: () => void; signedIn: boolean }) {
  const markSeen = () => {
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      /* storage blocked: it will simply show again */
    }
  };
  const close = () => {
    markSeen();
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-canvas/80 p-3 backdrop-blur-sm sm:items-center" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line-strong bg-surface p-5 shadow-[var(--c-shadow)]"
      >
        <p className="hud-label text-accent-ink">Welcome</p>
        <h2 id="welcome-title" className="mt-1 text-xl font-bold tracking-tight text-ink">
          Log here. Analyse in StrongInsight.
        </h2>

        <ol className="mt-4 space-y-3">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="flex gap-3">
              <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-bg text-xs font-bold text-accent-ink">
                {i + 1}
              </span>
              <p className="text-sm leading-relaxed text-dim">
                <strong className="font-semibold text-ink">{title}.</strong> {body}
              </p>
            </li>
          ))}
        </ol>

        <div className="mt-5 rounded-lg bg-sunken p-3">
          <p className="hud-label">Your data</p>
          <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-dim">
            {PRIVACY.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="mt-2 text-xs text-dim underline underline-offset-2 hover:text-ink"
            onClick={() => {
              close();
              onPrivacy();
            }}
          >
            Read the full privacy page
          </button>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="primary" className="flex-1 py-2" onClick={close}>
            {signedIn ? 'Got it' : 'Get started'}
          </Button>
          {!signedIn && !isDemo && (
            <Button
              className="flex-1 py-2"
              onClick={() => {
                // Entering the demo reloads the page: it must not greet the visitor a second time.
                markSeen();
                enterDemo();
              }}
            >
              Try the demo first
            </Button>
          )}
        </div>
        {!signedIn && !isDemo && (
          <p className="mt-2 text-center text-xs text-faint">
            The demo needs no account. It opens a made-up training history that stays in this browser.
          </p>
        )}
      </div>
    </div>
  );
}

/** The welcome's own open/closed state, so a screen can offer "How it works" in one line. */
export function useWelcome(): { open: boolean; show: () => void; hide: () => void } {
  const [open, setOpen] = useState(welcomePending);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}
