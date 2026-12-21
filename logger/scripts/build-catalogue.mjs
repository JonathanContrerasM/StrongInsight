/**
 * Builds src/data/catalogue.json from free-exercise-db (The Unlicense, public
 * domain): https://github.com/yuhonas/free-exercise-db
 *
 *   node logger/scripts/build-catalogue.mjs path/to/exercises.json
 *
 * Only what the picker needs is kept: name, equipment and muscles, mapped onto
 * StrongInsight's own vocabularies. Stretches are dropped; this is a lifting log.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EQUIPMENT = {
  'body only': 'bodyweight', machine: 'machine', kettlebells: 'kettlebell', dumbbell: 'dumbbell',
  cable: 'cable', barbell: 'barbell', bands: 'band', 'e-z curl bar': 'barbell',
};
const MUSCLE = {
  abdominals: 'abs', quadriceps: 'quads', 'middle back': 'back', 'lower back': 'lower-back',
};
const muscle = (m) => MUSCLE[m] ?? m;

const src = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out = src
  .filter((e) => e.category !== 'stretching')
  .map((e) => ({
    name: e.name.replace(/\s+/g, ' ').trim(),
    equipment: EQUIPMENT[e.equipment] ?? 'other',
    primary: muscle(e.primaryMuscles[0] ?? 'unknown'),
    secondary: e.secondaryMuscles.map(muscle),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'catalogue.json');
writeFileSync(file, JSON.stringify(out) + '\n');
console.log(out.length + ' exercises -> ' + file);
