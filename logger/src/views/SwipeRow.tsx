import { useRef, useState, type PointerEvent, type ReactNode } from 'react';

/** The remove button is as wide as the tick beside it (2.25rem), plus the row's own gap. */
const WIDTH = 40;
/** Movement before a touch is read as a swipe rather than a tap or a scroll. */
const SLOP = 8;

/**
 * A row that slides left to uncover a remove button. Vertical movement is left
 * to the browser, so the page still scrolls from anywhere on a row. The button
 * is always in the document: keyboard focus uncovers it too.
 */
export function SwipeRow({
  open,
  onOpenChange,
  onRemove,
  removeLabel,
  className = '',
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove: () => void;
  removeLabel: string;
  className?: string;
  children: ReactNode;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; base: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);
  const offset = drag ?? (open ? -WIDTH : 0);

  const onPointerDown = (e: PointerEvent) => {
    swiped.current = false;
    // Dragging a mouse across a box selects its text; that stays.
    if (!e.isPrimary || (e.pointerType === 'mouse' && (e.target as Element).closest('input'))) return;
    start.current = { x: e.clientX, y: e.clientY, base: open ? -WIDTH : 0, swiping: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.swiping) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) start.current = null;
      if (Math.abs(dx) <= SLOP || Math.abs(dy) >= Math.abs(dx)) return;
      s.swiping = true;
      swiped.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setDrag(Math.max(-WIDTH, Math.min(0, s.base + dx)));
  };
  const onEnd = () => {
    if (start.current?.swiping && drag !== null) onOpenChange(drag < -WIDTH / 2);
    start.current = null;
    setDrag(null);
  };

  return (
    <div className="relative overflow-hidden rounded-md">
      <button
        type="button"
        aria-label={removeLabel}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) onOpenChange(true);
        }}
        onClick={onRemove}
        className={
          'absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-md bg-danger text-surface ' +
          (offset === 0 ? 'opacity-0' : '')
        }
      >
        <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden>
          <path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        // The click that ends a swipe, or lands on an open row, only moves the row.
        onClickCapture={(e) => {
          if (!swiped.current && !open) return;
          e.preventDefault();
          e.stopPropagation();
          if (!swiped.current) onOpenChange(false);
          swiped.current = false;
        }}
        style={{ transform: offset === 0 ? undefined : 'translateX(' + offset + 'px)', touchAction: 'pan-y' }}
        className={'relative ' + (drag === null ? 'transition-transform ' : '') + className}
      >
        {children}
      </div>
    </div>
  );
}
