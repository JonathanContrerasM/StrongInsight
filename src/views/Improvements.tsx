import { useMemo } from 'react';
import { useWorkoutData } from '../store/useWorkoutData';
import { useAnalytics } from '../store/useAnalytics';
import type { Finding, FindingFamily, FindingKind, FindingSet } from '../derive/insights';
import {
  STATUS_WINDOW_DAYS,
  liftStatuses,
  nextLoadKg,
  weeklySetsHistory,
  type LiftState,
  type LiftStatus,
} from '../derive/liftStatus';
import { WEEKLY_SETS_TARGET, fatigueStimuli } from '../derive/recovery';
import type { WeightUnit } from '../model/types';
import { formatDate, formatWeight } from '../format';
import { Badge, Card, CollapsibleSection, EmptyState, Notice, Tile, type Tone } from '../ui/primitives';
import { ChartCard, UnverifiedChip } from '../charts/parts';
import { Sparkline, WeekdayBars } from '../viz/Insights';
import { WeeklySetsTrend } from '../viz/WeeklySetsTrend';

/**
 * What to work on.
 *
 * Three layers, most actionable first:
 *
 *  1. Every lift being trained now, with one state and -- where the state calls
 *     for it -- one concrete next step (`derive/liftStatus`).
 *  2. Weekly hard sets per muscle over time, the dose the Recovery tab shows for
 *     the latest week only.
 *  3. The tested patterns across the whole history (`derive/insights`), with
 *     their evidence. These used to be the whole tab. They are honest and they
 *     are rarely something to act on, so they sit underneath.
 */

const FAMILY_LABEL: Record<FindingFamily, string> = {
  consistency: 'Consistency',
  progression: 'Records',
  neglect: 'Neglect and balance',
};

const FAMILY_BLURB: Record<FindingFamily, string> = {
  consistency: 'How reliably the training actually happens.',
  progression: 'How often personal records are still being set.',
  neglect: 'Work that has quietly fallen out of the rotation.',
};

const FAMILY_ORDER: FindingFamily[] = ['consistency', 'progression', 'neglect'];

/** Per-lift trend findings: the status cards above say the same thing with a next step. */
const SUPERSEDED: ReadonlySet<FindingKind> = new Set<FindingKind>([
  'stalled-lift',
  'regressed-lift',
  'progressing-lift',
]);

const STATE_LABEL: Record<LiftState, string> = {
  regressing: 'Going backwards',
  stalled: 'Stalled',
  progressing: 'Progressing',
  unclear: 'No clear trend',
  thin: 'Too few sessions',
};

const STATE_TONE: Record<LiftState, Tone> = {
  regressing: 'danger',
  stalled: 'warn',
  progressing: 'good',
  unclear: 'neutral',
  thin: 'neutral',
};

