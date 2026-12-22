// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkoutDataProvider, useWorkoutData, type WorkoutData } from './useWorkoutData';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Muscle groups that arrive with a StrongLog hand-off. The CSV itself cannot
 * carry them, so a lift with a name nothing can read ("VTUC") would otherwise
 * stay "unknown" here however it was set up over there.
 */

let container: HTMLDivElement;
let root: Root;
let data: WorkoutData;

function Probe() {
  data = useWorkoutData();
  return null;
}

beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<WorkoutDataProvider><Probe /></WorkoutDataProvider>));
  await act(async () => {});
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('muscle groups suggested by a hand-off', () => {
  it('fills in a lift this app could only guess at, without calling the guess confirmed', async () => {
    await act(async () => data.suggestMuscles([{ name: 'VTUC', primaryMuscle: 'abs' }]));
    expect(data.meta['VTUC']).toMatchObject({ name: 'VTUC', primaryMuscle: 'abs', confirmed: false });
  });

  it('leaves alone a tag the user confirmed here, and ignores "unknown"', async () => {
    await act(async () => data.updateMeta('VTUC', { primaryMuscle: 'obliques' }));
    await act(async () => data.confirmMeta('VTUC'));
    await act(async () =>
      data.suggestMuscles([
        { name: 'VTUC', primaryMuscle: 'abs' },
        { name: 'Mystery Lift', primaryMuscle: 'unknown' },
      ]),
    );
    expect(data.meta['VTUC']?.primaryMuscle).toBe('obliques');
    expect(data.meta['Mystery Lift']).toBeUndefined();
  });
});
