import type { Backend } from '../backend/types';
import { fromBase64Url } from './webauthn';

/**
 * The device's half of the "Rest over" notification: whether this browser can
 * show one, and the address the server reaches it at. Whether alerts are on is
 * not a setting stored anywhere -- it IS that address existing on this device.
 */

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

const supported = () =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off';
}

/** Must be called straight from a tap: iOS only asks for permission then. */
export async function enablePush(backend: Backend): Promise<PushState> {
  if (!supported() || !backend.restAlertKey || !backend.setRestAlert) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const key = await backend.restAlertKey();
  // Fails here, with a reason, when the table is missing -- not silently mid-workout.
  await backend.setRestAlert(null);
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('The app is not fully installed yet. Close it, open it again and retry.');
  // One made for another server's key cannot be reused, and would make subscribing fail.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key) });
  return 'on';
}

export async function disablePush(): Promise<void> {
  await (await subscription())?.unsubscribe();
}

/**
 * Run `send` for the newest value only, one at a time: +15 tapped three times
 * must not arrive out of order. Failures are dropped -- with no signal there is
 * simply no notification, and the countdown on screen is unaffected.
 */
export function latestOnly<T>(send: (value: T) => Promise<unknown>): (value: T) => void {
  let waiting: { value: T } | null = null;
  let busy = false;
  const run = async () => {
    busy = true;
    while (waiting) {
      const { value } = waiting;
      waiting = null;
      await send(value).catch(() => undefined);
    }
    busy = false;
  };
  return (value) => {
    waiting = { value };
    if (!busy) void run();
  };
}

/** Tell the server when the rest ends (epoch ms), or that there is none. Does nothing with alerts off. */
export async function sendRestAlert(backend: Backend, endsAt: number | null): Promise<void> {
  if (!backend.setRestAlert || (await pushState()) !== 'on') return;
  const endpoint = (await subscription())?.endpoint;
  if (endpoint) await backend.setRestAlert(endsAt === null ? null : { endpoint, endsAt });
}
