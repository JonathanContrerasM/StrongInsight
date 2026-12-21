import { useMemo, useRef, useState } from 'react';
import { useWorkoutData } from '../store/useWorkoutData';
import { useAnalytics } from '../store/useAnalytics';
import { recap, recapTitle } from '../derive/recap';
import { liftStatuses, weeklySetsHistory } from '../derive/liftStatus';
import { fatigueStimuli } from '../derive/recovery';
import { trainingSummary } from '../derive/aiSummary';
import { RECAP_HEIGHT, RECAP_WIDTH, RecapCard } from '../viz/RecapCard';
import { downloadBlob, downloadText, slugify, svgMarkup, svgToPngBlob } from '../ui/download';
import { Button, Card, CollapsibleSection, EmptyState, Notice } from '../ui/primitives';
import { describeScope } from './ScopeControl';

/**
 * Two ways to take the analysis out of the app: a card to show people, and a
 * text summary to hand an AI assistant.
 *
 * Both follow the date range in the header, so "my 2026" is the range control's
 * year chip and nothing here needs its own picker. Neither sends anything: the
 * image is drawn and saved in the browser, and the summary is copied to the
 * clipboard for the reader to paste wherever they choose.
 */
export function Recap() {
  const data = useWorkoutData();
  const a = useAnalytics({ granularity: 'week', groupBy: 'muscle' });
  const unit = data.settings.displayUnit;
  const cardRef = useRef<SVGSVGElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const summary = useMemo(
    () => recap(a.sets, data.scopedWorkouts, data.settings.weekStartsOn),
    [a.sets, data.scopedWorkouts, data.settings.weekStartsOn],
  );

  const text = useMemo(() => {
    if (summary === null) return '';
    const status = liftStatuses(a.sets, a.lookup);
    const latest = [...data.bodyweight].sort((x, y) => x.date.localeCompare(y.date)).pop();
    return trainingSummary({
      recap: summary,
      status,
      muscleSets: status.asOf ? weeklySetsHistory(fatigueStimuli(a.sets, a.lookup), status.asOf) : [],
      frequency: a.frequency,
      records: a.records,
      findings: a.insights.findings.filter(
        (f) => f.kind !== 'stalled-lift' && f.kind !== 'regressed-lift' && f.kind !== 'progressing-lift',
      ),
      bodyweightKg: latest?.kg ?? null,
      unit,
    });
  }, [summary, a.sets, a.lookup, a.frequency, a.records, a.insights, data.bodyweight, unit]);

  if (data.current === null || summary === null) {
    return <EmptyState title="Nothing to recap yet">Import a CSV, or widen the date range.</EmptyState>;
  }

  const base = 'stronginsight-' + slugify(recapTitle(summary));

  const savePng = async () => {
    setError(null);
    try {
      if (!cardRef.current) return;
      downloadBlob(base + '.png', await svgToPngBlob(cardRef.current, RECAP_WIDTH, RECAP_HEIGHT));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const saveSvg = () => {
    if (!cardRef.current) return;
    downloadText(base + '.svg', 'image/svg+xml', svgMarkup(cardRef.current, RECAP_WIDTH, RECAP_HEIGHT));
  };
  const copy = async () => {
    setError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('The browser refused clipboard access. Select the text below and copy it by hand, or download it.');
    }
  };

  return (
    <div className="space-y-8">
      {error && (
        <Notice tone="danger" title="That did not work">
          {error}
        </Notice>
      )}

      <CollapsibleSection id="recap.card" label="Recap card">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-lg border border-line shadow-[var(--c-shadow)]">
            <RecapCard ref={cardRef} recap={summary} unit={unit} />
          </div>
          <div className="space-y-4">
            <Card
              title={'Your ' + recapTitle(summary) + ', on one card'}
              subtitle={
                'Covers ' + (describeScope(data.scope) ?? 'your whole history') +
                '. Change the range in the header to recap a year, a block or a single month; the card follows it.'
              }
            >
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => void savePng()}>
                  Download PNG
                </Button>
                <Button onClick={saveSvg}>Download SVG</Button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-faint">
                1080 × 1350, the portrait size feeds and stories take. It is drawn in whichever
                theme you are looking at, so switch to dark first if you want the dark one. The
                image is made in this browser; nothing is uploaded.
              </p>
            </Card>
            <p className="max-w-xl text-xs leading-relaxed text-dim">
              Volume counts bodyweight as load, so pull ups and dips are in it. Records are judged
              inside the range: the first session of each exercise sets none.
            </p>
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection id="recap.ai" label="Summary for an AI assistant">
        <Card
          title="Ask an assistant about your training"
          subtitle="The conclusions this app computed, as text: lift states, weekly sets per muscle, frequency, recent records and the patterns that survived testing. Paste it into the assistant you already use. It opens with a coaching question you can rewrite."
          actions={
            <>
              <Button variant="primary" size="sm" onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button size="sm" onClick={() => downloadText(base + '-summary.md', 'text/markdown', text)}>
                Download .md
              </Button>
            </>
          }
          note="Copying puts the text on your clipboard and nowhere else. Where you paste it is your call: it describes your training, and names no one."
        >
          <textarea
            readOnly
            value={text}
            rows={18}
            aria-label="Training summary"
            className="num w-full resize-y rounded-md border border-line bg-sunken p-3 text-xs leading-relaxed text-ink"
          />
        </Card>
      </CollapsibleSection>
    </div>
  );
}
