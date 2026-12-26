import { useEffect } from 'react';
import { Button } from '../../../src/ui/primitives';

const SCALE: Array<[string, string]> = [
  ['10', 'Nothing left: not one more rep'],
  ['9', '1 more rep was possible'],
  ['8', '2 more reps were possible'],
  ['7', '3 more reps were possible'],
  ['6 or less', '4 or more: easy, close to a warm-up'],
];

/** What the RPE column is for, in the time between two sets. */
export function RpeInfo({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rpe-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-3 rounded-lg border border-line bg-surface p-4 shadow-[var(--c-shadow)]"
      >
        <h2 id="rpe-title" className="text-base font-semibold text-ink">
          RPE: how hard was the set?
        </h2>
        <p className="text-sm text-dim">
          Rate of Perceived Exertion. Right after a set, ask how many more reps you could have done with good form, and
          enter a number from 1 to 10. Halves are fine: 8.5 means one more for sure, maybe two.
        </p>
        <table className="w-full text-sm">
          <tbody>
            {SCALE.map(([n, text]) => (
              <tr key={n} className="border-t border-line">
                <th scope="row" className="num whitespace-nowrap py-1.5 pr-4 text-left font-semibold text-ink">
                  {n}
                </th>
                <td className="py-1.5 text-dim">{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-dim">
          It is optional. Filled in, it shows whether the same weight is getting easier, and StrongInsight uses it to
          judge how much recovery a session needs.
        </p>
        <Button autoFocus variant="primary" className="w-full py-2" onClick={onClose}>
          Got it
        </Button>
      </div>
    </div>
  );
}
