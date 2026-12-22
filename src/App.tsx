import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WorkoutDataProvider, useWorkoutData } from './store/useWorkoutData';
import { Import } from './views/Import';
import { TaggingTray } from './views/TaggingTray';
import { ExerciseList } from './views/ExerciseList';
import { SettingsView } from './views/Settings';
import { Dashboard } from './views/Dashboard';
import { Improvements } from './views/Improvements';
import { Compare } from './views/Compare';
import { Recovery } from './views/Recovery';
import { Recap } from './views/Recap';
import { HandoffReceiver } from './handoff/Receiver';
import { ExerciseDetail } from './views/ExerciseDetail';
import { SessionList } from './views/SessionList';
import { SessionDetail } from './views/SessionDetail';
import { ThemeControl } from './ui/ThemeControl';
import { UtilityNav } from './ui/UtilityNav';
import { ScopeControl } from './views/ScopeControl';
import { formatDate } from './format';
import { scopeFromParam, scopeToParam, type Scope } from './derive/buckets';
import { records } from './derive/records';
import { BrandMark, Wordmark } from './ui/BrandMark';
import { Badge, Notice } from './ui/primitives';
import {
  DEFAULT_ROUTE,
  DISABLED_HINT,
  MAIN_TABS,
  hashForRoute,
  routeFromHash,
  tabEnabled,
  type Route,
  type Tab,
} from './ui/tabs';

/**
 * The tabs the date range applies to. Import, the tray, Compare and Settings read the whole corpus,
 * and so does Recovery: it is about now, and needs the weeks before each recent session.
 */
const SCOPED_TABS: ReadonlySet<Tab> = new Set<Tab>(['dashboard', 'improvements', 'exercises', 'sessions', 'recap']);

