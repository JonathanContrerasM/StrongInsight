import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { backend, exitDemo, isDemo } from './backend';
import type { User } from './model';
import { BrandMark } from '../../src/ui/BrandMark';
import { ThemeControl } from '../../src/ui/ThemeControl';
import { Button, Notice } from '../../src/ui/primitives';
import { StoreProvider, useStore } from './state/store';
import { forgetRemembered } from '../../src/ui/remember';
import { Auth, SetPassword } from './views/Auth';
import { ExerciseDetail } from './views/ExerciseDetail';
import { Privacy } from './views/Privacy';
import { Welcome, useWelcome } from './views/Welcome';
import { seedDemo } from './lib/demo';
import { DockSlot } from './views/Dock';
import { Exercises } from './views/Exercises';
import { History, WorkoutDetail } from './views/History';
import { Logger } from './views/Logger';
import { RestTimer } from './views/RestTimer';
import { disablePush, latestOnly, sendRestAlert } from './lib/push';
import { loadRest, storeRest, type Rest } from './lib/rest';
import { Profile } from './views/Profile';
import { Summary } from './views/Summary';

/**
 * The shell: a header that matches StrongInsight's, four sections, and a bottom
 * bar on phones, where this app is actually used. The URL hash is the address,
 * so Back works and a workout can be linked to.
 */
const TABS = [
  { id: 'log', label: 'Log' },
  { id: 'history', label: 'History' },
  { id: 'exercises', label: 'Exercises' },
  { id: 'profile', label: 'Profile' },
] as const;

const syncRestAlert = latestOnly((endsAt: number | null) => sendRestAlert(backend, endsAt));

type Tab = (typeof TABS)[number]['id'];
type Route = { tab: Tab; detail: string | null; summary: boolean };