export function Improvements({ onSelectExercise }: { onSelectExercise?: (name: string) => void }) {
  const data = useWorkoutData();
  const a = useAnalytics({ granularity: 'week', groupBy: 'muscle' });
  const unit = data.settings.displayUnit;

  const status = useMemo(() => liftStatuses(a.sets, a.lookup), [a.sets, a.lookup]);
  const setsHistory = useMemo(
    () => (status.asOf ? weeklySetsHistory(fatigueStimuli(a.sets, a.lookup), status.asOf) : []),
    [a.sets, a.lookup, status.asOf],
  );

  if (data.current === null) {
    return <EmptyState title="Nothing imported yet">Import a CSV to see what to work on.</EmptyState>;
  }

  const insights: FindingSet = {
    ...a.insights,
    findings: a.insights.findings.filter((f) => !SUPERSEDED.has(f.kind)),
    positives: a.insights.positives.filter((f) => !SUPERSEDED.has(f.kind)),
  };
  const clear = insights.findings.filter((f) => f.confidence === 'clear');
  const suggestive = insights.findings.filter((f) => f.confidence === 'suggestive');

  const attention = status.lifts.filter((l) => l.state === 'regressing' || l.state === 'stalled');
  const progressing = status.lifts.filter((l) => l.state === 'progressing');
  const uncalled = status.lifts.filter((l) => l.state === 'unclear' || l.state === 'thin');
  const weeks = Math.round(STATUS_WINDOW_DAYS / 7);

  return (
    <div className="space-y-8">
      <CollapsibleSection
        id="improvements.lifts"
        label="Your lifts, right now"
        className="space-y-4"
        actions={<UnverifiedChip unconfirmed={a.unconfirmedSets} total={a.sets.length} onClick={undefined} />}
      >
        <p className="-mt-1 max-w-3xl text-xs leading-relaxed text-dim">
          Every lift trained in the {weeks} weeks before{' '}
          <span className="num text-ink">{formatDate(status.asOf)}</span>, judged on its best set per
          session. A state is only given when the change is both larger than session-to-session noise
          and at least 2.5% of the lift; the rest are listed as not called.
        </p>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile
            label="Going backwards"
            value={status.counts.regressing}
            size="lg"
            tone={status.counts.regressing > 0 ? 'danger' : 'neutral'}
          />
          <Tile
            label="Stalled"
            value={status.counts.stalled}
            size="lg"
            tone={status.counts.stalled > 0 ? 'warn' : 'neutral'}
          />
          <Tile
            label="Progressing"
            value={status.counts.progressing}
            size="lg"
            tone={status.counts.progressing > 0 ? 'good' : 'neutral'}
          />
          <Tile
            label="Not called"
            value={uncalled.length}
            hint="no clear trend, or too few sessions"
            size="lg"
          />
        </div>

        {status.lifts.length === 0 && (
          <EmptyState title="No lift has been trained recently enough to judge.">
            Nothing with a usable load in the {weeks} weeks before the last session in this range.
          </EmptyState>
        )}

        {attention.length === 0 && status.lifts.length > 0 && (
          <Notice tone="good" title="Nothing is stuck or sliding.">
            No lift you are training has provably stalled or gone backwards in the last {weeks} weeks.
          </Notice>
        )}

        {attention.length > 0 && (
          <div className="space-y-3">
            {attention.map((l) => (
              <LiftCard key={l.name} lift={l} unit={unit} onSelectExercise={onSelectExercise} />
            ))}
          </div>
        )}

        {progressing.length > 0 && (
          <Card title="Progressing" subtitle="Leave these alone. The next rung is listed so you know what to aim at.">
            <ul className="divide-y divide-line">
              {progressing.map((l) => (
                <li key={l.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                  <LiftName lift={l} onSelectExercise={onSelectExercise} />
                  <span className="num text-good">
                    +{formatWeight(l.perMonthKg, unit)} a month
                  </span>
                  <span className="text-xs text-dim">{adviceText(l, unit)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {uncalled.length > 0 && (
          <details className="rounded-lg border border-line bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              {uncalled.length} {uncalled.length === 1 ? 'lift' : 'lifts'} not called
            </summary>
            <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs text-dim sm:grid-cols-2 lg:grid-cols-3">
              {uncalled.map((l) => (
                <li key={l.name} className="flex justify-between gap-3">
                  <LiftName lift={l} onSelectExercise={onSelectExercise} small />
                  <span className="shrink-0 text-faint">
                    {l.state === 'thin'
                      ? l.sessions + (l.sessions === 1 ? ' session' : ' sessions')
                      : 'no clear trend'}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CollapsibleSection>

      <CollapsibleSection id="improvements.volume" label="Weekly sets per muscle">
        <ChartCard
          title="Hard sets a week, over the last twelve weeks"
          subtitle={
            'One set for the main muscle and half for each assisting one, warm-ups and easy sets discounted: the same count as the Recovery tab. Bars are green inside the ' +
            WEEKLY_SETS_TARGET.low + '–' + WEEKLY_SETS_TARGET.high + ' guide band, grey below it, amber above.'
          }
          note="The band is a commonly cited range for muscle growth, not a rule. A muscle you are maintaining can sit below it on purpose."
        >
          <WeeklySetsTrend rows={setsHistory} />
        </ChartCard>
      </CollapsibleSection>

      <CollapsibleSection
        id="improvements.overview"
        label="Patterns across your history"
      >
        <p className="-mt-1 mb-3 max-w-3xl text-xs leading-relaxed text-dim">
          Slower-moving observations about consistency, records and balance, each tested against
          chance. Worth a look now and then; rarely something to act on this week.
        </p>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile label="Clear findings" value={clear.length} size="lg" tone="accent" />
          <Tile label="Suggestive" value={suggestive.length} hint="weaker evidence" />
          <Tile label="Patterns tested" value={insights.testsRun} />
          <Tile
            label="Below the noise floor"
            value={insights.suppressed}
            hint="tested, too weak to report"
          />
        </div>
      </CollapsibleSection>

      {insights.findings.length === 0 && (
        <Notice tone="good" title="Nothing stands out.">
          {insights.testsRun > 0
            ? insights.testsRun +
              ' patterns were tested and none of them cleared the evidence bar. That is a ' +
              'result, not an absence of one.'
            : 'There is not enough history yet to test anything meaningful.'}
        </Notice>
      )}

      {FAMILY_ORDER.map((family) => {
        const inFamily = insights.findings.filter((f) => f.family === family);
        if (inFamily.length === 0) return null;
        return (
          <CollapsibleSection
            key={family}
            id={'improvements.' + family}
            label={FAMILY_LABEL[family]}
            className="space-y-3"
          >
            <p className="-mt-1 text-xs text-dim">{FAMILY_BLURB[family]}</p>
            <div className="space-y-3">
              {inFamily.map((f) => (
                <FindingCard
                  key={f.id}
                  finding={f}
                  weekStartsOn={data.settings.weekStartsOn}
                  onSelectExercise={onSelectExercise}
                />
              ))}
            </div>
          </CollapsibleSection>
        );
      })}

      {insights.positives.length > 0 && (
        <CollapsibleSection id="improvements.going-well" label="Going well" className="space-y-3">
          <p className="-mt-1 text-xs text-dim">
            The same tests, in the direction nobody needs to fix. Held to the same evidence bar as
            everything above, so this is not the soft-focus version of the page.
          </p>
          <div className="space-y-3">
            {insights.positives.map((f) => (
              <FindingCard
                key={f.id}
                finding={f}
                weekStartsOn={data.settings.weekStartsOn}
                onSelectExercise={onSelectExercise}
                positive
              />
            ))}
          </div>
        </CollapsibleSection>
      )}

      <Methodology insights={insights} />
    </div>
  );
}

function LiftName({
  lift,
  onSelectExercise,
  small = false,
}: {
  lift: LiftStatus;
  onSelectExercise?: (name: string) => void;
  small?: boolean;
}) {
  const cls = small ? 'truncate text-left text-dim hover:text-accent-ink' : 'text-left font-medium text-ink hover:text-accent-ink';
  if (!onSelectExercise) return <span className={cls}>{lift.name}</span>;
  return (
    <button type="button" className={cls} onClick={() => onSelectExercise(lift.name)}>
      {lift.name}
    </button>
  );
}

/** "100.0 kg", "bodyweight + 20.0 kg" or "bodyweight": the load as the lifter thinks of it. */
function loggedLoad(lift: LiftStatus, unit: WeightUnit, kg = lift.top?.loggedKg ?? null): string {
  if (!lift.top) return '-';
  if (!lift.top.bodyweightRelative) return formatWeight(kg, unit);
  return kg ? 'bodyweight + ' + formatWeight(kg, unit) : 'bodyweight';
}

/** The next step, in the lifter's own numbers. Empty when the state calls for none. */
export function adviceText(lift: LiftStatus, unit: WeightUnit): string {
  const top = lift.top;
  const advice = lift.advice;
  if (!top || advice.kind === 'none') return '';
  const logged = top.loggedKg ?? 0;
  const step = (kg: number) => nextLoadKg(Math.max(kg, 1), lift.equipment, unit);
  switch (advice.kind) {
    case 'add-reps':
      return (
        'Stay at ' + loggedLoad(lift, unit) + ' and build from ' + advice.fromReps + ' to ' +
        advice.toReps + ' reps before adding weight.'
      );
    case 'add-load': {
      if (top.bodyweightRelative && !logged) {
        return (
          'You are getting ' + advice.reps + ' reps at bodyweight: add a little external load and work back up from ' +
          advice.backToReps + ' reps.'
        );
      }
      return (
        'Go up to ' + loggedLoad(lift, unit, step(logged)) + ' and work back up from ' +
        advice.backToReps + ' reps.'
      );
    }
    case 'train-more':
      return (
        'You trained it ' + advice.recentSessions + (advice.recentSessions === 1 ? ' time' : ' times') +
        ' in the last four weeks against ' + advice.priorSessions +
        ' in the four before. Get the frequency back before changing anything else.'
      );
    case 'ease-off':
      return top.bodyweightRelative && !logged
        ? 'You are training it as often as before, so this reads as fatigue: halve the sets for a week, then build back.'
        : 'You are training it as often as before, so this reads as fatigue: take a week at about ' +
            loggedLoad(lift, unit, logged * 0.9) + ', then build back.';
    case 'keep':
      return 'Next: ' + loggedLoad(lift, unit) + ' × ' + advice.nextReps + ', or ' +
        (top.bodyweightRelative && !logged ? 'a little added load' : loggedLoad(lift, unit, step(logged))) +
        ' × ' + Math.round(top.reps) + '.';
  }
}

function LiftCard({
  lift: l,
  unit,
  onSelectExercise,
}: {
  lift: LiftStatus;
  unit: WeightUnit;
  onSelectExercise?: (name: string) => void;
}) {
  const weeks = Math.max(1, Math.round(l.spanDays / 7));
  const what = l.metric === 'e1rm' ? 'Estimated 1RM' : 'Strength index';
  const change = l.changeKg ?? 0;
  const summary =
    l.state === 'stalled'
      ? what + ' has sat at about ' + formatWeight(l.toKg, unit) + ' for ' + weeks + ' weeks (' +
        (change >= 0 ? '+' : '−') + formatWeight(Math.abs(change), unit) + ' across ' + l.sessions + ' sessions).'
      : what + ' went from ' + formatWeight(l.fromKg, unit) + ' to ' + formatWeight(l.toKg, unit) +
        ' over ' + weeks + ' weeks and ' + l.sessions + ' sessions (' +
        ((l.changeFraction ?? 0) * 100).toFixed(1) + '%).';
  const advice = adviceText(l, unit);

  return (
    <Card rail>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">
            <LiftName lift={l} onSelectExercise={onSelectExercise} />
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-dim">{summary}</p>
        </div>
        <Badge tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Badge>
      </div>

      {advice !== '' && (
        <p className="mt-3 max-w-2xl rounded-md bg-accent-bg px-3 py-2 text-sm text-ink">
          <span className="hud-label mr-2">Next</span>
          {advice}
        </p>
      )}

      <div className="mt-3">
        <Sparkline values={l.series} trend={l.trend ?? undefined} label={l.name + ', best set per session'} />
      </div>

      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2 text-xs">
        {l.top && (
          <div className="flex gap-1.5">
            <dt className="text-faint">last best set</dt>
            <dd className="num text-ink">
              {loggedLoad(l, unit)} × {Math.round(l.top.reps)}
            </dd>
          </div>
        )}
        <div className="flex gap-1.5">
          <dt className="text-faint">last trained</dt>
          <dd className="num text-ink">{formatDate(l.lastDate)}</dd>
        </div>
        {l.z !== null && (
          <div className="flex gap-1.5">
            <dt className="text-faint">strength of evidence</dt>
            <dd className="num text-ink">{Math.abs(l.z).toFixed(1)}&sigma;</dd>
          </div>
        )}
        {l.metric === 'index' && (
          <div className="flex gap-1.5">
            <dt className="text-faint">note</dt>
            <dd className="text-dim">trained above 12 reps, so this is a trend marker, not a true 1RM</dd>
          </div>
        )}
      </dl>
    </Card>
  );
}

function FindingCard({
  finding: f,
  weekStartsOn,
  onSelectExercise,
  positive = false,
}: {
  finding: Finding;
  weekStartsOn: 0 | 1;
  onSelectExercise?: (name: string) => void;
  /** A "going well" card: no rail, and the confidence badge reads good rather than warn. */
  positive?: boolean;
}) {
  const clickable = f.subject !== undefined && onSelectExercise !== undefined;
  return (
    <Card rail={!positive && f.confidence === 'clear'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">
            {clickable ? (
              <button
                type="button"
                className="text-left hover:text-accent-ink"
                onClick={() => onSelectExercise?.(f.subject as string)}
              >
                {f.title}
              </button>
            ) : (
              f.title
            )}
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-dim">{f.detail}</p>
        </div>
        <Badge tone={f.confidence !== 'clear' ? 'neutral' : positive ? 'good' : 'warn'}>
          {f.confidence === 'clear' ? 'clear' : 'suggestive'}
        </Badge>
      </div>

      {f.chart && (
        <div className="mt-3">
          {f.chart.type === 'weekday' ? (
            <WeekdayBars
              rates={f.chart.rates}
              overall={f.chart.overall}
              flagged={f.chart.flagged}
              weekStartsOn={weekStartsOn}
            />
          ) : (
            <Sparkline
              values={f.chart.values}
              trend={f.chart.trend ?? undefined}
              label={f.title}
            />
          )}
        </div>
      )}

      <Evidence finding={f} />
    </Card>
  );
}

/**
 * The arithmetic behind the claim, stated plainly.
 *
 * A finding the reader cannot audit is an assertion. `z` and the family size are
 * shown because together they are the whole argument: a z of 2.7 means one thing
 * on its own and another as the best of thirty-four tries.
 */
function Evidence({ finding: f }: { finding: Finding }) {
  const e = f.evidence;
  return (
    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2 text-xs">
      {e.z === null ? (
        <div className="flex gap-1.5">
          <dt className="text-faint">basis</dt>
          <dd className="text-dim">measured directly, not inferred</dd>
        </div>
      ) : (
        <>
          <div className="flex gap-1.5">
            <dt className="text-faint">strength</dt>
            <dd className="num text-ink">{Math.abs(e.z).toFixed(1)}&sigma;</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-faint">tested against</dt>
            <dd className="num text-ink">
              {e.familySize} {e.familySize === 1 ? 'pattern' : 'patterns'}
            </dd>
          </div>
        </>
      )}
      <div className="flex gap-1.5">
        <dt className="text-faint">sample</dt>
        <dd className="num text-ink">{e.n}</dd>
      </div>
    </dl>
  );
}

/** Why the tab is quiet where it is quiet. */
function Methodology({ insights }: { insights: FindingSet }) {
  const skipped = [...new Set(insights.skippedRules)];
  return (
    <CollapsibleSection id="improvements.method" label="How this was decided" className="space-y-3">
      <Card>
        <p className="max-w-2xl text-xs leading-relaxed text-dim">
          Searching enough patterns guarantees finding one. Of{' '}
          <span className="num text-ink">{insights.testsRun}</span> patterns tested,{' '}
          <span className="num text-ink">{insights.suppressed}</span> were too weak to
          distinguish from chance and are not shown, and{' '}
          <span className="num text-ink">{insights.notAdverse}</span> came back with nothing
          wrong
          {insights.positives.length > 0 && (
            <>
              , of which <span className="num text-ink">{insights.positives.length}</span>{' '}
              cleared the bar in the good direction and are listed under Going well
            </>
          )}
          . A finding is marked <strong className="text-ink">clear</strong> only if it
          survives a correction for how many patterns were searched alongside it;{' '}
          <strong className="text-ink">suggestive</strong> ones clear the ordinary bar but not
          that one, and are worth a look rather than an action.
        </p>
        {skipped.length > 0 && (
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-dim">
            Not enough data to run: <span className="text-ink">{skipped.join(', ')}</span>.
          </p>
        )}
      </Card>
    </CollapsibleSection>
  );
}
