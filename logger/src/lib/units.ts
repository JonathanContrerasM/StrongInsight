import type { WeightUnit } from '../../../src/model/types';

const LB_PER_KG = 1 / 0.45359237;

/** Stored kilograms as the number the user types and reads, to at most two decimals. */
export function toUnit(kg: number, unit: WeightUnit): number {
  return Math.round((unit === 'lb' ? kg * LB_PER_KG : kg) * 100) / 100;
}

export function fromUnit(value: number, unit: WeightUnit): number {
  return unit === 'lb' ? value / LB_PER_KG : value;
}

/** "82.5", "100", "-" -- no trailing zeros, because this is read between sets. */
export function weightText(kg: number | null, unit: WeightUnit): string {
  return kg === null ? '-' : String(toUnit(kg, unit));
}

/** Accepts a comma as the decimal mark; null for anything that is not a number >= 0. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function clock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (h > 0 ? h + ':' + pad(m) : String(m)) + ':' + pad(s % 60);
}

/** "90", "1:30" or "1:02:03" as seconds. Null for anything else. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}
