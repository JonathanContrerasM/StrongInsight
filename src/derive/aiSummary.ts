import type { WeightUnit } from '../model/types';
import type { Finding } from './insights';
import type { LiftStatus, LiftStatusSummary, MuscleSetsHistory } from './liftStatus';
import type { GroupFrequency } from './frequency';
import type { RecordEvent } from './records';
import { WEEKDAYS, monthLabel, type Recap } from './recap';

/**
 * The app's conclusions as plain text, for pasting into an AI assistant.
 *
 * It carries what was COMPUTED -- states, doses, records -- rather than raw
 * sets: a model given ten thousand rows does its own arithmetic and gets
 * bodyweight movements wrong in exactly the way this app exists to avoid. The
 * method notes at the end tell it what the numbers mean, so it does not
 * re-derive them badly.
 *
 * Nothing is sent anywhere. This builds a string; the view copies or saves it.
 * PURE, with the unit passed in so derive/ stays free of the format layer.
 */

export type SummaryInput = {
  recap: Recap;
  status: LiftStatusSummary;
  muscleSets: readonly MuscleSetsHistory[];
  frequency: readonly GroupFrequency[];
  /** Newest last, as `records()` returns them. */
  records: readonly RecordEvent[];
  findings: readonly Finding[];
  /** Latest recorded bodyweight in kg, or null when none was entered. */
  bodyweightKg: number | null;
  unit: WeightUnit;
};

const KG_TO_LB = 1 / 0.45359237;

function iso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

const STATE_TEXT: Record<LiftStatus['state'], string> = {
  regressing: 'going backwards',
  stalled: 'stalled',
  progressing: 'progressing',
  unclear: 'no clear trend',
  thin: 'too few sessions to judge',
};

const MUSCLE_TEXT: Record<string, string> = { back: 'upper back', 'lower-back': 'lower back' };

export const SUMMARY_PROMPT =
  'Below is a summary of my strength training, computed from my workout log. Act as an ' +
  'experienced, evidence-minded strength coach. Tell me the two or three changes most worth ' +
  'making over the next four weeks, and say which of the figures below each one rests on. ' +
  'Do not invent data that is not here, and ask me if something you need is missing.';

export function trainingSummary(input: SummaryInput): string {
  const { recap: r, unit } = input;
  const w = (kg: number | null, digits = 1) =>
    kg === null ? '-' : (unit === 'lb' ? kg * KG_TO_LB : kg).toFixed(digits) + ' ' + unit;
  const lines: string[] = [];
  const add = (...l: string[]) => lines.push(...l);

  add(SUMMARY_PROMPT, '', '# Training summary', '');
  add('Period: ' + iso(r.from) + ' to ' + iso(r.to) + '. Weights in ' + unit + '.', '');

  add('## Overview', '');
  add('- Sessions: ' + r.sessions + ' (' + r.sessionsPerWeek.toFixed(1) + ' a week on average, empty weeks included)');
  add('- Working sets: ' + r.sets + ' across ' + r.exercises + ' exercises');
  if (r.hours > 0) add('- Logged training time: ' + r.hours.toFixed(0) + ' hours');
  add('- Longest run of weeks with at least two sessions: ' + r.longestStreakWeeks);
  add('- Personal records set: ' + r.records);
  if (r.favouriteWeekday !== null) add('- Most common training day: ' + WEEKDAYS[r.favouriteWeekday]);
  if (r.busiestMonth) add('- Busiest month: ' + monthLabel(r.busiestMonth.start) + ' (' + r.busiestMonth.sessions + ' sessions)');
  add('- Bodyweight: ' + (input.bodyweightKg === null ? 'not recorded (bodyweight movements use an assumed value)' : w(input.bodyweightKg)));
  add('');

  const called = input.status.lifts.filter((l) => l.state !== 'thin');
  if (called.length > 0) {
    add('## Lifts over the last 12 weeks', '');
    add('| Lift | State | Estimated 1RM, start to end | Last best set | Sessions |');
    add('|---|---|---|---|---|');
    for (const l of called) {
      const top = l.top
        ? (l.top.bodyweightRelative
            ? 'bodyweight' + (l.top.loggedKg ? ' + ' + w(l.top.loggedKg) : '')
            : w(l.top.loggedKg)) + ' x ' + Math.round(l.top.reps)
        : '-';
      add(
        '| ' + l.name + ' | ' + STATE_TEXT[l.state] + ' | ' + w(l.fromKg) + ' to ' + w(l.toKg) +
          (l.metric === 'index' ? ' (high-rep index)' : '') + ' | ' + top + ' | ' + l.sessions + ' |',
      );
    }
    add('');
  }
  const thin = input.status.lifts.filter((l) => l.state === 'thin');
  if (thin.length > 0) {
    add('Also trained, too rarely to judge: ' + thin.map((l) => l.name).join(', ') + '.', '');
  }

  if (input.muscleSets.length > 0) {
    add('## Weekly hard sets per muscle', '');
    add('| Muscle | Last 4 weeks (avg/week) | 4 weeks before |');
    add('|---|---|---|');
    for (const m of input.muscleSets) {
      add('| ' + (MUSCLE_TEXT[m.muscle] ?? m.muscle) + ' | ' + m.recent.toFixed(1) + ' | ' + m.prior.toFixed(1) + ' |');
    }
    add('');
  }

  const trained = input.frequency.filter((f) => f.sessions > 0);
  if (trained.length > 0) {
    add('## How often each group is trained', '');
    for (const f of trained) {
      add(
        '- ' + f.group + ': ' + f.sessionsPerWeek.toFixed(1) + ' sessions a week' +
          (f.medianGapDays === null ? '' : ', usually ' + f.medianGapDays + ' days apart') +
          (f.daysSince === null ? '' : ', last trained ' + f.daysSince + ' days before the final session'),
      );
    }
    add('');
  }

  const recent = input.records.slice(-10).reverse();
  if (recent.length > 0) {
    add('## Most recent personal records', '');
    for (const e of recent) {
      const what =
        e.kind === 'reps-at-load'
          ? e.value + ' reps at ' + w(e.loadKg ?? null) + ' (was ' + e.previous + ')'
          : (e.kind === 'e1rm' ? 'estimated 1RM ' : 'load ') + w(e.value) + ' (was ' + w(e.previous) + ')';
      add('- ' + iso(e.date) + ' ' + e.exercise + ': ' + what + (e.bodyweightDriven ? ' [driven by a bodyweight change]' : ''));
    }
    add('');
  }

  if (input.findings.length > 0) {
    add('## Patterns that survived a significance test', '');
    for (const f of input.findings) add('- ' + f.title + '. ' + f.detail);
    add('');
  }

  add('## How these numbers were computed', '');
  add('- Bodyweight movements (pull ups, dips, push ups) count bodyweight plus any added load as the load.');
  add('- Estimated 1RM uses the Epley formula on sets of 12 reps or fewer; a lift only trained above that is tracked by the same formula as a trend index and marked as such.');
  add('- A lift state is only given when the 12-week change is larger than session-to-session noise and at least 2.5% of the lift.');
  add('- A hard set counts 1 for the main muscle and 0.5 for each assisting muscle; warm-ups and sets far from failure count for less.');
  add('- Personal records exclude each exercise\'s first session, which has nothing to beat.');

  return lines.join('\n') + '\n';
}
