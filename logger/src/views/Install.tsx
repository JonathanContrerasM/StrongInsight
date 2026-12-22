import { useEffect, useState } from 'react';
import { Button, Card } from '../../../src/ui/primitives';

/**
 * "Add to Home Screen": StrongLog is meant to be opened like an app, from an
 * icon, full screen, in the gym. Browsers hide how to do that, and each hides
 * it somewhere else, so this says where.
 *
 * Nothing here shows once the app IS running from the home screen.
 */

const DISMISSED = 'stronglog:install-dismissed';

export type Platform = 'ios' | 'android' | 'desktop';

export function platformOf(userAgent: string, touchPoints: number): Platform {
  // iPadOS calls itself a Mac; a Mac with a touch screen is an iPad.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return 'desktop';
}

export const INSTALL_STEPS: Record<Platform, string[]> = {
  ios: [
    'Open this page in Safari.',
    'Tap the Share button (the square with an arrow pointing up).',
    'Scroll down and tap “Add to Home Screen”, then “Add”.',
  ],
  android: [
    'Open this page in Chrome.',
    'Tap the menu (three dots, top right).',
    'Tap “Add to Home screen” or “Install app”, then confirm.',
  ],
  desktop: [
    'In Chrome or Edge, look at the right end of the address bar.',
    'Click the install icon (a screen with an arrow), or open the menu and choose “Install StrongLog”.',
    'On a phone, open this page there instead: that is where it is most useful.',
  ],
};

function isStandalone(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

/** Chrome's own install offer, when it makes one. Held so a button can trigger it later. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let offer: InstallEvent | null = null;
const waiting = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as InstallEvent;
    for (const fn of waiting) fn();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    for (const fn of waiting) fn();
  });
}

function useInstall() {
  const [, bump] = useState(0);
  const [installed, setInstalled] = useState(isStandalone);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    waiting.add(fn);
    const done = () => setInstalled(true);
    window.addEventListener('appinstalled', done);
    return () => {
      waiting.delete(fn);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  const install = offer
    ? async () => {
        const o = offer as InstallEvent;
        await o.prompt();
        if ((await o.userChoice).outcome === 'accepted') setInstalled(true);
        offer = null;
        bump((n) => n + 1);
      }
    : null;
  return { installed, install, platform: platformOf(navigator.userAgent, navigator.maxTouchPoints ?? 0) };
}

function Steps({ platform, install }: { platform: Platform; install: (() => Promise<void>) | null }) {
  return (
    <>
      {install && (
        <Button variant="primary" className="mb-3 w-full py-2" onClick={() => void install()}>
          Install StrongLog
        </Button>
      )}
      {install && <p className="mb-2 text-xs text-faint">Or by hand:</p>}
      <ol className="space-y-1.5 text-sm leading-relaxed text-dim">
        {INSTALL_STEPS[platform].map((step, i) => (
          <li key={step} className="flex gap-2.5">
            <span className="num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-bg text-xs font-bold text-accent-ink">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

const WHY = 'It then opens from its own icon, full screen like an app, and still works without signal.';

/** The nudge on the Log tab: shown until installed or dismissed. */
export function InstallHint() {
  const { installed, install, platform } = useInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED) === '1';
    } catch {
      return false;
    }
  });
  if (installed || dismissed) return null;
  return (
    <Card title="Best used from your home screen" subtitle={WHY}>
      <Steps platform={platform} install={install} />
      <div className="mt-3 flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            try {
              localStorage.setItem(DISMISSED, '1');
            } catch {
              /* storage blocked: it will show again */
            }
            setDismissed(true);
          }}
        >
          Not now
        </Button>
      </div>
      <p className="mt-1 text-right text-xs text-faint">You can find this again under Profile.</p>
    </Card>
  );
}

/** The same instructions, kept under Profile for whoever dismissed the nudge. */
export function InstallCard() {
  const { installed, install, platform } = useInstall();
  if (installed) return null;
  return (
    <Card title="Add StrongLog to your home screen" subtitle={WHY}>
      <Steps platform={platform} install={install} />
    </Card>
  );
}
