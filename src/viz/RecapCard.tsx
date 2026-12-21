import { forwardRef } from 'react';
import type { WeightUnit } from '../model/types';
import { WEEKDAYS, monthLabel, recapTitle, type Recap } from '../derive/recap';
import { formatDate, formatVolume, formatWeight } from '../format';

/**
 * The shareable card: one stretch of training on a 4:5 portrait.
 *
 * It is a single self-contained SVG on purpose. That is what lets the same
 * element be shown in the page, saved as a vector, and rasterised to a PNG
 * without a canvas drawing routine that would have to be kept in step by hand.
 * Two consequences for anyone editing it:
 *
 *  - Colour is only ever a `var(--c-*)` token in a `fill` or `stroke`
 *    ATTRIBUTE. `svgToPngBlob` resolves those to real colours before
 *    rasterising, because an SVG drawn into an image cannot see the page's
 *    stylesheet. A Tailwind class here would export as black.
 *  - Text does not wrap or measure itself, so every string that can be long is
 *    clipped by `clip()` to a length that fits its column.
 */

export const RECAP_WIDTH = 1080;
export const RECAP_HEIGHT = 1350;

const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const INK = 'var(--c-ink)';
const DIM = 'var(--c-ink-dim)';
const FAINT = 'var(--c-ink-faint)';
const ACCENT = 'var(--c-accent)';
const ACCENT_INK = 'var(--c-accent-ink)';
const LINE = 'var(--c-border)';
const SUNKEN = 'var(--c-surface-sunken)';

function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…';
}

function Stat({ x, y, value, label, accent = false }: { x: number; y: number; value: string; label: string; accent?: boolean }) {
  return (
    <g>
      <text x={x} y={y} fontSize={92} fontWeight={800} fill={accent ? ACCENT_INK : INK} letterSpacing={-2}>
        {value}
      </text>
      <text x={x} y={y + 46} fontSize={26} fontWeight={600} fill={DIM} letterSpacing={3}>
        {label.toUpperCase()}
      </text>
    </g>
  );
}

function Small({ x, y, value, label }: { x: number; y: number; value: string; label: string }) {
  return (
    <g>
      <text x={x} y={y} fontSize={46} fontWeight={700} fill={INK}>
        {value}
      </text>
      <text x={x} y={y + 34} fontSize={22} fontWeight={600} fill={FAINT} letterSpacing={2}>
        {label.toUpperCase()}
      </text>
    </g>
  );
}

