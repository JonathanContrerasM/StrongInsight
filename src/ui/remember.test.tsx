// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SearchInput } from './primitives';
import { forgetRemembered, useRemembered } from './remember';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function List() {
  const [query, setQuery] = useRemembered('test.query', '');
  return <SearchInput value={query} onChange={setQuery} placeholder="search" />;
}

let host: HTMLDivElement;
let root: Root;
const mount = () => {
  root = createRoot(host);
  act(() => root.render(<List />));
};
const unmount = () => act(() => root.unmount());
const input = () => host.querySelector('input') as HTMLInputElement;
const clear = () => host.querySelector('button[aria-label="Clear"]') as HTMLButtonElement | null;
function type(value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  forgetRemembered();
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => host.remove());

describe('a remembered search box', () => {
  it('still holds what was typed after the list was left and opened again', () => {
    mount();
    type('bench');
    unmount();
    mount();
    expect(input().value).toBe('bench');
    unmount();
  });

  it('offers a clear button only when there is something to clear, and clearing is remembered too', () => {
    mount();
    expect(clear()).toBeNull();
    type('bench');
    act(() => clear()!.click());
    expect(input().value).toBe('');
    expect(clear()).toBeNull();
    expect(document.activeElement).toBe(input());
    unmount();
    mount();
    expect(input().value).toBe('');
    unmount();
  });

  it('forgets everything on request', () => {
    mount();
    type('squat');
    unmount();
    forgetRemembered();
    mount();
    expect(input().value).toBe('');
    unmount();
  });
});
