// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * The safety barriers in front of the two irreversible actions. What is pinned
 * here is that no sequence short of the deliberate one reaches the server:
 * the section opens folded, each action opens a dialog, and the dialog's
 * button stays disabled until the exact phrase is typed.
 */

const calls = vi.hoisted(() => ({ data: 0, account: 0, bodyweight: 0, fail: false }));

vi.mock('../backend', () => ({
  backend: {
    mode: 'supabase',
    deleteAccount: async () => {
      calls.account++;
    },
  },
}));
vi.mock('../lib/offline', () => ({ clearDeviceCopy: async () => undefined }));
vi.mock('../state/store', () => ({
  useStore: () => ({
    user: { id: 'u1', email: 'Jo@Example.com' },
    workouts: [{}, {}, {}],
    routines: [{}],
    custom: [],
    bodyweight: [{ date: '2026-01-02', kg: 80 }, { date: '2026-03-04', kg: 81 }],
    active: null,
    deleteAllBodyweight: async () => {
      calls.bodyweight++;
    },
    deleteAllData: async () => {
      calls.data++;
      if (calls.fail) throw new Error('Request failed (500)');
    },
  }),
}));

import { BODYWEIGHT_PHRASE, DATA_PHRASE, DangerZone, matchesPhrase } from './DangerZone';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const download = vi.fn();

beforeEach(() => {
  calls.data = 0;
  calls.account = 0;
  calls.bodyweight = 0;
  calls.fail = false;
  download.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<DangerZone onDownload={download} />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const dialog = () => document.querySelector('[role="alertdialog"]');
const click = (el: Element | undefined) => act(() => void (el as HTMLElement).click());
const type = (value: string) => {
  const input = dialog()?.querySelector('input') as HTMLInputElement;
  // React tracks the value itself; set it through the native setter so the change registers.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe('the danger zone', () => {
  it('starts folded: neither action is on screen until the section is opened', () => {
    expect(button('Delete all my data...')).toBeUndefined();
    expect(button('Delete account...')).toBeUndefined();
    const toggle = button('Danger zone');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(button('Delete all my data...')).toBeDefined();
    expect(button('Delete account...')).toBeDefined();
  });

  it('deletes the data only after the phrase is typed, and says what is going', async () => {
    click(button('Danger zone'));
    click(button('Delete all my data...'));
    expect(dialog()?.textContent).toContain('3 workouts');
    expect(dialog()?.textContent).toContain('1 routine');
    expect(dialog()?.textContent).toContain('2 weigh-ins');

    const confirm = () => button('Delete all my data');
    expect(confirm()?.disabled).toBe(true);
    type('delete my');
    expect(confirm()?.disabled).toBe(true);
    type('  Delete My Data ');
    expect(confirm()?.disabled).toBe(false);

    click(confirm());
    await flush();
    expect(calls.data).toBe(1);
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain('All your data was deleted');
  });

  it('deletes only the weigh-ins behind their own phrase, leaving the rest alone', async () => {
    click(button('Danger zone'));
    click(button('Delete all weigh-ins...'));
    expect(dialog()?.textContent).toContain('2 weigh-ins, from 2026-01-02 to 2026-03-04');
    const confirm = () => button('Delete all weigh-ins');
    type(DATA_PHRASE);
    expect(confirm()?.disabled).toBe(true);
    type(BODYWEIGHT_PHRASE);
    expect(confirm()?.disabled).toBe(false);
    click(confirm());
    await flush();
    expect(calls.bodyweight).toBe(1);
    expect(calls.data).toBe(0);
    expect(container.textContent).toContain('All your weigh-ins were deleted');
  });

  it('keeps the dialog open with the reason when the deletion fails', async () => {
    calls.fail = true;
    click(button('Danger zone'));
    click(button('Delete all my data...'));
    type(DATA_PHRASE);
    click(button('Delete all my data'));
    await flush();
    expect(dialog()?.textContent).toContain('Not everything was deleted');
    expect(dialog()?.textContent).toContain('try again');
  });

  it('backs out on Escape and on Cancel without deleting anything', () => {
    click(button('Danger zone'));
    click(button('Delete all my data...'));
    type(DATA_PHRASE);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(dialog()).toBeNull();

    click(button('Delete account...'));
    click(button('Cancel'));
    expect(dialog()).toBeNull();
    expect(calls.data).toBe(0);
    expect(calls.account).toBe(0);
  });

  it('asks for the email address, not the data phrase, before deleting the account', async () => {
    click(button('Danger zone'));
    click(button('Delete account...'));
    const confirm = () => button('Delete account');
    type(DATA_PHRASE);
    expect(confirm()?.disabled).toBe(true);
    type('jo@example.com');
    expect(confirm()?.disabled).toBe(false);
    click(confirm());
    await flush();
    expect(calls.account).toBe(1);
  });

  it('offers the download from inside the dialog', () => {
    click(button('Danger zone'));
    click(button('Delete account...'));
    click(button('Download all my data'));
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('matches the phrase ignoring case and surrounding spaces, nothing looser', () => {
    expect(matchesPhrase(' DELETE MY DATA ', DATA_PHRASE)).toBe(true);
    expect(matchesPhrase('delete  my data', DATA_PHRASE)).toBe(false);
    expect(matchesPhrase('', DATA_PHRASE)).toBe(false);
  });
});