export const RecapCard = forwardRef<SVGSVGElement, { recap: Recap; unit: WeightUnit }>(function RecapCard(
  { recap: r, unit },
  ref,
) {
  const left = 84;
  const mid = 580;
  const right = RECAP_WIDTH - 84;

  const highlights: Array<{ label: string; main: string; sub: string }> = [];
  if (r.heaviest) {
    highlights.push({
      label: 'Heaviest set',
      main: formatWeight(r.heaviest.loadKg, unit) + ' × ' + Math.round(r.heaviest.reps),
      sub: clip(r.heaviest.name, 30) + (r.heaviest.parts ? ' · bodyweight counted' : ''),
    });
  }
  if (r.biggestGain) {
    highlights.push({
      label: 'Biggest gain · est. 1RM',
      main: '+' + (r.biggestGain.fraction * 100).toFixed(0) + '%',
      sub:
        clip(r.biggestGain.name, 22) + ' · ' + formatWeight(r.biggestGain.fromKg, unit, 0) + ' → ' +
        formatWeight(r.biggestGain.toKg, unit, 0),
    });
  }

  const footer = [
    r.favouriteWeekday !== null ? WEEKDAYS[r.favouriteWeekday] + 's are your day' : null,
    r.busiestMonth ? 'busiest month ' + monthLabel(r.busiestMonth.start) : null,
  ].filter((x): x is string => x !== null);

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={'0 0 ' + RECAP_WIDTH + ' ' + RECAP_HEIGHT}
      width="100%"
      role="img"
      aria-label={'Training recap, ' + recapTitle(r)}
      fontFamily={FONT}
      style={{ display: 'block', height: 'auto' }}
    >
      <rect width={RECAP_WIDTH} height={RECAP_HEIGHT} fill="var(--c-surface)" />
      <rect width={RECAP_WIDTH} height={14} fill={ACCENT} />

      {/* Masthead */}
      <g>
        <rect x={left} y={78} width={8} height={30} fill={ACCENT} />
        <rect x={left + 14} y={66} width={8} height={42} fill={ACCENT} />
        <rect x={left + 28} y={52} width={8} height={56} fill={ACCENT} />
        <text x={left + 56} y={104} fontSize={30} fontWeight={800} fill={INK} letterSpacing={7}>
          STRONGINSIGHT
        </text>
        <text x={right} y={104} fontSize={26} fontWeight={600} fill={FAINT} textAnchor="end" letterSpacing={3}>
          TRAINING RECAP
        </text>
      </g>

      <text x={left} y={292} fontSize={recapTitle(r).length > 8 ? 84 : 168} fontWeight={800} fill={INK} letterSpacing={-4}>
        {recapTitle(r)}
      </text>
      <text x={left} y={346} fontSize={28} fill={DIM}>
        {formatDate(r.from) + '  →  ' + formatDate(r.to) + '  ·  ' + r.trainedDays + ' days trained'}
      </text>

      <line x1={left} x2={right} y1={398} y2={398} stroke={LINE} strokeWidth={2} />

      <Stat x={left} y={510} value={r.sessions.toLocaleString('en-US')} label="Sessions" accent />
      <Stat x={mid} y={510} value={formatVolume(r.volumeKg, unit)} label="Total volume" />
      <Stat x={left} y={690} value={r.sets.toLocaleString('en-US')} label="Working sets" />
      <Stat x={mid} y={690} value={r.records.toLocaleString('en-US')} label="Personal records" />

      <rect x={left} y={778} width={right - left} height={128} rx={18} fill={SUNKEN} />
      <Small x={left + 36} y={840} value={r.sessionsPerWeek.toFixed(1)} label="Sessions a week" />
      <Small
        x={left + 350}
        y={840}
        value={r.longestStreakWeeks + (r.longestStreakWeeks === 1 ? ' week' : ' weeks')}
        label="Longest streak"
      />
      <Small
        x={left + 660}
        y={840}
        value={r.hours > 0 ? Math.round(r.hours) + ' h' : String(r.exercises)}
        label={r.hours > 0 ? 'Hours trained' : 'Exercises'}
      />

      {/* Most trained, left; highlights, right. */}
      <text x={left} y={978} fontSize={24} fontWeight={700} fill={FAINT} letterSpacing={3}>
        MOST TRAINED
      </text>
      <text x={mid - 50} y={978} fontSize={24} fontWeight={700} fill={FAINT} letterSpacing={3} textAnchor="end">
        SETS
      </text>
      {r.topLifts.map((l, i) => (
        <g key={l.name}>
          <text x={left} y={1032 + i * 58} fontSize={30} fontWeight={600} fill={INK}>
            {clip(l.name, 23)}
          </text>
          <text x={mid - 50} y={1032 + i * 58} fontSize={28} fill={DIM} textAnchor="end">
            {String(l.sets)}
          </text>
        </g>
      ))}

      {highlights.map((h, i) => (
        <g key={h.label}>
          <text x={mid} y={978 + i * 124} fontSize={24} fontWeight={700} fill={FAINT} letterSpacing={3}>
            {h.label.toUpperCase()}
          </text>
          <text x={mid} y={1030 + i * 124} fontSize={44} fontWeight={800} fill={i === 1 ? ACCENT_INK : INK}>
            {h.main}
          </text>
          <text x={mid} y={1064 + i * 124} fontSize={22} fill={DIM}>
            {h.sub}
          </text>
        </g>
      ))}

      <line x1={left} x2={right} y1={1244} y2={1244} stroke={LINE} strokeWidth={2} />
      <text x={left} y={1294} fontSize={24} fill={DIM}>
        {clip(footer.join('  ·  '), 60)}
      </text>
      <text x={right} y={1294} fontSize={22} fill={FAINT} textAnchor="end">
        computed on my own device
      </text>
    </svg>
  );
});
