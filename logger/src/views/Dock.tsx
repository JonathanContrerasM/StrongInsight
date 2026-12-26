import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const DOCK_ID = 'dock';

/** Where docked things land: between the page and the bottom bar. Rendered once, by the shell. */
export function DockSlot() {
  return <div id={DOCK_ID} className="flex shrink-0 flex-col" />;
}

/**
 * Puts its children in the dock. They take real space there instead of floating
 * over the page, so nothing has to guess the height of the bar below or can
 * drift away from it, and the last row of a workout is never covered.
 */
export function Docked({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setSlot(document.getElementById(DOCK_ID)), []);
  return slot ? createPortal(children, slot) : null;
}
