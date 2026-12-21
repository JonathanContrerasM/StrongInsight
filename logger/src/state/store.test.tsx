// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_PROFILE, type WorkoutDoc } from '../model';
import { BackendError } from '../backend/types';
import { readOutbox } from '../lib/offline';

/**
 * The store against a server that can be switched off. What is pinned here is
 * the promise the app makes in a gym with no signal: a finished workout is
 * never lost, it is sent later, and nothing else pretends to have been saved.
 */

const server = vi.hoisted(() => ({
  online: true,
  workouts: [] as unknown[],
  saves: 0,
  cache: new Map<string, unknown>(),
}));

vi.mock('idb-keyval', () => ({
  get: async (k: string) => server.cache.get(k),
  set: async (k: string, v: unknown) => void server.cache.set(k, structuredClone(v)),
}));

vi.mock('../backend', () => {
  const guard = () => {
    if (!server.online) throw new TypeError('Failed to fetch');
  };
  return {
    backend: {
      mode: 'supabase',
      getProfile: async () => (guard(), { displayName: 'Jo', unit: 'kg', restSeconds: 90 }),
      listWorkouts: async () => (guard(), structuredClone(server.workouts)),
      listExercises: async () => (guard(), []),
      listRoutines: async () => (guard(), []),
      listBodyweight: async () => (guard(), []),
      saveWorkouts: async (docs: Array<{ id: string }>) => {
        guard();
        server.saves++;
        const ids = new Set(docs.map((d) => d.id));
        server.workouts = [...(server.workouts as Array<{ id: string }>).filter((w) => !ids.has(w.id)), ...structuredClone(docs)];
      },
      saveProfile: async () => guard(),
      deleteWorkout: async () => guard(),
      deleteAllData: async () => {
        guard();
        server.workouts = [];
      },
    },
  };
});

// Node ships its own half-configured `localStorage` global that shadows jsdom's; use a plain one.
const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
});

import { StoreProvider, useStore } from './store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const user = { id: 'u1', email: 'a@b.c' };
const doc = (id: string, startedAt: string, source: WorkoutDoc['source'] = 'logged'): WorkoutDoc => ({
  id, title: id, startedAt, endedAt: null, notes: '', exercises: [], source, updatedAt: startedAt,
});

let store!: ReturnType<typeof useStore>;
function Probe() {
  store = useStore();
  return null;
}

let container: HTMLDivElement;
let root: Root;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const mount = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<StoreProvider user={user}><Probe /></StoreProvider>));
  await settle();
};
const unmount = () => {
  act(() => root.unmount());
  container.remove();
};

beforeEach(() => {
  server.online = true;
  server.workouts = [doc('old', '2026-01-01T10:00:00.000Z')];
  server.saves = 0;
  server.cache.clear();
  localStorage.clear();
});
afterEach(unmount);

describe('the store with no signal', () => {
  it('loads from the server when it can', async () => {
    await mount();
    expect(store.status).toBe('ready');
    expect(store.offline).toBe(false);
    expect(store.profile.restSeconds).toBe(90);
    expect(store.workouts.map((w) => w.id)).toEqual(['old']);
  });

  it('keeps a workout finished offline, shows it, and sends it when the connection returns', async () => {
    await mount();
    server.online = false;
    await act(async () => store.saveWorkouts([doc('gym', '2026-01-05T18:00:00.000Z')]));
    expect(store.workouts.map((w) => w.id)).toEqual(['old', 'gym']);
    expect(store.pending).toBe(1);
    expect(store.offline).toBe(true);
    expect(readOutbox('u1').map((w) => w.id)).toEqual(['gym']);
    expect(server.saves).toBe(0);

    server.online = true;
    await act(async () => void window.dispatchEvent(new Event('online')));
    await settle();
    expect(server.saves).toBe(1);
    expect((server.workouts as Array<{ id: string }>).map((w) => w.id)).toEqual(['old', 'gym']);
    expect(store.pending).toBe(0);
    expect(store.offline).toBe(false);
    expect(readOutbox('u1')).toEqual([]);
  });

  it('opens from the device copy when the server is unreachable, with the unsent workout on top', async () => {
    await mount();
    server.online = false;
    await act(async () => store.saveWorkouts([doc('gym', '2026-01-05T18:00:00.000Z')]));
    await settle();
    unmount();

    // A cold start, still offline.
    await mount();
    expect(store.status).toBe('ready');
    expect(store.offline).toBe(true);
    expect(store.pending).toBe(1);
    expect(store.workouts.map((w) => w.id)).toEqual(['old', 'gym']);
    expect(store.profile.displayName).toBe('Jo');
  });

  it('sends the outbox on the next start once the server is back', async () => {
    await mount();
    server.online = false;
    await act(async () => store.saveWorkouts([doc('gym', '2026-01-05T18:00:00.000Z')]));
    await settle();
    unmount();
    server.online = true;
    await mount();
    await settle();
    expect(server.saves).toBe(1);
    expect(store.pending).toBe(0);
    expect(store.workouts.map((w) => w.id)).toEqual(['old', 'gym']);
  });

  it('does not pretend other writes worked: an import or a profile change fails out loud', async () => {
    await mount();
    server.online = false;
    await expect(store.saveWorkouts([doc('imp', '2025-01-01T10:00:00.000Z', 'import')])).rejects.toThrow('Failed to fetch');
    await expect(store.saveProfile({ ...DEFAULT_PROFILE, displayName: 'X' })).rejects.toThrow();
    expect(store.pending).toBe(0);
    expect(store.workouts.map((w) => w.id)).toEqual(['old']);
    expect(store.profile.displayName).toBe('Jo');
  });

  it('shows an error, not stale data, when there is no device copy to fall back on', async () => {
    server.online = false;
    await mount();
    expect(store.status).toBe('error');
    expect(store.error).toContain('Failed to fetch');
    expect(new BackendError('x', 500)).toBeInstanceOf(Error);
  });

  it('deletes all data: empties the screen, the outbox and the workout in progress, but only once the server agreed', async () => {
    await mount();
    server.online = false;
    await act(async () => store.saveWorkouts([doc('gym', '2026-01-05T18:00:00.000Z')]));
    act(() => store.setActive({ id: 'a', title: 'Now', startedAt: '2026-01-06T10:00:00.000Z', notes: '', exercises: [], editing: null }));

    // Offline: refused, and nothing on the device is touched.
    await expect(store.deleteAllData()).rejects.toThrow('Failed to fetch');
    expect(store.workouts.map((w) => w.id)).toEqual(['old', 'gym']);
    expect(readOutbox('u1')).toHaveLength(1);
    expect(store.active).not.toBeNull();

    server.online = true;
    await act(async () => store.deleteAllData());
    expect(server.workouts).toEqual([]);
    expect(store.workouts).toEqual([]);
    expect(store.pending).toBe(0);
    expect(readOutbox('u1')).toEqual([]);
    expect(store.active).toBeNull();
    expect(localStorage.getItem('stronglog:active:u1')).toBeNull();
    expect(store.profile).toEqual(DEFAULT_PROFILE);
  });
});
