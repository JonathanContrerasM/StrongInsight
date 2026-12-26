import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../src/ui/primitives';
import { clock } from '../lib/units';
import { Docked } from './Dock';

/**
 * The rest countdown that starts when a set is ticked.
 *
 * It counts to a wall-clock END TIME rather than decrementing a number, so it
 * stays right when the phone sleeps or the tab is in the background and timers
 * are throttled. When it reaches zero it vibrates and beeps once -- but only if
 * the page is awake to do so: a web page cannot alert through a locked screen,
 * which is the one thing a native app would do better here.
 */
function signal(): void {
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    /* not supported */
  }
  try {
    const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    const ctx = new Audio();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    osc.onended = () => void ctx.close();
  } catch {
    /* audio blocked until the user has interacted: the bar itself still shows "Rest over" */
  }
}

export function RestTimer({
  endsAt,
  total,
  onChange,
}: {
  /** Epoch ms the rest ends, or null when no timer is running. */
  endsAt: number | null;
  /** The length it was started with, for the progress bar. */
  total: number;
  onChange: (endsAt: number | null) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef<number | null>(null);

  useEffect(() => {
    if (endsAt === null) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [endsAt]);

  const left = endsAt === null ? 0 : (endsAt - now) / 1000;
  useEffect(() => {
    if (endsAt !== null && left <= 0 && fired.current !== endsAt) {
      fired.current = endsAt;
      signal();
    }
  }, [endsAt, left]);

  if (endsAt === null) return null;
  const over = left <= 0;
  // Stays for a few seconds as "Rest over", then clears itself.
  if (left < -8) {
    queueMicrotask(() => onChange(null));
    return null;
  }

  return (
    <Docked>
      <div role="timer" aria-label="Rest timer" className="order-first px-3 pb-2 pt-1">
        <div
          className={
            'mx-auto flex w-full max-w-2xl items-center gap-2 overflow-hidden rounded-lg border px-3 py-2 shadow-[var(--c-shadow)] ' +
            (over ? 'border-good bg-good-bg' : 'border-line-strong bg-raised')
          }
        >
          <div className="min-w-0 flex-1">
            <p className="hud-label">{over ? 'Rest over' : 'Rest'}</p>
            <p className={'num text-xl font-bold ' + (over ? 'text-good' : 'text-ink')}>{over ? 'Go' : clock(Math.ceil(left))}</p>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-sunken">
              <div className="h-full bg-accent" style={{ width: Math.max(0, Math.min(100, (left / Math.max(1, total)) * 100)) + '%' }} />
            </div>
          </div>
          {!over && (
            <>
              <Button size="sm" aria-label="15 seconds less" onClick={() => onChange(endsAt - 15_000)}>
                −15
              </Button>
              <Button size="sm" aria-label="15 seconds more" onClick={() => onChange(endsAt + 15_000)}>
                +15
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            {over ? 'Dismiss' : 'Skip'}
          </Button>
        </div>
      </div>
    </Docked>
  );
}
