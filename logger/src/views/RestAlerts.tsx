import { useEffect, useState } from 'react';
import { backend } from '../backend';
import { Button, Notice } from '../../../src/ui/primitives';
import { disablePush, enablePush, pushState, sendRestAlert, type PushState } from '../lib/push';

const TEST_SECONDS = 15;

const TEXT: Record<PushState, string> = {
  unsupported: 'This browser cannot show them. On an iPhone, add StrongLog to the Home Screen and open it from there.',
  blocked: 'Notifications are blocked for StrongLog. Allow them in your device settings, then come back.',
  off: 'Get a notification when your rest is over, also with the phone locked. Needs a connection when you tick the set.',
  on: 'On for this device. It can arrive a few seconds late.',
};

/** The switch for the "Rest over" notification. Absent where there is no server to send it. */
export function RestAlerts() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  useEffect(() => void pushState().then(setState, () => setState('unsupported')), []);
  if (!backend.setRestAlert || state === null) return null;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setTesting(false);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="hud-label mb-1">Rest notifications</p>
      <p className="text-xs text-faint">{TEXT[state]}</p>
      <div className="mt-2 flex gap-2">
        {state === 'off' && (
          <Button disabled={busy} onClick={() => void run(async () => setState(await enablePush(backend)))}>
            {busy ? 'Turning on...' : 'Turn on'}
          </Button>
        )}
        {state === 'on' && (
          <>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await sendRestAlert(backend, Date.now() + TEST_SECONDS * 1000);
                  setTesting(true);
                })
              }
            >
              Send a test
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await sendRestAlert(backend, null).catch(() => undefined);
                  await disablePush();
                  setState('off');
                })
              }
            >
              Turn off
            </Button>
          </>
        )}
      </div>
      {testing && (
        <div className="mt-2">
          <Notice tone="good">Lock your phone now. &ldquo;Rest over&rdquo; should appear in about {TEST_SECONDS} seconds.</Notice>
        </div>
      )}
      {error && (
        <div className="mt-2">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
    </div>
  );
}