export function routeFromHash(hash: string): Route {
  const [head, detail, view] = hash.replace(/^#/, '').split('/');
  const tab = TABS.find((t) => t.id === head)?.id ?? 'log';
  return {
    tab,
    detail: (tab === 'history' || tab === 'exercises') && detail ? decodeURIComponent(detail) : null,
    summary: tab === 'history' && view === 'summary',
  };
}

function Icon({ tab }: { tab: Tab }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (tab === 'log') {
    // A barbell.
    return (
      <svg {...common}>
        <path d="M3 7v6M6 5v10M14 5v10M17 7v6M6 10h8" />
      </svg>
    );
  }
  if (tab === 'history') {
    return (
      <svg {...common}>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6v4l2.5 2" />
      </svg>
    );
  }
  if (tab === 'exercises') {
    return (
      <svg {...common}>
        <path d="M4 5h12M4 10h12M4 15h8" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="7" r="3" />
      <path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" />
    </svg>
  );
}

function Shell() {
  const store = useStore();
  const [route, setRoute] = useState<Route>(() => routeFromHash(location.hash));

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // The page scrolls inside `scroller`, so the browser no longer keeps its place
  // for Back: remember it per address. Going somewhere on purpose starts at the top.
  const scroller = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, number>());
  const address = route.tab + '/' + (route.detail ?? '') + (route.summary ? '/summary' : '');
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = places.current.get(address) ?? 0;
  }, [address]);

  // iOS scrolls the document itself to lift a field above the keyboard, and does
  // not always put it back, which leaves the bottom bar stranded mid-screen.
  useEffect(() => {
    let timer = 0;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!document.activeElement?.matches('input, select, textarea')) window.scrollTo(0, 0);
      }, 80);
    };
    document.addEventListener('focusout', settle);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('focusout', settle);
    };
  }, []);

  const go = (tab: Tab, detail?: string, summary = false) => {
    const to = tab + '/' + (detail ?? '') + (summary ? '/summary' : '');
    places.current.delete(to);
    location.hash = '#' + tab + (detail ? '/' + encodeURIComponent(detail) : '') + (summary ? '/summary' : '');
    // Only when already there: otherwise this would overwrite the place of the page being left.
    if (to === address) scroller.current?.scrollTo(0, 0);
  };
  const inProgress = store.active !== null;

  // Held here rather than by the Log tab, so it survives a look at another one.
  const userId = store.user.id;
  const [rest, setRestState] = useState<Rest | null>(() => loadRest(userId, Date.now()));
  const setRest = (next: Rest | null) => {
    setRestState(next);
    storeRest(userId, next);
  };
  // A rest ends with its workout, however that ended.
  const resting = rest !== null && rest.workoutId === store.active?.id ? rest : null;

  // The server is told when the rest ends, for the notification it sends to a
  // locked phone. If the app is on screen at that moment it beeps by itself, so
  // the notification is withdrawn.
  const restEndsAt = resting?.endsAt ?? null;
  const announced = useRef(false);
  useEffect(() => {
    if (restEndsAt === null) {
      if (announced.current) syncRestAlert(null);
      announced.current = false;
      return;
    }
    announced.current = true;
    syncRestAlert(restEndsAt);
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') syncRestAlert(null);
    }, Math.max(0, restEndsAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [restEndsAt]);

  return (
    // A column exactly as tall as the screen in which only the middle scrolls. The
    // bars are not `fixed`: iOS moves fixed elements around when it zooms or shows
    // the keyboard, and bars that are simply last in the column cannot go anywhere.
    <div className="group/shell flex min-h-0 flex-1 flex-col">
      <header className="z-40 shrink-0 border-b border-line bg-canvas">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center gap-3 px-4">
          <div className="flex shrink-0 items-center gap-2.5">
            <BrandMark />
            <span className="text-sm font-bold tracking-[0.14em] text-ink">STRONGLOG</span>
          </div>
          <nav className="ml-2 hidden h-14 items-center gap-1 sm:flex" aria-label="Sections">
            {TABS.map((t) => {
              const activeTab = route.tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => go(t.id)}
                  aria-current={activeTab ? 'page' : undefined}
                  className={
                    'relative flex h-14 items-center px-2.5 text-sm font-medium transition-colors ' +
                    (activeTab ? 'text-ink' : 'text-dim hover:text-ink')
                  }
                >
                  {t.label}
                  {activeTab && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-accent" />}
                </button>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {inProgress && route.tab !== 'log' && (
              <Button variant="primary" size="sm" onClick={() => go('log')}>
                Resume
              </Button>
            )}
            <ThemeControl size="sm" />
          </div>
        </div>
      </header>

      <div
        ref={scroller}
        onScroll={(e) => places.current.set(address, e.currentTarget.scrollTop)}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <main className="mx-auto w-full max-w-2xl px-4 pb-8 pt-5">
          {isDemo && (
            <div className="mb-4">
              <Notice title="You are in the demo">
                A made-up eight weeks of training, kept only in this browser. Try it: start the Push routine on the Log
                tab, tick a few sets and finish. Then go to Profile and press &ldquo;Open in StrongInsight&rdquo; to see
                the analysis.{' '}
                <button type="button" className="font-medium underline underline-offset-2" onClick={() => void exitDemo()}>
                  Exit the demo
                </button>
              </Notice>
            </div>
          )}
          {store.status === 'loading' && <p className="hud-label py-10 text-center">Loading your training...</p>}
          {store.status === 'error' && (
            <div className="space-y-3">
              <Notice tone="danger" title="Your data could not be loaded">
                {store.error}
              </Notice>
              <div className="flex gap-2">
                <Button onClick={store.reload}>Try again</Button>
                <Button variant="ghost" onClick={() => void backend.signOut()}>
                  Sign out
                </Button>
              </div>
            </div>
          )}
          {store.status === 'ready' && (
            <>
              {(store.offline || store.pending > 0) && (
                <div className="mb-4">
                  <Notice title={store.pending > 0 ? 'Waiting to sync' : 'Offline'}>
                    {store.pending > 0
                      ? store.pending + (store.pending === 1 ? ' workout is' : ' workouts are') +
                        ' saved on this device and will be sent when the connection is back.'
                      : 'Showing the copy saved on this device. You can log a workout; it will be sent when the connection is back.'}
                  </Notice>
                </div>
              )}
              {route.tab === 'log' && <Logger onRest={setRest} onFinished={(id, edited) => go('history', id, !edited)} />}
              {route.tab === 'history' &&
                (route.detail && route.summary ? (
                  <Summary id={route.detail} onDetails={() => go('history', route.detail as string)} onDone={() => go('history')} />
                ) : route.detail ? (
                  <WorkoutDetail
                    id={route.detail}
                    onBack={() => go('history')}
                    onEdit={() => go('log')}
                    onSummary={() => go('history', route.detail as string, true)}
                  />
                ) : (
                  <History onOpen={(id) => go('history', id)} />
                ))}
              {route.tab === 'exercises' &&
                (route.detail ? (
                  <ExerciseDetail name={route.detail} onBack={() => go('exercises')} onOpenWorkout={(id) => go('history', id)} />
                ) : (
                  <Exercises onOpen={(name) => go('exercises', name)} />
                ))}
              {route.tab === 'profile' && <Profile onPrivacy={() => (location.hash = '#privacy')} />}
            </>
          )}
        </main>
      </div>

      <DockSlot />
      <RestTimer
        endsAt={resting?.endsAt ?? null}
        total={resting?.total ?? 0}
        onChange={(endsAt) => setRest(endsAt === null || !resting ? null : { ...resting, endsAt })}
      />

      <nav
        className="safe-bottom z-40 shrink-0 border-t border-line bg-canvas group-has-[[data-keypad]]/shell:hidden sm:hidden"
        aria-label="Sections"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {TABS.map((t) => {
            const activeTab = route.tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => go(t.id)}
                aria-current={activeTab ? 'page' : undefined}
                className={
                  'relative flex flex-col items-center gap-0.5 py-2 text-[0.6875rem] font-medium ' +
                  (activeTab ? 'text-accent-ink' : 'text-dim')
                }
              >
                <Icon tab={t.id} />
                {t.label}
                {t.id === 'log' && inProgress && (
                  <span aria-label="Workout in progress" className="absolute right-[32%] top-1.5 h-2 w-2 rounded-full bg-accent" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => backend.currentUser());
  // An email-confirmation link lands here with the session in the URL fragment.
  const [resolving, setResolving] = useState(() => location.hash.includes('access_token='));
  const [recovering, setRecovering] = useState(false);
  // What a sign-in link did, said out loud: a link can sign you in without a
  // password being typed, so the account it led to is never left implicit.
  const [linkOutcome, setLinkOutcome] = useState<'signed-in' | 'other-account' | null>(null);
  const [privacy, setPrivacy] = useState(() => location.hash === '#privacy');
  const welcome = useWelcome();
  // The demo account is filled before the store first reads it.
  const [seeded, setSeeded] = useState(!isDemo);
  useEffect(() => {
    if (seeded) return;
    void seedDemo(backend, new Date())
      .catch(() => undefined)
      .finally(() => setSeeded(true));
  }, [seeded]);

  useEffect(
    () =>
      backend.onAuthChange((next) => {
        // One account's search terms are not the next one's.
        forgetRemembered();
        // Nor are its notifications: whoever signs in next turns on their own.
        if (next === null) void disablePush().catch(() => undefined);
        setUser(next);
      }),
    [],
  );
  useEffect(() => {
    if (!resolving) return;
    const hash = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    void (backend.completeRedirect?.(hash) ?? Promise.resolve('none' as const))
      .then((outcome) => {
        setRecovering(outcome === 'recovery');
        if (outcome === 'signed-in' || outcome === 'other-account') setLinkOutcome(outcome);
      })
      .finally(() => setResolving(false));
  }, [resolving]);
  useEffect(() => {
    const onHash = () => setPrivacy(location.hash === '#privacy');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const bar = (
    <header className="border-b border-line">
      <div className="mx-auto flex h-14 w-full max-w-2xl items-center gap-2.5 px-4">
        <BrandMark />
        <span className="text-sm font-bold tracking-[0.14em] text-ink">STRONGLOG</span>
        <div className="ml-auto">
          <ThemeControl size="sm" />
        </div>
      </div>
    </header>
  );

  const openPrivacy = () => (location.hash = '#privacy');
  // Never over the privacy page itself, or over a password reset in progress.
  const welcomeDialog = welcome.open && !privacy && !recovering && !resolving && (
    <Welcome signedIn={user !== null} onClose={welcome.hide} onPrivacy={openPrivacy} />
  );

  if (resolving) return <p className="hud-label py-16 text-center">Signing you in...</p>;
  if (!seeded) return <p className="hud-label py-16 text-center">Setting up the demo...</p>;
  // Readable signed in or out: it is what someone checks before creating an account.
  if (privacy) {
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        {bar}
        <Privacy onBack={() => (location.hash = user ? '#profile' : '')} />
      </div>
    );
  }
  if (!user) {
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        {bar}
        <Auth onPrivacy={openPrivacy} onHow={welcome.show} />
        {welcomeDialog}
      </div>
    );
  }
  if (recovering) {
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        {bar}
        <SetPassword onDone={() => setRecovering(false)} />
      </div>
    );
  }
  return (
    // Keyed by user so nothing from one account can linger in memory for the next.
    <StoreProvider key={user.id} user={user}>
      <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
        {linkOutcome && (
          <div className="mx-auto w-full max-w-2xl shrink-0 px-4 pb-3 pt-3">
            <Notice
              tone={linkOutcome === 'other-account' ? 'warn' : 'good'}
              title={linkOutcome === 'other-account' ? 'A sign-in link was ignored' : 'Signed in by link'}
            >
              {linkOutcome === 'other-account'
                ? 'The link you opened belongs to a different account. You are still signed in as ' + user.email + '. To switch accounts, sign out first.'
                : 'You are signed in as ' + user.email + '. If that is not your account, sign out now.'}{' '}
              <button type="button" className="underline underline-offset-2" onClick={() => setLinkOutcome(null)}>
                Dismiss
              </button>
            </Notice>
          </div>
        )}
        <Shell />
      </div>
      {welcomeDialog}
    </StoreProvider>
  );
}
