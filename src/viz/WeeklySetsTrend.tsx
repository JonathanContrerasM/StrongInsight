import { FATIGUE, GOOD, MUTED } from '../charts/colour';
import { NotEnoughData } from '../charts/parts';
import { WEEKLY_SETS_TARGET, volumeStatus, type VolumeStatus } from '../derive/recovery';
import type { MuscleSetsHistory } from '../derive/liftStatus';
import { MUSCLE_LABEL } from './bodyRegions';

/**
 * Weekly hard sets per muscle, week by week.
 *
 * The Recovery tab draws the latest week against the 10-20 guide band; this is
 * the same count over time, so one light week does not read as a shortfall and
 * a slow drift does not hide behind a normal-looking latest bar. Each bar is
 * coloured by where THAT week fell, with the same three fills Recovery uses.
 *
 * Plain HTML bars, like WeeklySetsChart: one row per muscle on a shared scale.
 */

const FILL: Record<VolumeStatus, string> = {
  under: MUTED,
  in: GOOD,
  over: FATIGUE[2],
};

const STATUS_TEXT: Record<VolumeStatus, string> = {
  under: 'below the band',
  in: 'in the band',
  over: 'above the band',
};

export function WeeklySetsTrend({ rows }: { rows: readonly MuscleSetsHistory[] }) {
  if (rows.length === 0) return <NotEnoughData need="Nothing trained in this window." />;

  const max = Math.max(WEEKLY_SETS_TARGET.high, ...rows.flatMap((r) => r.weeks));
  const cols = 'grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-3';

  return (
    <div className="space-y-1">
      <div className={cols + ' pb-1'}>
        <span />
        <span className="hud-label">{rows[0]?.weeks.length ?? 0} weeks, oldest first</span>
        <span className="hud-label text-right">4-wk avg</span>
        <span className="hud-label text-right">vs prior 4</span>
      </div>
      {rows.map((r) => {
        const delta = r.recent - r.prior;
        return (
          <div
            key={r.muscle}
            className={cols}
            title={
              MUSCLE_LABEL[r.muscle] + ': ' + r.recent.toFixed(1) + ' hard sets a week over the last four weeks, ' +
              STATUS_TEXT[r.status] + '; ' + r.prior.toFixed(1) + ' over the four before'
            }
          >
            <span className="truncate text-xs text-dim">{MUSCLE_LABEL[r.muscle]}</span>
            <span className="flex h-7 items-end gap-0.5" aria-hidden>
              {r.weeks.map((v, i) => (
                <span
                  key={i}
                  className="min-w-0 flex-1 rounded-sm"
                  style={{
                    // An empty week keeps a hairline, so a gap reads as a gap and not as missing data.
                    height: v > 0 ? Math.max(8, (v / max) * 100) + '%' : '2px',
                    background: v > 0 ? FILL[volumeStatus(v)] : MUTED,
                    opacity: v > 0 ? 1 : 0.5,
                  }}
                />
              ))}
            </span>
            <span className="num text-right text-xs text-ink">{r.recent.toFixed(1)}</span>
            <span className={'num text-right text-xs ' + (Math.abs(delta) < 0.5 ? 'text-faint' : 'text-dim')}>
              {Math.abs(delta) < 0.5 ? 'steady' : (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(1)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
