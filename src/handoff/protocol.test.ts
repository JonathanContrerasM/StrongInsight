import { describe, expect, it } from 'vitest';
import { MAX_CSV_BYTES, READY, allowedOrigins, isImportMessage, isReadyMessage, isResultMessage } from './protocol';

describe('hand-off protocol', () => {
  it('allows the deployed StrongLog and the configured origins, plus localhost in development', () => {
    expect(allowedOrigins(undefined, false)).toEqual(['https://strong-logger.vercel.app']);
    expect(allowedOrigins('', true)).toEqual(['https://strong-logger.vercel.app', 'http://localhost:5174', 'http://127.0.0.1:5174']);
    expect(allowedOrigins(' https://log.example.com/app , https://b.example:8443 ', false)).toEqual([
      'https://strong-logger.vercel.app',
      'https://log.example.com',
      'https://b.example:8443',
    ]);
  });

  it('drops anything that is not an http(s) origin', () => {
    expect(allowedOrigins('*, javascript:alert(1), not a url, file:///c/x, https://ok.example', false)).toEqual([
      'https://strong-logger.vercel.app',
      'https://ok.example',
    ]);
  });

  it('accepts a well-formed import and nothing else', () => {
    const good = { type: 'stronginsight:import', version: 1, filename: 'a.csv', csv: 'title\nx' };
    expect(isImportMessage(good)).toBe(true);
    expect(isImportMessage({ ...good, bodyweight: [] })).toBe(true);
    expect(isImportMessage({ ...good, bodyweight: [{ date: '2026-01-05', kg: 81.4 }] })).toBe(true);
    expect(isImportMessage({ ...good, exercises: [{ name: 'VTUC', primaryMuscle: 'abs' }] })).toBe(true);
    // A muscle group has to be one this app knows, and a name has to be a sane one.
    expect(isImportMessage({ ...good, exercises: [{ name: 'VTUC', primaryMuscle: 'core' }] })).toBe(false);
    expect(isImportMessage({ ...good, exercises: [{ name: '', primaryMuscle: 'abs' }] })).toBe(false);
    expect(isImportMessage({ ...good, exercises: [{ name: 'x'.repeat(201), primaryMuscle: 'abs' }] })).toBe(false);
    expect(isImportMessage({ ...good, exercises: 'abs' })).toBe(false);
    for (const bad of [
      null,
      'stronginsight:import',
      { ...good, type: 'other' },
      { ...good, csv: '' },
      { ...good, csv: 42 },
      { ...good, filename: undefined },
      { ...good, csv: 'x'.repeat(MAX_CSV_BYTES + 1) },
      { ...good, bodyweight: 'heavy' },
      { ...good, bodyweight: [{ date: '2026-1-5', kg: 80 }] },
      { ...good, bodyweight: [{ date: '2026-01-05', kg: -1 }] },
      { ...good, bodyweight: [{ date: '2026-01-05', kg: '80' }] },
    ]) {
      expect(isImportMessage(bad), JSON.stringify(bad)?.slice(0, 60)).toBe(false);
    }
  });

  it('recognises its own ready and result messages', () => {
    expect(isReadyMessage(READY)).toBe(true);
    expect(isReadyMessage({ type: 'stronginsight:import' })).toBe(false);
    expect(isResultMessage({ type: 'stronginsight:imported', ok: true, workouts: 3, message: '' })).toBe(true);
    expect(isResultMessage({ type: 'stronginsight:imported' })).toBe(false);
  });
});
