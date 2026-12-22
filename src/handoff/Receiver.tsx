import { useEffect, useRef, useState } from 'react';
import { useWorkoutData } from '../store/useWorkoutData';
import { parseWorkoutCsv } from '../ingest/sources';
import { Button, Card, Notice } from '../ui/primitives';
import { READY, RECEIVE_HASH, allowedOrigins, isImportMessage, type ImportMessage, type ResultMessage } from './protocol';

/**
 * The receiving end of the StrongLog hand-off. Mounted always, active only when
 * the page was opened at `#receive` by another window.
 *
 * Three rules, all about not trusting the sender more than necessary:
 *
 *  - A message counts only if it comes from the window that opened this tab AND
 *    from an origin on the allowlist. Either alone is not enough.
 *  - The CSV is parsed before anything is stored, so a malformed hand-off
 *    cannot replace a good history.
 *  - If a history already exists here, the user is asked before it is replaced.
 *    An empty app imports straight away -- that is the one-click case.
 */

const ORIGINS = allowedOrigins(import.meta.env.VITE_HANDOFF_ORIGINS as string | undefined, import.meta.env.DEV);

type Offer = { message: ImportMessage; origin: string; workouts: number; sets: number };

export function HandoffReceiver({ onImported }: { onImported: () => void }) {
  const data = useWorkoutData();
  const [listening] = useState(
    () => typeof window !== 'undefined' && window.location.hash === RECEIVE_HASH && window.opener !== null,
  );
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasData = data.current !== null;
  const accept = useRef<(o: Offer) => void>(() => undefined);

  const reply = (origin: string, result: Omit<ResultMessage, 'type'>) => {
    (window.opener as Window | null)?.postMessage({ type: 'stronginsight:imported', ...result }, origin);
  };

  accept.current = (o: Offer) => {
    setBusy(true);
    data.importCsv(o.message.csv, o.message.filename).then(
      () => {
        // Weigh-ins travel with the history: bodyweight lifts are wrong without them.
        if (o.message.bodyweight && o.message.bodyweight.length > 0) data.setBodyweight(o.message.bodyweight);
        // So do the muscle groups chosen on the other side: a CSV cannot carry them.
        if (o.message.exercises && o.message.exercises.length > 0) data.suggestMuscles(o.message.exercises);
        reply(o.origin, { ok: true, workouts: o.workouts, message: '' });
        setOffer(null);
        setBusy(false);
        onImported();
      },
      (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        reply(o.origin, { ok: false, workouts: 0, message });
        setError(message);
        setOffer(null);
        setBusy(false);
      },
    );
  };

  useEffect(() => {
    if (!listening) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.opener || !ORIGINS.includes(event.origin)) return;
      if (!isImportMessage(event.data)) return;
      try {
        const parsed = parseWorkoutCsv(event.data.csv, { filename: event.data.filename });
        const next: Offer = {
          message: event.data,
          origin: event.origin,
          workouts: parsed.workouts.length,
          sets: parsed.sets.length,
        };
        if (hasData) setOffer(next);
        else accept.current(next);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        reply(event.origin, { ok: false, workouts: 0, message });
        setError(message);
      }
    };
    window.addEventListener('message', onMessage);
    // Only the opener on an allowed origin receives this; the rest are dropped by the browser.
    for (const origin of ORIGINS) (window.opener as Window | null)?.postMessage(READY, origin);
    return () => window.removeEventListener('message', onMessage);
  }, [listening, hasData]);

  if (!listening) return null;
  if (error) {
    return (
      <div className="mb-6">
        <Notice tone="danger" title="The hand-off from StrongLog could not be imported">
          {error}
        </Notice>
      </div>
    );
  }
  if (!offer) return null;
  return (
    <div className="mb-6">
      <Card
        rail
        title="Replace your history with the one from StrongLog?"
        subtitle={
          'StrongLog sent ' + offer.workouts.toLocaleString('en-US') + ' workouts and ' +
          offer.sets.toLocaleString('en-US') + ' sets. The history in this browser will be replaced' +
          (offer.message.bodyweight?.length ? ', along with its bodyweight log' : '') +
          '; the previous import is archived, and exports you added on top are kept.'
        }
      >
        <div className="flex gap-2">
          <Button variant="primary" disabled={busy} onClick={() => accept.current(offer)}>
            {busy ? 'Importing...' : 'Replace'}
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              reply(offer.origin, { ok: false, workouts: 0, message: 'Declined in StrongInsight.' });
              setOffer(null);
            }}
          >
            Keep what I have
          </Button>
        </div>
      </Card>
    </div>
  );
}
