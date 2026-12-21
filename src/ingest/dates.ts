/**
 * Date parsing for everything that is not Strong.
 *
 * Strong writes one shape (`2023-01-09 18:15:00`) and `parseStrongDate` handles
 * it. Every other source is worse: Hevy's app export writes the date in the
 * PHONE'S language (`13 Okt. 2026, 18:04`, `26 janv. 2024`), its web export
 * writes US English with a 12-hour clock (`Oct 28, 2026, 6:04 PM`), Fitbod
 * appends a UTC offset, and a spreadsheet can hold anything.
 *
 * Everything is returned as LOCAL wall-clock time, matching the rest of the
 * app, except where the value carries an explicit offset -- then the instant is
 * honoured and shown in local time.
 */

/** Which of two ambiguous numbers is the day in `03/04/2025`. */
export type DateOrder = 'dmy' | 'mdy';

function fold(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\./g, '');
}

/** Full month names and the abbreviations that are not just their first three letters. */
const MONTH_NAMES: Record<string, number> = {};
function months(index: number, ...names: string[]) {
  for (const n of names) MONTH_NAMES[fold(n)] = index;
}
// English, German, French, Spanish, Italian, Dutch, Portuguese.
months(0, 'january', 'januar', 'janvier', 'janv', 'enero', 'gennaio', 'januari', 'janeiro');
months(1, 'february', 'februar', 'février', 'févr', 'febrero', 'febbraio', 'februari', 'fevereiro');
months(2, 'march', 'märz', 'mrz', 'mars', 'marzo', 'maart', 'mrt', 'março');
months(3, 'april', 'avril', 'abril', 'aprile');
months(4, 'may', 'mai', 'mayo', 'maggio', 'mei', 'maio');
months(5, 'june', 'juni', 'juin', 'junio', 'giugno', 'junho');
months(6, 'july', 'juli', 'juillet', 'juil', 'julio', 'luglio', 'julho');
months(7, 'august', 'août', 'agosto', 'augustus');
months(8, 'september', 'sept', 'septembre', 'septiembre', 'setiembre', 'settembre', 'setembro');
months(9, 'october', 'oktober', 'octobre', 'octubre', 'ottobre', 'outubro');
months(10, 'november', 'novembre', 'noviembre', 'novembro');
months(11, 'december', 'dezember', 'décembre', 'diciembre', 'dicembre', 'dezembro');

/** Three-letter prefixes, for abbreviations not listed above. */
const MONTH_PREFIX: Record<string, number> = {
  jan: 0, ene: 0, gen: 0,
  feb: 1, fev: 1,
  mar: 2, mrz: 2, mrt: 2,
  apr: 3, avr: 3, abr: 3,
  may: 4, mai: 4, mag: 4, mei: 4,
  jun: 5, giu: 5,
  jul: 6, lug: 6,
  aug: 7, ago: 7, aou: 7,
  sep: 8, set: 8,
  oct: 9, okt: 9, ott: 9, out: 9,
  nov: 10,
  dec: 11, dez: 11, dic: 11,
};

function monthIndex(word: string): number | null {
  const w = fold(word);
  const exact = MONTH_NAMES[w];
  if (exact !== undefined) return exact;
  const prefix = MONTH_PREFIX[w.slice(0, 3)];
  return prefix === undefined ? null : prefix;
}

type Clock = { h: number; m: number; s: number };

/** Pull a clock time out of the string, returning what is left. */
function takeTime(s: string): { rest: string; clock: Clock } {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:([ap])\.?\s*m\.?)?/i.exec(s);
  if (!m) return { rest: s, clock: { h: 0, m: 0, s: 0 } };
  let h = Number(m[1]);
  const meridiem = m[4]?.toLowerCase();
  if (meridiem === 'p' && h < 12) h += 12;
  if (meridiem === 'a' && h === 12) h = 0;
  return {
    rest: s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length),
    clock: { h, m: Number(m[2]), s: Number(m[3] ?? 0) },
  };
}

function build(y: number, mo: number, d: number, c: Clock): Date | null {
  if (mo < 0 || mo > 11 || d < 1 || d > 31 || c.h > 23 || c.m > 59) return null;
  const date = new Date(y, mo, d, c.h, c.m, c.s);
  // A day of 31 in a 30-day month rolls over rather than failing; refuse it.
  if (Number.isNaN(date.getTime()) || date.getMonth() !== mo) return null;
  return date;
}

/**
 * Parse one date cell. `order` only matters for all-numeric dates with the year
 * last; null on anything unreadable, never a throw.
 */
export function parseLooseDate(raw: string | undefined | null, order: DateOrder = 'dmy'): Date | null {
  if (raw == null) return null;
  const s = raw.trim();
  if (s === '') return null;

  // ISO-like, year first. An explicit offset (`+0000`, `Z`) is an instant.
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (iso) {
    const [y, mo, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
    const clock = { h: Number(iso[4] ?? 0), m: Number(iso[5] ?? 0), s: Number(iso[6] ?? 0) };
    const zone = iso[7];
    if (zone && iso[4] !== undefined) {
      const local = build(y, mo, d, clock);
      if (local === null) return null;
      let offsetMin = 0;
      if (zone.toUpperCase() !== 'Z') {
        const z = /([+-])(\d{2}):?(\d{2})/.exec(zone);
        if (z) offsetMin = (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3]));
      }
      return new Date(Date.UTC(y, mo, d, clock.h, clock.m, clock.s) - offsetMin * 60000);
    }
    return build(y, mo, d, clock);
  }

  const { rest, clock } = takeTime(s);

  // All-numeric, year last: 28/10/2026, 10-28-26, 28.10.2026.
  const num = /^\D*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\D*$/.exec(rest);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    let y = Number(num[3]);
    if (y < 100) y += 2000;
    // A number over 12 can only be the day, whatever the order says.
    const dayFirst = a > 12 ? true : b > 12 ? false : order === 'dmy';
    return dayFirst ? build(y, b - 1, a, clock) : build(y, a - 1, b, clock);
  }

  // Month as a word, in any position and any of the languages above.
  const year = /(?:^|\D)(\d{4})(?:\D|$)/.exec(rest);
  const word = /[A-Za-z\u00c0-\u017f]{3,}/.exec(rest);
  if (year && word) {
    const mo = monthIndex(word[0]);
    const withoutYear = rest.replace(year[1] as string, ' ');
    const day = /(?:^|\D)(\d{1,2})(?:\D|$)/.exec(withoutYear);
    if (mo !== null && day) return build(Number(year[1]), mo, Number(day[1]), clock);
  }

  return null;
}

/**
 * Whether a column of all-numeric dates is unambiguously day-first or
 * month-first, from the first value that settles it. Null when none does.
 */
export function sniffDateOrder(values: string[]): DateOrder | null {
  for (const v of values) {
    const m = /^\D*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})/.exec(v.trim());
    if (!m) continue;
    if (Number(m[1]) > 12) return 'dmy';
    if (Number(m[2]) > 12) return 'mdy';
  }
  return null;
}
