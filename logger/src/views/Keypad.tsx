import type { ReactNode } from 'react';
import { PAD_EXTRA, type PadKind } from '../lib/keypad';
import { Docked } from './Dock';

/** Phones and tablets get the app's own pad; with a mouse there is a real keyboard. */
export const usesKeypad = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

const TITLE: Record<PadKind, string> = { weight: 'Weight', distance: 'Distance', reps: 'Reps', time: 'Time', rpe: 'RPE' };

function Key({ label, onPress, className = '', children }: { label: string; onPress: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onPress}
      className={
        'flex h-12 select-none items-center justify-center rounded-md text-lg font-medium transition-colors active:bg-line-strong ' +
        (className || 'num border border-line bg-surface text-ink')
      }
    >
      {children}
    </button>
  );
}

/**
 * The number pad. A web page cannot put a "Next" on the phone's own number
 * keyboard, so the set boxes suppress that keyboard and use this one.
 */
export function Keypad({
  kind,
  unitLabel,
  nextLabel,
  onKey,
  onStep,
  onNext,
  onClose,
}: {
  kind: PadKind;
  unitLabel: string;
  nextLabel: string;
  onKey: (key: string) => void;
  onStep: (by: -1 | 1) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const extra = PAD_EXTRA[kind];
  const digit = (d: string) => (
    <Key key={d} label={d} onPress={() => onKey(d)}>
      {d}
    </Key>
  );
  const side = 'border border-line-strong bg-raised text-ink';
  return (
    <Docked>
      <div
        data-keypad
        role="group"
        aria-label={'Number pad: ' + TITLE[kind]}
        // Keeps the focus, and so the caret and the highlight, in the box being filled.
        onMouseDown={(e) => e.preventDefault()}
        className="safe-bottom border-t border-line bg-canvas"
      >
        <div className="mx-auto w-full max-w-md px-2 pb-2 pt-1.5">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="hud-label">
              {TITLE[kind]}
              {unitLabel && ' (' + unitLabel + ')'}
            </span>
            <button type="button" onClick={onClose} className="rounded px-2 py-1 text-xs font-medium text-dim">
              Hide
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {['1', '2', '3'].map(digit)}
            <Key label="Step up" onPress={() => onStep(1)} className={side}>
              +
            </Key>
            {['4', '5', '6'].map(digit)}
            <Key label="Step down" onPress={() => onStep(-1)} className={side}>
              −
            </Key>
            {['7', '8', '9'].map(digit)}
            <Key label="Delete" onPress={() => onKey('back')} className={side}>
              ⌫
            </Key>
            {extra ? (
              <Key label={extra === '.' ? 'Decimal point' : 'Colon'} onPress={() => onKey(extra)}>
                {extra}
              </Key>
            ) : (
              <span />
            )}
            {digit('0')}
            <Key label={nextLabel} onPress={onNext} className="col-span-2 bg-accent text-base font-semibold text-accent-on">
              {nextLabel}
            </Key>
          </div>
        </div>
      </div>
    </Docked>
  );
}
