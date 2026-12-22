import {
  DEPLOYED_INSIGHT_URL,
  RECEIVE_HASH,
  isReadyMessage,
  isResultMessage,
  type HandoffBodyweight,
  type HandoffExercise,
  type ImportMessage,
} from '../../../src/handoff/protocol';

/**
 * Open StrongInsight in a new tab and pass it the history.
 *
 * Must be called straight from a click, or the browser blocks the new tab. The
 * CSV goes tab to tab with `postMessage`, addressed to StrongInsight's origin
 * and nothing else; it does not travel through any server.
 *
 * The address: the build setting if there is one, else the local dev server in
 * development and the deployed StrongInsight in a production build.
 */
export const INSIGHT_URL =
  (import.meta.env.VITE_INSIGHT_URL as string | undefined) ||
  (import.meta.env.DEV ? 'http://localhost:5173/app.html' : DEPLOYED_INSIGHT_URL);

const READY_TIMEOUT_MS = 20_000;
const RESULT_TIMEOUT_MS = 60_000;

export type HandoffResult = { ok: boolean; workouts: number; message: string };

export function sendToInsight(
  csv: string,
  filename: string,
  bodyweight: HandoffBodyweight[] = [],
  exercises: HandoffExercise[] = [],
): Promise<HandoffResult> {
  const target = new URL(INSIGHT_URL);
  const tab = window.open(target.origin + target.pathname + RECEIVE_HASH, '_blank');
  if (!tab) {
    return Promise.resolve({ ok: false, workouts: 0, message: 'The browser blocked the new tab. Allow pop-ups for this site and try again.' });
  }
  return new Promise((resolve) => {
    let sent = false;
    const finish = (result: HandoffResult) => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      resolve(result);
    };
    let timer = window.setTimeout(
      () => finish({ ok: false, workouts: 0, message: 'StrongInsight did not answer. Check that it is reachable at ' + target.origin + ' and that it allows this site.' }),
      READY_TIMEOUT_MS,
    );
    const onMessage = (event: MessageEvent) => {
      if (event.source !== tab || event.origin !== target.origin) return;
      if (isReadyMessage(event.data) && !sent) {
        sent = true;
        const message: ImportMessage = { type: 'stronginsight:import', version: event.data.version, filename, csv, bodyweight, exercises };
        tab.postMessage(message, target.origin);
        window.clearTimeout(timer);
        // From here StrongInsight may be waiting on the user to confirm a replacement.
        timer = window.setTimeout(() => finish({ ok: true, workouts: 0, message: 'Sent. Finish in the StrongInsight tab.' }), RESULT_TIMEOUT_MS);
      } else if (isResultMessage(event.data)) {
        finish({ ok: event.data.ok, workouts: event.data.workouts, message: event.data.message });
      }
    };
    window.addEventListener('message', onMessage);
  });
}
