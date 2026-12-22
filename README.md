# StrongInsight

[![CI](https://github.com/JonathanContrerasM/StrongInsight/actions/workflows/ci.yml/badge.svg)](https://github.com/JonathanContrerasM/StrongInsight/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Local-first analysis of a workout-tracker CSV export: [Strong](https://www.strong.app/),
[Hevy](https://www.hevyapp.com/), or any one-row-per-set CSV once you say which column is which.
Several exports can be merged into one history.
Everything runs in the browser; nothing is uploaded and there is no backend.

Drop your export onto the page and it becomes a queryable model of every set you have logged:
progression and volume charts, a training calendar, exercise clustering that recovers your real
training split from Strong's auto-generated workout names, a weakness engine that gates its
findings for statistical significance rather than always finding something, a recovery view that
shows which muscles are still fatigued and which are ready to train today, and a comparison
against a second person's export that refuses the comparisons which do not actually mean
anything. Bodyweight work is resolved through a bodyweight history, so a weighted pull up reads
as bodyweight plus the belt rather than as the belt alone — and is shown that way, `120 kg (80 bw + 40)`.

No backend, no account, no telemetry — there is not a single network call in `src/`.

![The StrongInsight dashboard](public/shots/dashboard-dark.png)

```bash
npm install
npm run dev      # /  is the landing page, /app.html is the app
npm test
npm run build
```

Then drag `fixtures/sample_workouts.csv` onto the import page — it is a committed, synthetic
export, so a fresh clone has something to look at.

---

## Four things it refuses to get wrong

Each of these is a place where the obvious implementation produces a confident, wrong answer.
Every figure below was measured against a real 6,517-row export, not assumed.

**Bodyweight is real load.** 31% of working sets in the reference export carry weight 0. Treat
weight as absolute and a third of that training computes to zero volume, with the most-trained
movement of all — the pull up — rendered invisible. Load resolves per set against a bodyweight
history. → [The critical design constraint](docs/ingest.md#the-critical-design-constraint-bodyweight)

**Your split is recovered, not guessed.** Strong names every session after the time of day, so the
routine is nowhere in the export — but which exercises share a session is. Clustering on session
co-occurrence recovers Push, Pull and Legs from 199 workouts all labelled `Abend-Workout`, and
below a silhouette of 0.12 it says the split is *not well separated* instead of drawing three
confident boxes around noise. → [The recovered training split](docs/analysis.md#the-recovered-training-split)

**Weaknesses pass a significance gate.** Search seven weekdays for the one you train least and one
of them always comes last. Every finding carries a z and the size of the family it was searched
within; only what survives a Bonferroni correction is reported as *clear*. What got suppressed is
counted and shown, because that number is the feature's credibility.
→ [The Improvements tab](docs/analysis.md#the-improvements-tab-refusing-to-confabulate)

**Bad comparisons are refused, and named.** 60 kg on one manufacturer's stack is not 60 kg on
another's, and a bodyweight movement needs both bodyweights. On the friendliest possible test only
19 of 63 shared exercises were comparable at all — and each refusal is surfaced with its reason
rather than folded into an average.
→ [The Compare tab](docs/analysis.md#the-compare-tab-two-people-and-what-does-not-compare)

---

## What is in it

| | |
|---|---|
| **Dashboard** | Volume, sessions, sets and consistency; a records rail with PRs per month, where an exercise's first session sets none; current and longest streak of weeks with two or more sessions; a training calendar with three states rather than two; how often each movement group is trained and how long since; the recovered split; volume over time stacked by muscle or pattern; balance plotted as log2 of the ratio; a muscle heatmap that defaults to row-relative. |
| **Improvements** | Every lift trained in the last 12 weeks, called as going backwards, stalled or progressing only when the change beats session-to-session noise, each with a concrete next step (the reps to chase, the next plate, or a week off). Then weekly hard sets per muscle over twelve weeks against the 10–20 guide band, and under that the gated long-run patterns: consistency, records, neglect and balance, with the counters in the open. → [Lift status](docs/analysis.md#lift-status-what-to-do-next-not-just-what-happened) |
| **Recap** | The header's date range on one 1080×1350 card (sessions, volume, records, streak, most-trained lifts, heaviest set, biggest gain), saved as PNG or SVG in the browser; and the app's conclusions as a text summary to paste into an AI assistant. Neither is sent anywhere. |
| **Exercises** | Every lift in a sortable table, and behind any row the full history: estimated 1RM, per-session heaviest load and volume as two facets, every record it ever set, strength as a multiple of bodyweight once one is recorded, a load/rep density map, and the set-position profile. |
| **Sessions** | Every workout, newest first, tagged with what it actually trained — one tag or several, judged from its own working sets rather than from the recovered split; behind any row (or any calendar day) the session as logged: every exercise in order, every set with its effective load, reps, e1RM, and RPE, rest and notes where they were recorded. |
| **Recovery** | What to train today (push / pull / legs / core, judged by their main movers); a front and back body map coloured by how fatigued each muscle is (hard sets, effort and time since each session, decaying faster for small muscles), with a ready-in estimate per muscle and a +24/48/72 h forecast; hard sets per muscle this week against a 10–20 guide band; and six weeks of fatigue history that marks every session started while a muscle was still fatigued. An export more than a week old is shown as it stood right after its last session, and the view says so. → [The Recovery tab](docs/analysis.md#the-recovery-tab-fatigue-is-a-model-said-out-loud) |
| **Compare** | A second person's export and bodyweight history, compared as rates rather than totals, with an explicit list of what was excluded and why. Stored on your device, removable in one click. |
| **Tagging tray** | The queue of exercises whose metadata is still a guess, highest set count first. Anything unconfirmed renders with a visible `unverified` marker wherever it appears. |
| **Import** (upload icon, top right) | Your export and your bodyweight history together, since neither reads without the other; then an ingest report rather than a spinner: row counts, the W/D split, every unrecognised token with its verbatim value and file line, and the traps found in your own data. |
| **Settings** (gear icon, top right) | Units, week start, theme, the body figure for Recovery, metadata export/import, archive rollback, reset. |
| **Range** | A 3 / 6 / 12 month / all switch in the header, counted back from your last session rather than from today, plus a custom window picked on a calendar that only offers days you trained (with one-click chips per year and "since last PR"). Every chart and every finding on the analytical tabs follows it together, and it rides in the URL (`#dashboard?range=3m`) so a reload or a shared link keeps it. |

<table>
<tr>
<td width="50%"><img src="public/shots/recovery-dark.png" alt="Recovery: what is ready to train"></td>
<td width="50%"><img src="public/shots/recovery-history-dark.png" alt="Weekly hard sets and fatigue history"></td>
</tr>
<tr>
<td width="50%"><img src="public/shots/improvements-dark.png" alt="Improvements: each lift, and what to do next"></td>
<td width="50%"><img src="public/shots/compare-dark.png" alt="Compare: what was left out, and why"></td>
</tr>
<tr>
<td width="50%"><img src="public/shots/exercise-detail-dark.png" alt="One exercise, in full"></td>
<td width="50%"><img src="public/shots/tagging-tray-dark.png" alt="The tagging tray"></td>
</tr>
</table>

Light and dark are both first-class; every screenshot above has a `-light` twin in
[`public/shots/`](public/shots), all generated by `scripts/make-screenshots.mjs` (macOS, Linux or
Windows; it needs a Chromium-family browser installed).

---

## Privacy

A Strong export is years of training history with exact timestamps — personal health and routine
data. The app is built so that uploading it is not something it *can* do:

- **No account, no backend, no telemetry.** `src/network.test.ts` walks every source file and fails
  on a fetch, a request object, a beacon, a socket or a remote import.
- **The browser enforces it too.** The built pages carry a content security policy (`csp.ts`) that
  lets them talk to their own address and nowhere else, and that refuses any script the build did
  not ship. `vercel.json` adds the headers that forbid embedding the app in another site.
- **Your export stays in your browser.** The raw CSV is kept in IndexedDB on your own device so it
  survives a reload. Clearing site data removes it.
- **A second person's data is stored the same way yours is** — their export, name and bodyweight
  history go into the same IndexedDB on the same device, so the Compare tab is still there after a
  reload. It is another person's training history, so it is worth being explicit: it is never
  uploaded, *Forget* on the Compare tab deletes it, and so does *Reset everything*.
- **A history from StrongLog arrives tab to tab.** The companion app opens StrongInsight and passes
  the data inside your browser. It is accepted only from the tab that opened it and only from an
  allowlisted address, and it asks before replacing a history you already have.
- **Reset everything means everything.** One button in Settings drops every stored key.

**Never commit a real Strong export.** `fixtures/strong_workouts.csv` and
`fixtures/strong_weight.csv` are gitignored on purpose. The suites measured from them use
`describe.skipIf`, so a clone reports them as *skipped* rather than failing. Locks whose expected
values are themselves personal data (real weigh-in dates and readings) live in gitignored
`*.real.test.ts` files beside the exports, so they never reach the repository at all. The
screenshots in this repository are captured from the synthetic fixture only.

---

## Under the hood

React 19, TypeScript (strict), Vite 6, Tailwind v4. **Five runtime dependencies**
(`react`, `react-dom`, `papaparse`, `idb-keyval`, `zod`) and no charting library — all 22 charts are
hand-rolled (SVG, plus HTML bars for weekly sets), because four of the five heatmaps are `<rect>` grids that chart libraries handle
badly and the only part genuinely worth having is a handful of scales.

```
src/
  ingest/   sniffDelimiter, headerMap, classifyRow, parseCsv, parseDuration, report
  model/    types, schemas (Zod), effectiveLoad (+ enrichSets), bodyweight
  meta/     equipment, guessMeta, seedMeta, metaIndex
  store/    idb (withLock), useWorkoutData (the memo graph), useAnalytics
  derive/   e1rm, volume, setCounts, buckets, stats, series, balance, profile,
            cooccurrence, insights, compare   -- PURE, no React, no IO
  handoff/  receiving a history from StrongLog: the message protocol and its checks
  ui/       Card, Tile, Button, Field, Badge, theme  -- imports nothing but React
  charts/   scale, colour, ChartFrame + HoverLayer, parts  -- no domain knowledge
  viz/      the charts themselves: derive output -> chart primitives
  views/    Dashboard, Improvements, ExerciseList, ExerciseDetail, Compare,
            Recap, TaggingTray, Import, Settings
  landing/  the marketing page at /
```

Two rules carry most of the weight. **Parsing never depends on metadata** — `src/ingest/**` must not
import from `src/meta/**` or `src/store/**`, or every keystroke in the tagging tray would re-parse
6,517 rows. And **`derive/` is pure**: every function is a plain `(sets, metaIndex) => T` with no
React and no IO, which is what makes all of it trivially testable.

**More than 600 tests** on a fresh clone, plus StrongLog's own suite. The suites measured from the personal export skip automatically when
it is absent, so a fresh clone is green. CI runs `typecheck`, `test` and `build` on every push and
pull request, on a clean checkout — a green badge means a fresh clone is green too.

## StrongLog: the logging companion

[`logger/`](logger/) holds **StrongLog**, a separate app for logging workouts, with accounts and
a database (Supabase). It shares this app's design by importing its stylesheet and components,
and nothing else: StrongInsight itself still has no backend and makes no network calls. One
button in StrongLog opens StrongInsight in a new tab with the whole history loaded, passed
between the two tabs inside the browser. → [logger/README.md](logger/README.md)

```bash
npm run dev -w logger     # http://localhost:5174, next to `npm run dev` for StrongInsight
```

No setup is needed to look around: press **Try the demo** on its sign-in screen. That opens a
made-up eight weeks of training kept in the browser; log a workout, then *Profile → Open in
StrongInsight* shows the hand-over.

Two settings connect the deployed apps: `VITE_HANDOFF_ORIGINS` (here) lists the addresses
StrongInsight accepts a history from, and `VITE_STRONGLOG_URL` (here) points the landing page's
StrongLog button at the deployed app.

## Documentation

The reasoning behind every decision that could have gone the other way, kept out of this file so it
stays readable:

- **[The CSV, and its traps](docs/ingest.md)** — the export's real shape, the tagged union in the
  set-order column, the ordering in `classifyRow` that silently swallows 81 isometric holds if
  reversed, the bodyweight load model, and the messiest input the app takes.
- **[Architecture](docs/architecture.md)** — the layering rule, the M1–M5 memo graph and its three
  guards, why the raw CSV is stored rather than the parsed result, the metadata layers, and
  measured performance.
- **[Analysis decisions](docs/analysis.md)** — cosine over Jaccard with the numbers, why monthly
  top-set weight is noise, why per-session peaks are two series, the Bonferroni gate, and the three
  refusals in Compare.
- **[Design system](docs/design-system.md)** — the three token layers and why `@theme inline` is
  load-bearing, dark mode without a `dark:` variant, the chart palette's two locked invariants, the
  empty-app nav rule, the two Vite entries, and the URL hash.

## Contributing

Issues and pull requests are welcome.

```bash
npm install
npm test         # the personal-export suites skip when the CSVs are absent
npm run typecheck
npm run build
```

Two things worth knowing before changing anything, beyond the export rule above:

- **`fixtures/sample_workouts.csv` is generated, not edited.** It comes from
  `scripts/make-sample-fixture.mjs` with a fixed seed and is byte-reproducible. If the sample needs
  to cover a new quirk, add it to the generator, regenerate, and list it in `SAMPLE_QUIRKS` —
  `src/ingest/sample.test.ts` asserts every entry in that list is genuinely present.
- **Colour comes only from the semantic tokens.**
  `grep -rn --text -E "(text|bg|border)-(slate|amber|blue)-[0-9]" src` is expected to return
  nothing, and `src/charts/palette.test.ts` parses `index.css` directly to keep it that way.
- **The landing page's screenshots are generated too.** `node scripts/make-screenshots.mjs` builds
  the app, drives a local Brave, Chrome or Chromium headless (no Playwright, no new dependency),
  imports the synthetic sample, and writes every `public/shots/*-{light,dark}.png`. The clock is
  pinned to the morning after the sample's last session, so Recovery shows a real "train today"
  rather than a years-old export's stale notice. Re-run it after a visual change.

## License

[MIT](LICENSE)
