import { useMemo, useState } from 'react';
import type { GenericMapping, WeightUnit } from '../model/types';
import type { SourceKind } from '../ingest/report';
import {
  GENERIC_FIELDS,
  guessMapping,
  type GenericField,
  type HeaderPeek,
} from '../ingest/parseGenericCsv';
import { parseLooseDate } from '../ingest/dates';
import { formatDate } from '../format';
import { Button, Card, Field, Notice, Select } from '../ui/primitives';

export const SOURCE_LABEL: Record<SourceKind, string> = {
  strong: 'Strong',
  hevy: 'Hevy',
  generic: 'Mapped CSV',
};

/**
 * "Which column is which", for a CSV that is neither Strong's nor Hevy's.
 *
 * The guess is a starting point and is always shown for confirmation, never
 * applied silently: a wrong column here would import a plausible-looking
 * history of the wrong numbers. The preview under the selects is the check --
 * the first rows as they would be read, dates parsed.
 */
export function ColumnMapper({
  filename,
  peek,
  unit,
  busy,
  onConfirm,
  onCancel,
}: {
  filename: string;
  peek: HeaderPeek;
  /** The import unit, used when the file names none. */
  unit: WeightUnit;
  busy: boolean;
  onConfirm: (mapping: GenericMapping) => void;
  onCancel: () => void;
}) {
  const [mapping, setMapping] = useState<GenericMapping>(() => guessMapping(peek));

  const set = (field: GenericField, header: string) =>
    setMapping((m) => {
      const next: GenericMapping = { ...m };
      if (header === '') {
        if (field === 'date' || field === 'exercise') next[field] = '';
        else delete next[field];
      } else next[field] = header;
      return next;
    });

  const col = (name: string | undefined) => (name ? peek.headers.indexOf(name) : -1);
  const preview = useMemo(() => {
    const d = col(mapping.date);
    const e = col(mapping.exercise);
    const w = col(mapping.weight);
    const r = col(mapping.reps);
    return peek.rows.map((row) => {
      const date = d === -1 ? null : parseLooseDate(row[d], mapping.dateOrder);
      return {
        date: date ? formatDate(date) : null,
        rawDate: d === -1 ? '' : (row[d] ?? ''),
        exercise: e === -1 ? '' : (row[e] ?? ''),
        weight: w === -1 ? '' : (row[w] ?? ''),
        reps: r === -1 ? '' : (row[r] ?? ''),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapping, peek]);

  const ready = mapping.date !== '' && mapping.exercise !== '';
  const badDates = preview.length > 0 && preview.every((p) => p.date === null) && mapping.date !== '';

  return (
    <Card
      rail
      title={'Which column is which in ' + filename + '?'}
      subtitle="This is not a Strong or Hevy export, so nothing is assumed. It needs one row per set; pick the date and exercise columns at least, and check the preview reads the way you logged it."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {GENERIC_FIELDS.map(({ field, label, required }) => (
          <Field key={field} label={label + (required ? ' *' : '')}>
            <Select value={mapping[field] ?? ''} onChange={(e) => set(field, e.target.value)}>
              <option value="">{required ? 'Choose a column' : 'Not in this file'}</option>
              {peek.headers
                .filter((h) => h !== '')
                .map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
            </Select>
          </Field>
        ))}
        <Field label="Numeric dates are">
          <Select
            value={mapping.dateOrder}
            onChange={(e) => setMapping((m) => ({ ...m, dateOrder: e.target.value as GenericMapping['dateOrder'] }))}
          >
            <option value="dmy">day / month / year</option>
            <option value="mdy">month / day / year</option>
          </Select>
        </Field>
      </div>

      <p className="mt-3 text-xs text-faint">
        Weights are read as <span className="font-medium text-ink">{unit}</span> unless the weight
        header or a unit column says otherwise. Change the import unit in Settings first if that is
        wrong.
      </p>

      {preview.length > 0 && ready && (
        <div className="mt-3 overflow-x-auto rounded-md border border-line">
          <table className="w-full text-left text-xs">
            <thead className="bg-sunken">
              <tr className="hud-label">
                <th className="px-2 py-1.5 font-medium">Date</th>
                <th className="px-2 py-1.5 font-medium">Exercise</th>
                <th className="px-2 py-1.5 font-medium">Weight</th>
                <th className="px-2 py-1.5 font-medium">Reps</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((p, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="num px-2 py-1">
                    {p.date ?? <span className="text-danger">unreadable: {p.rawDate}</span>}
                  </td>
                  <td className="px-2 py-1 text-ink">{p.exercise}</td>
                  <td className="num px-2 py-1">{p.weight}</td>
                  <td className="num px-2 py-1">{p.reps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {badDates && (
        <div className="mt-3">
          <Notice tone="warn" title="None of the previewed dates could be read.">
            Check the date column, and whether the dates are day-first or month-first.
          </Notice>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" disabled={!ready || busy} onClick={() => onConfirm(mapping)}>
          {busy ? 'Importing…' : 'Import with this mapping'}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
