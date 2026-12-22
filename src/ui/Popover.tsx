import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A panel anchored under its trigger. Closes on Escape, on a press outside,
 * or when the caller says so; it is not a portal, because the sticky header
 * it lives in has `backdrop-blur`, which makes `fixed` descendants position
 * against the header rather than the viewport. `absolute` under a `relative`
 * wrapper needs nothing of the sort, and stays inside the header's z-index.
 */
export function Popover({
  open,
  onClose,
  label,
  anchor,
  children,
  className = '',
}: {
  open: boolean;
  onClose: () => void;
  /** Accessible name for the panel. */
  label: string;
  /** The trigger, rendered in place. */
  anchor: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPress = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPress);
    };
  }, [open, onClose]);

  return (
    <div ref={ref} className={'relative ' + className}>
      {anchor}
      {open && (
        <div
          role="dialog"
          aria-label={label}
          // On a phone the anchor can sit anywhere in a wrapped header, so hanging
          // the panel off its right edge pushes it off screen. There it spans the
          // screen under the header instead.
          className="absolute right-0 top-full z-50 mt-2 rounded-lg border border-line-strong bg-raised p-3 text-sm text-ink shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:top-24 max-sm:mt-0 max-sm:max-h-[calc(100dvh-7rem)] max-sm:overflow-y-auto"
        >
          {children}
        </div>
      )}
    </div>
  );
}
