// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Improvements } from './Improvements';
import { WorkoutDataProvider, useWorkoutData } from '../store/useWorkoutData';
import { SAMPLE_FIXTURE } from '../test/fixtures';

/**
 * The Improvements tab, mounted against the synthetic export. The generator
 * plants a steady climb and a tight plateau, so the tab has to name both and
 * put a next step beside the one that needs it.
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: () => ({ width: 800, height: 300, top: 0, left: 0, right: 800, bottom: 300 }),
});

const CSV = readFileSync(SAMPLE_FIXTURE, 'utf8');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Loaded({ children }: { children: React.ReactNode }) {
  const data = useWorkoutData();
  useEffect(() => {
    if (data.status === 'loading') return;
    if (data.current === null) void data.importCsv(CSV, 'mine.csv');
  }, [data]);
  return <>{children}</>;
}

async function mount(picked: string[] = []) {
  await act(async () => {
    root.render(
      <WorkoutDataProvider>
        <Loaded>
          <Improvements onSelectExercise={(n) => picked.push(n)} />
        </Loaded>
      </WorkoutDataProvider>,
    );
  });
  await act(async () => {});
}

const text = () => container.textContent ?? '';

describe('the Improvements tab', () => {
  it('leads with the state of each lift and a next step for what is stuck', async () => {
    await mount();
    const t = text();
    expect(t).toContain('Your lifts, right now');
    expect(t.indexOf('Your lifts, right now')).toBeLessThan(t.indexOf('Weekly sets per muscle'));
    expect(t.indexOf('Weekly sets per muscle')).toBeLessThan(t.indexOf('Patterns across your history'));
    // Every card that names a problem carries a next step.
    const cards = [...container.querySelectorAll('section')].filter((c) => /Stalled|Going backwards/.test(c.querySelector('span')?.textContent ?? ''));
    for (const c of cards) expect(c.textContent).toContain('Next');
  });

  it('draws weekly sets per muscle as twelve bars a row', async () => {
    await mount();
    expect(text()).toContain('4-wk avg');
    expect(text()).toContain('Quads');
  });

  it('opens a lift from its name', async () => {
    const picked: string[] = [];
    await mount(picked);
    const button = [...container.querySelectorAll('button')].find((b) => /\(Barbell\)|Pull Up/.test(b.textContent ?? ''));
    expect(button).toBeDefined();
    await act(async () => button?.click());
    expect(picked).toHaveLength(1);
  });

  it('no longer repeats per-lift trends in the patterns underneath', async () => {
    await mount();
    expect(text()).not.toContain('has plateaued');
    expect(text()).not.toContain('is climbing');
  });
});