function Shell() {
  const data = useWorkoutData();
  /**
   * ONE piece of navigation state, seeded from the URL hash. Tab and open lift
   * used to be separate, and the lift was never written to the hash -- so
   * opening one created no history entry and Back skipped the Exercises list.
   *
   * This is still not a router. There is one page and one piece of state; the
   * state just has an address now.
   */
  const [route, setRoute] = useState<Route>(() =>
    typeof window === 'undefined' ? DEFAULT_ROUTE : (routeFromHash(window.location.hash) ?? DEFAULT_ROUTE),
  );

  /**
   * True once this session has pushed a history entry of its own, which is what
   * makes `history.back()` safe for the in-app back link. Someone who landed
   * straight on `#exercises/Bench Press` -- a bookmark, a reload, a link -- has
   * nothing of ours behind them, so popping would eject them from the app.
   */
  const hasPushed = useRef(false);

  // Back and forward. Note the absent `if (next)`: an unrecognised or absent
  // hash resolves to DEFAULT_ROUTE rather than being ignored, so Back to a bare
  // /app.html shows what a cold load of /app.html shows instead of freezing.
  useEffect(() => {
    const onHash = () => setRoute(routeFromHash(window.location.hash) ?? DEFAULT_ROUTE);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Every day with a session, from the whole corpus: the range picker shows
  // what could be picked, which the current scope must not narrow.
  const sessionDays = useMemo(
    () => new Set(data.workouts.map((w) => formatDate(w.date))),
    [data.workouts],
  );
  // The newest record anywhere in the corpus, for the picker's "since last PR".
  const lastRecordAt = useMemo(() => {
    let last: Date | null = null;
    for (const e of records(data.sets)) if (last === null || e.date > last) last = e.date;
    return last;
  }, [data.sets]);

  /**
   * The hash is the range's home between sessions of looking: whatever it says
   * on mount, on Back and Forward, or in a pasted link is applied to the scope.
   * The comparison is on the printed form, so a scope that already matches
   * (the usual case, right after changeScope wrote it) does not re-set itself.
   */
  const rangeParam = route.range ?? null;
  const { scope, setScope } = data;
  useEffect(() => {
    if (scopeToParam(scope) !== rangeParam) setScope(scopeFromParam(rangeParam));
  }, [rangeParam, scope, setScope]);

  if (data.status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center gap-3 text-sm text-dim">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
        Loading your history...
      </div>
    );
  }

  const hasData = data.current !== null;
  /**
   * A fallback, not the mechanism. Every data-dependent tab is rendered disabled
   * below, so this cannot be reached by clicking -- it catches `hasData` going
   * false underneath a live tab, which is what "Reset everything" does.
   */
  const activeTab: Tab = tabEnabled(route.tab, hasData) ? route.tab : 'import';

  /**
   * The single place the hash is written, so the URL can never disagree with the
   * nav. Assigning a hash equal to the current one fires no `hashchange`, which
   * is what stops this looping -- and the same comparison records whether we
   * actually pushed an entry.
   */
  const goTo = (tab: Tab, detail: string | null = null) => {
    const range = scopeToParam(data.scope);
    setRoute({ tab, detail, ...(range ? { range } : {}) });
    if (typeof window === 'undefined') return;
    const next = hashForRoute(tab, detail, range);
    if (window.location.hash !== next) {
      hasPushed.current = true;
      window.location.hash = next;
    }
  };

  /**
   * A range change rewrites the hash in place rather than pushing: the picker
   * fires on every day clicked, and nobody wants to press Back through each.
   * `replaceState` fires no hashchange, so the route is updated by hand.
   */
  const changeScope = (next: Scope) => {
    data.setScope(next);
    const range = scopeToParam(next);
    setRoute((r) => ({ tab: r.tab, detail: r.detail, ...(range ? { range } : {}) }));
    if (typeof window === 'undefined') return;
    window.history.replaceState(null, '', hashForRoute(route.tab, route.detail, range));
  };

  const openExercise = (name: string) => goTo('exercises', name);
  const openSession = (id: string | null = null) => goTo('sessions', id);
  const select = (id: Tab) => goTo(id);

  /**
   * The in-app back link pops rather than pushes, so it undoes the step that
   * opened the lift instead of adding another -- otherwise browser Back would
   * appear to go forward, back onto the lift you just left.
   */
  const backToList = (tab: Tab) => () => {
    if (hasPushed.current && typeof window !== 'undefined') window.history.back();
    else goTo(tab);
  };

  const trayCount = data.unconfirmedCount;

  /**
   * The date range applies to the analytical tabs only. It is hidden, not
   * disabled, elsewhere: a range control on the Import page would imply the
   * import itself could be scoped.
   */
  const scoped = hasData && SCOPED_TABS.has(activeTab);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto w-full max-w-[100rem] px-4 sm:px-6">
          {/* Below sm the row wraps: brand and the two utility buttons on the first
              line, the range switch on a line of its own. Every phone-only class is
              a `max-sm:` one and the extra wrappers are `sm:contents` (no box at all),
              so from sm up this is the row it always was. */}
          <div className="flex h-14 items-center gap-3 max-sm:h-auto max-sm:min-h-14 max-sm:flex-wrap max-sm:gap-y-0">
            <div className="flex shrink-0 items-center gap-2.5">
              <BrandMark />
              <Wordmark />
            </div>

            <nav
              className="no-scrollbar ml-4 hidden h-14 min-w-0 items-center gap-1 overflow-x-auto lg:flex"
              aria-label="Sections"
            >
              {MAIN_TABS.map((t) => {
                const active = activeTab === t.id;
                const enabled = tabEnabled(t.id, hasData);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => select(t.id)}
                    disabled={!enabled}
                    title={enabled ? undefined : DISABLED_HINT}
                    aria-current={active ? 'page' : undefined}
                    className={
                      'relative flex h-14 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-sm font-medium transition-colors 2xl:px-3 ' +
                      // Not `pointer-events-none`: that would suppress the title
                      // tooltip, which is the only thing explaining the lock.
                      // `disabled` already blocks the click on its own.
                      'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-dim ' +
                      (active ? 'text-ink' : 'text-dim hover:text-ink')
                    }
                  >
                    {t.label}
                    {t.id === 'tray' && trayCount > 0 && (
                      <Badge tone="warn" className="num">
                        {trayCount}
                      </Badge>
                    )}
                    {/* The accent rail: sits exactly on the header border. */}
                    {active && (
                      <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-accent" />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* `contents` on phones: the children become items of the wrapping row above. */}
            <div className="ml-auto flex shrink-0 items-center gap-3 max-sm:contents">
              {scoped && (
                <div className="max-sm:order-last max-sm:w-full max-sm:pb-2 sm:contents">
                <ScopeControl
                  scope={data.scope}
                  onChange={changeScope}
                  dateRange={data.report.dateRange}
                  sessionDays={sessionDays}
                  lastRecordAt={lastRecordAt}
                  weekStartsOn={data.settings.weekStartsOn}
                />
                </div>
              )}
              <span className="hud-label hidden whitespace-nowrap 2xl:inline">local only</span>
              <div className="max-sm:ml-auto max-sm:flex sm:contents">
                <UtilityNav active={activeTab} onSelect={select} />
              </div>
              {/* The theme switch is also under Settings, which is where a phone finds it. */}
              <div className="max-sm:hidden sm:contents">
                <ThemeControl size="sm" />
              </div>
            </div>
          </div>

          {/* Below lg the tab rail becomes its own scrollable row. */}
          {/* It holds more tabs than a phone is wide, so the right edge fades to
              say there is more, and the current tab is brought into view. */}
          <TabRail active={activeTab}>
            {MAIN_TABS.map((t) => {
              const active = activeTab === t.id;
              const enabled = tabEnabled(t.id, hasData);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => select(t.id)}
                  disabled={!enabled}
                  title={enabled ? undefined : DISABLED_HINT}
                  aria-current={active ? 'page' : undefined}
                  className={
                    'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ' +
                    'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-dim ' +
                    (active ? 'bg-accent-bg text-accent-ink' : 'text-dim hover:text-ink')
                  }
                >
                  {t.label}
                  {t.id === 'tray' && trayCount > 0 && (
                    <Badge tone="warn" className="num">
                      {trayCount}
                    </Badge>
                  )}
                </button>
              );
            })}
          </TabRail>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 py-6 sm:px-6">
        <HandoffReceiver onImported={() => select('dashboard')} />
        {(data.warnings.length > 0 || data.metaIndex.issues.length > 0) && (
          <div className="mb-5 space-y-3">
            {data.warnings.length > 0 && (
              <Notice tone="warn" title="Some stored data could not be read and was reset">
                <ul className="mt-1 space-y-0.5">
                  {data.warnings.map((w, i) => (
                    <li key={i}>
                      <code className="num rounded bg-surface px-1">{w.key}</code>: {w.message}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}

            {data.metaIndex.issues.length > 0 && (
              <Notice tone="warn" title="Alias problems">
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {data.metaIndex.issues.map((iss, i) => (
                    <li key={i}>
                      {iss.kind === 'alias-cycle'
                        ? 'Cycle between: ' + iss.names.join(' -> ')
                        : iss.kind === 'alias-dangling'
                          ? iss.name + ' aliases "' + iss.target + '", which does not exist'
                          : iss.name + ' has an alias chain that is too deep'}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </div>
        )}

        {activeTab === 'dashboard' && (
          <Dashboard
            onSelectExercise={openExercise}
            onSelectSession={openSession}
            onGoToTray={() => select('tray')}
            onGoToImport={() => select('import')}
          />
        )}
        {activeTab === 'improvements' && <Improvements onSelectExercise={openExercise} />}
        {activeTab === 'recovery' && <Recovery onGoToTray={() => select('tray')} />}
        {activeTab === 'compare' && <Compare />}
        {activeTab === 'recap' && <Recap />}
        {activeTab === 'exercises' &&
          (route.detail ? (
            <ExerciseDetail
              name={route.detail}
              onBack={backToList('exercises')}
              onSelectExercise={openExercise}
              onSelectSession={openSession}
            />
          ) : (
            <ExerciseList onSelectExercise={openExercise} />
          ))}
        {activeTab === 'sessions' &&
          (route.detail ? (
            <SessionDetail
              workoutId={route.detail}
              onBack={backToList('sessions')}
              onSelectSession={openSession}
              onSelectExercise={openExercise}
            />
          ) : (
            <SessionList onSelectSession={openSession} onSelectExercise={openExercise} />
          ))}
        {activeTab === 'tray' && <TaggingTray />}
        {activeTab === 'import' && <Import />}
        {activeTab === 'settings' && <SettingsView />}
      </main>

      <footer className="mx-auto w-full max-w-[100rem] px-4 pb-8 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-4">
          <span className="hud-label">StrongInsight</span>
          <span className="text-xs text-faint">
            Every calculation runs in this browser. Your export is never uploaded.
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <WorkoutDataProvider>
      <Shell />
    </WorkoutDataProvider>
  );
}

/**
 * The tab rail below lg. Its own component so the "keep the current tab on
 * screen" effect has somewhere to live that no early return can skip.
 */
function TabRail({ active, children }: { active: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const rail = ref.current;
    const current = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !current) return;
    rail.scrollLeft = current.offsetLeft - (rail.clientWidth - current.offsetWidth) / 2;
  }, [active]);
  return (
    <nav
      ref={ref}
      className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto pb-2 pr-10 [mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)] lg:hidden"
      aria-label="Sections"
    >
      {children}
    </nav>
  );
}
