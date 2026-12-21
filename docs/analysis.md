# Analysis decisions

[&larr; back to the README](../README.md)

The visualisation and insight layer, and the reasoning behind each choice that could have gone the
other way. Most of this page is about **refusals**: the clustering that declines to draw three boxes
around noise, the weakness engine that suppresses what it cannot distinguish from chance, and the
comparison that names what it will not compare.

See also [The CSV, and its traps](ingest.md) for the model all of this is written against.

---

## Iteration 2 — the visualisation layer

Charts are hand-rolled SVG. **No charting dependency was added**: four of the five heatmaps are
`<rect>` grids that chart libraries handle badly, and the only part of a library genuinely worth
having is a handful of scales, which are ~150 lines that now live in the pure, tested half of the
codebase.

```
src/ui/       design tokens made concrete: Card, Tile, Button, Field, Badge, theme  -- imports nothing but React
src/charts/   scale, colour, ChartFrame + HoverLayer, parts (axes, tooltip, legends)  -- no domain knowledge
src/viz/      the charts themselves: derive output -> chart primitives
src/derive/   buckets, stats, series, balance, profile, cooccurrence  -- all PURE
src/store/useAnalytics.ts   corpus-wide memos, strictly below the existing M1-M5 graph
```

`src/charts/` must never import **domain types** from `model/`. If a primitive needs to know what
a `Muscle` is, it is in the wrong layer. Pure maths is fine and is why `colour.ts` and `parts.tsx`
import from `derive/stats`.

`src/ui/` sits strictly below `charts/`: it holds the generic, domain-free chrome that views and
charts both need, so neither has to reach into the other for a button.

---

## The recovered training split

The most useful thing in the app, and it exists because of a limitation documented above: Strong's
workout names are auto-generated time-of-day labels, so the routine is invisible in the export.
But *which exercises share a session* is not.

Exercises are clustered by session co-occurrence, which reconstructs the split actually being run.
On the reference corpus it cleanly recovers **Push** (Bench, Incline, Chest Fly, Triceps, OHP,
Dips), **Pull** (Pull Up, Chin Up, Muscle Up, Curls, Rows, Face Pull) and **Legs** (Squat,
Deadlift, Leg Press, Lunges, Calf Raises) from 199 sessions all labelled "Abend-Workout".

Decisions worth keeping:

- **Cosine (Ochiai), not Jaccard.** Measured on the real corpus, cosine wins on *both* separation
  and coverage: silhouette **0.190 over 71 exercises** versus **0.132 over 56**. Jaccard penalises
  the frequency asymmetry between a staple lift and the accessories that always accompany it, so
  it recovers "things I do often" rather than "things I do together".
- **Average-linkage agglomerative clustering** on `1 - similarity`. Single linkage chains
  everything into one blob on sparse data; complete linkage fragments it. Deterministic given a
  name-sorted index, which a test asserts by re-running on reversed input.
- **The appearance threshold is measured, not assumed.** `pickThreshold` scores candidates by
  `silhouette × coverage ÷ (1 + singletons)`. Silhouette alone is biased toward discarding every
  hard case — raising the threshold always tightens what remains — and on this corpus that bias
  threw away 96 of 130 exercises to gain a little separation.
- **It refuses rather than confabulates.** Below a silhouette of 0.12 the UI says the split is
  *not well separated* instead of drawing three confident boxes around noise.
- **Clustering touches no metadata at all**; only the cluster *names* do. So a bad tag can rename a
  group but can never corrupt the grouping — and the UI says so.

---

## Session focus: what one session trained

The recovered split answers "what routine am I running". It was also being used to answer "what
was *this* session", by mapping a session's exercises to their clusters and taking the majority,
and it was wrong often enough to be noticed: a push-and-pull session came out as
"Legs (bodyweight)". Three reasons, all structural. Exercises the clustering had dropped as too
rare were never placed, so a single surviving leg accessory could be half of what was counted;
ties were broken by sort order; and for anyone who mixes push and pull the clusters were muddled
before any session was judged.

`src/derive/focus.ts` answers the second question directly. A session's **working sets** (warm-ups
out, drop sets in) are counted by movement group — push, pull, legs, core — and every group holding
at least **20%** of the assigned sets is a tag, so a session that is genuinely two things gets two
tags and reads "Push / Pull"; push, pull and legs together is "Full body". Sets rather than
exercises because sets are what a bodyweight calf raise and a three-set accessory actually differ
in, and rather than volume because a plank has none.

Group assignment reads the **pattern first and the muscle second**. `isolation` says nothing about
direction — a bicep curl is pull work, a leg extension is leg work — so it and `carry` fall through
to `muscleGroup(primaryMuscle)`. The cluster labeller counts patterns only, which is a second
reason accessory-heavy sessions were mislabelled there. Sets on `full-body`, `neck` or an unknown
muscle are counted as unassigned and shown as such; a focus that rests mostly on unconfirmed
guesses carries the app-wide `unverified` marker.

The calendar's split mode now colours a day by its leading group from a fixed four-colour legend.
Two sessions on one day that lead with different groups stay neutral rather than being forced. The
recovered clusters are unchanged and live where they belong, in the Structure panel.

---

## Three small honesty rules on the dashboard

**Relative strength is hidden until a bodyweight is recorded.** e1RM divided by an *assumed*
constant is the absolute chart scaled, and would show the same trend with false precision. Once a
real history exists, `sessionBests` carries the bodyweight of the day — from the set on a
bodyweight-relative lift, from the resolver on a barbell one — and the lift's page can plot the
ratio, which is the series that does not rise when the lifter simply gains weight.

**Frequency counts any working set; focus needs 20%.** They answer different questions. Focus
(`derive/focus.ts`) says what a session was about, so one set of curls on a leg day must not tag
it as pull. Frequency (`derive/frequency.ts`) says how often pull work happened at all, and for
recovery that set counts. Days since a group was last trained are measured to the corpus's last
session, never today, and a group is flagged only against its own typical gap — the app has no
opinion about how often anyone should train anything.

**A streak is not broken by the week the export was taken in.** `derive/streaks.ts` needs two
sessions for a week to count (one a week is attendance, not training), and measures the current
streak to the last *complete* week. A trailing partial week extends it only if it already
qualifies on its own, and the dashboard says when one was left out.

---

## Traps found in the data, and how the charts avoid them

**A "fatigue curve" would have been backwards.** Mean load *rises* across set positions, because
this athlete ramps up within their numbered sets:

| Exercise | set 1 | set 2 | set 3 | set 4 | set 5 |
|---|---|---|---|---|---|
| Squat (Barbell) | 14 kg | 36 kg | 60 kg | 73 kg | 81 kg |
| Bench Press (Barbell) | 27 kg | 55 kg | 70 kg | 75 kg | 73 kg |

Only where load is pinned at bodyweight does falling reps mean fatigue (`Push Up`: 13.0 → 11.5 →
9.3). So `setPositionProfile` returns reps **and** load, plus a `shape` of `ramping` /
`straight` / `fatiguing`, and the chart says which it is.

**Monthly top-set weight is noise.** It swings by more than 2x for a barbell squat because ramp sets and deloads
share a bucket. Progression is therefore computed **per session**, smoothed with a rolling
**median** (a mean is dragged down by one-sided deload outliers), and the line **breaks across
gaps over 28 days** rather than drawing invented progress through a layoff. A test asserts median
beats mean on synthetic deload data, so nobody "simplifies" it to a moving average later.

**Volume is heavily right-skewed** — `p25 2,346 / median 4,506 / p90 11,070 / max 24,898`, with
`p10 = 0` because roughly a tenth of sessions are pure bodyweight. Colour scales are therefore
**quantile-binned over the user's own history**, and the legend prints real values so a shade is
never read as an absolute amount.

**Three calendar states, not two.** Untrained, trained-with-no-countable-load, and trained. Letting
a rest day share a fill with the lowest volume bin is the classic calendar-heatmap lie.

**The muscle heatmap defaults to row-relative, not absolute.** On absolute volume it only ever says
"legs are heavy" — squat volume dwarfs lateral raises, every upper-body row goes pale, and the
chart carries no information. Row-relative asks the useful question instead. The active mode is
labelled loudly, because a diverging scale mistaken for an absolute one is genuinely misleading.

**Balance is plotted as `log2(ratio)`.** On a raw ratio axis 2:1 sits at 2.0 and 1:2 at 0.5, so
half the range is squashed into `[0,1]` and equal-and-opposite imbalances look wildly different.
A missing side yields `null`, never `Infinity` or `0`.

**Time-of-day may not exist.** Strong's date column has an optional time component; an export
without one puts every session at midnight and draws a dramatic fake spike. `habitMap` reports
`hasTimeOfDay` and the chart falls back to a weekday breakdown.

**Day arithmetic is date-based, never `+86400000`.** Epoch-ms stepping drops or duplicates a day
across a DST boundary, and this range spans several.

---

## Per-session peaks: why it is two series, not one

Clicking any row in **Exercises** opens that exercise's full history. Among its charts, *"Per
session: heaviest load and volume"* plots two facets on a shared time axis rather than one line,
because the two measurements genuinely disagree:

Measured across the reference export, the session with the **highest total volume** was frequently
not the session with the **heaviest set** — for barbell squats the biggest workload day was done at
under half the peak load, months apart from it.

A single line would have had to pick one of those stories and silently discard the other, and a
dual axis would have implied an alignment between kilograms and total volume that does not exist —
so they get separate facets.

Heaviest-per-session is the noisier series by nature (squat runs 80, 90, 80, 60, 90, **40**, 90 …)
because deload days sit in it alongside top sets; the smoother workload series beside it is what
makes those dips interpretable. The load line breaks across layoffs over 28 days rather than
bridging them — Squat splits into 6 segments (gaps of 47, 42, 38, 60 and 42 days), Pull Up into 3.

Note that "heaviest" is **effective** load, so a weighted pull up reads as bodyweight plus the
added plates, not as the small number in the raw weight column. Because heaviest is now a first-class series
here, the *Strength progression* card above it plots estimated 1RM alone rather than showing the
same data twice.

---

## Metadata honesty in charts

The iteration-1 promise — an unverified tag is visible wherever it appears — is kept concretely:
an amber ring on any heatmap cell that is ≥25% unverified, a clickable *"N% unverified tags"* chip
on every metadata-grouped chart that jumps to the Tagging tray, `unknown` always present as an
explicit category pinned last rather than dropped, and the `volume()` exclusion breakdown printed
under the volume chart. The calendar, co-occurrence matrix, habit map, progression and density
charts depend on **no** metadata, which is worth knowing when judging what survives a bad tag.

---

## Records: when, not just what

`src/derive/records.ts` turns the corpus into personal-record *events* — every time a lift's best
was beaten, with a date and what it beat — rather than a current best per lift. Three kinds,
because "a PR" means three things to a lifter and picking one on their behalf would hide the
other two:

| kind | beats | reads as |
|---|---|---|
| `load` | the heaviest effective load ever lifted | what went on the bar |
| `e1rm` | the best estimated 1RM | capability |
| `reps-at-load` | the most reps at a load *already lifted before* | the rep PR |

Two rules keep the feed honest, and both are tested:

- **An exercise's first session sets no records.** There is nothing to beat. Without the rule
  every lift opens with three PRs, and a "records per month" chart becomes a chart of when
  exercises were first tried.
- **Ties are not records**, and a load never lifted before is a load record *or nothing* — not a
  rep record too, or a heavier single would count twice.

A session is evaluated against the state *before* it and absorbed afterwards, so two sets that
both beat the old best yield one record, not two. Warm-ups and empty-bar sets are ineligible.

On a bodyweight-relative movement the effective load moves with the bodyweight history, so a
heavier lifter doing the same reps registers a load record. That is correct by the app's own load
model — see the README on why bodyweight is real load — but such records are flagged
`bodyweightDriven` and labelled in the UI, because "you got heavier" and "you got stronger"
deserve different reactions.

The monthly chart is spanned to the corpus, not to the last record. A lifter whose last PR was
in March would otherwise get a chart that ends in March, and the dry months since are exactly what
the chart is for.

---

## Lift status: what to do next, not just what happened

The gated findings below are careful and, for most people most weeks, not actionable: "you train
on Mondays" changes nothing. The top of the Improvements tab therefore answers a narrower
question for every lift trained in the last 12 weeks (`src/derive/liftStatus.ts`): is it going
up, flat, or down, and what is the next move.

- **Input**: the best non-warm-up set per session, as estimated 1RM, over the 84 days before the
  last session. A lift needs four sessions spanning three weeks, the last within six weeks.
- **A state needs two things at once**: a least-squares slope with |z| >= 1.96, *and* a fitted
  change of at least 2.5% of the lift. Either alone is how a tracker ends up calling noise a
  trend.
- **Stalled is a claim, not a default.** It is an equivalence test: the slope's confidence band
  has to sit inside +/-2.5%. A lift that is merely too noisy to call is listed as not called.
- **Lifts only trained above 12 reps** have no honest 1RM, so they are tracked on an uncapped
  Epley index, labelled as an index, and never shown as a 1RM.
- **The advice is structured data** (`add-reps`, `add-load`, `ease-off`, `train-more`, `keep`),
  turned into a sentence in the view. Double progression: add reps at the same load up to the
  top of the range, then take the next plate the equipment allows and start again. A regressing
  lift trained as often as before reads as fatigue and gets a lighter week; one trained less
  often gets told that instead.

Weekly sets per muscle reuses the Recovery tab's set count unchanged, over twelve rolling weeks,
so the two tabs cannot disagree. Nothing here is corrected for multiple comparisons the way the
findings are: it is a status board for every lift, shown with its evidence, not a search for the
worst one.

---

## The Recap tab

`derive/recap.ts` reduces the header's date range to counts and maxima, so the card cannot
disagree with the dashboard. The card is one SVG whose colours are all token attributes;
`ui/download.ts` resolves those tokens to the current theme's values, serialises the SVG and
draws it to a canvas for the PNG. No font or image is fetched.

`derive/aiSummary.ts` writes the *conclusions* (lift states, weekly sets, frequency, recent
records, surviving findings, and how each number was computed) rather than raw sets: a model
handed ten thousand rows redoes the arithmetic and gets bodyweight lifts wrong. The app copies
the text to the clipboard and stops there; it calls no model itself.

---

## The Improvements tab: refusing to confabulate

A weakness engine finds weaknesses whether or not any exist. Search seven weekdays for the one
you train least and one of them always comes last; search 34 lifts for a stall and several
always look stalled. The measured weekday rates on the reference corpus, against an overall
28.1%:

| | Sat | Fri | Wed | Mon | Tue | Sun | Thu |
|---|---|---|---|---|---|---|---|
| rate | 5.0% | 16.8% | 25.7% | 28.7% | 38.2% | 40.6% | 41.6% |
| z | **-5.18** | -2.52 | -0.53 | +0.14 | +2.28 | +2.79 | **+3.01** |

Saturday is a real hole. **Monday and Wednesday are indistinguishable from noise**, and a naive
version of this feature would report "you tend to skip Wednesdays" with a straight face. So
`src/derive/insights.ts` reports, for every rule, a z *and* the size of the test family it was
searched within, and one `gate()` decides what the user ever sees:

- **clear** survives a Bonferroni correction across the family — |z| >= 2.69 among seven
  weekdays, 3.18 among 34 lifts.
- **suggestive** clears the ordinary 1.96 bar but not that one, and is labelled as such.
- Anything below is **suppressed**, counted, and never shown.

Three counters are surfaced in the UI rather than hidden, because they are the feature's
credibility: patterns tested, suppressed as too weak, and tested-and-fine. A weekly-frequency
decline from 2.04 to 1.86 sessions looks real and is not (z ~ 0.9); it is suppressed, and a test
asserts that it stays suppressed.

Two framing decisions worth keeping:

- **It measures training rate, not skipping.** Someone running Tue/Thu/Sun by design has not
  skipped Saturday. And past half the week, untrained days fold into one observation —
  "your training sits on Mondays, Wednesdays and Fridays" — because four separate cards about a
  three-day split are four accusations aimed at the programme itself.
- **No dependence on "now".** `derive/` forbids dates-from-now, so "abandoned" is measured
  against the last session in the corpus. That is also simply more correct: against a CSV
  exported three months ago, wall-clock recency would call every lift in it abandoned.

Findings that are *facts* rather than inferences — a lift genuinely untouched for 119 days —
carry `z: null` and bypass the gate explicitly, so the gate cannot quietly become decorative.

**A plateau is a claim, and gets tested.** A slope that merely fails to be negative is what every
lift looks like before there is evidence either way, so "stalled" is not "slope about zero". The
rule asks whether the fitted gain over the observed span is *significantly smaller than a
meaningful one* — 2.5% of the lift's estimated 1RM, one small plate a side over two months or more
— and scores it as how many standard errors the slope sits below that minimum, through the same
family-corrected gate as everything else. A slope that is negative but not provably so gets the
same test, because flat is where most such lifts actually sit; only a *provably* falling lift is
reported as going backwards. A lift with the identical e1RM in every session has no scatter to
infer from and is reported as a fact. The synthetic fixture plants one of each shape — a steady
climb and a tight plateau — and a test asserts the engine tells them apart while calling nothing
on the lifts that merely jitter.

**What is going well shares the gate.** A lift climbing at three sigma is as real as one falling at
three sigma, and a page that can only ever accuse reads as a list of accusations. So a test that
comes back fine may hand the collector the good-direction finding, and it is shown under *Going
well* only if it would have survived as a weakness. Below the bar it is silently a pass: the
counters keep their meaning, and the section cannot become the soft-focus version of the tab.

**The PR-rate rule looks at the last twelve months only.** Over a whole history the rate of
personal records *always* falls — a first year is nothing but records — and a rule that measured
the whole span would tell every intermediate lifter they are drying up. Over the last year, a
falling slope in records per month says something about now. Every record kind counts, since a
lift can set rep PRs for months without a load PR and that is still progress, and the window is
spanned to the corpus so the dry months after the last record are in it.

---

## The Compare tab: two people, and what does not compare

Upload another person's export and compare it against your own. Most of what you would naturally
compare is meaningless, and saying so is the feature.

Measured by splitting the reference corpus in half and treating the halves as two people — the
friendliest possible case, one person and one exercise vocabulary — overlap was **0.48 Jaccard**,
and after every gate only **19 of 63 shared exercises** were comparable at all. Between two
different people it is worse.

**Three refusals**, each surfaced in the UI with its reason rather than folded into an average:

- **Machine and cable loads are not a shared unit.** 60 kg on one manufacturer's stack is not
  60 kg on another's, and a cable's label depends on the pulley ratio. Only free weights and
  bodyweight mean the same thing in two different gyms. On the split corpus this removed 18 of
  the 63 shared lifts.
- **Equipment is often not stated at all.** Strong only names it in a trailing parenthetical, so
  `Leg Press` and `Triceps Extension` both infer `equipment: 'unknown'` — one is a machine, one
  might be a dumbbell, and neither can be verified. 13 more lifts.
- **Bodyweight movements need both bodyweights.** A pull up logged at zero load is a different
  amount of work for two different people, and the workout export does not carry it. Note the
  gate order: `loadType` is checked *before* `equipment`, because `Pull Up`, `Chest Dip` and
  `Muscle Up` all infer `equipment: 'unknown'` while correctly inferring `bodyweight-plus` —
  checking equipment first files every one of them as a machine.

**The headline number is the median session best, not the personal best.** A max is a maximum
over a sample, so it climbs with the number of attempts logged rather than with strength.
Subsampling the reference corpus 400 times per sample size:

| Squat sessions sampled | max | median session best |
|---|---|---|
| 5 | 123.1 | 107.4 |
| 20 | 129.8 | 107.9 |
| 51 (all) | 133.3 | 108.0 |

The max drifts 4.4–8.8% across the three biggest lifts; the median does not move. Comparing a
five-year export against a one-year one on PRs would flatter the longer history for nothing. The
PR is still shown, beside its session count, labelled as context.

Everything about training *shape* — sessions per week, sets per session, volume per week, share
of volume by muscle, rep ranges — needs no normalisation between two people and is compared as
rates, never totals. So is "what they train and you don't", which is the one output that needs no
matching, no units, and no bodyweight.

The second person lives in a module-level store (`store/comparePerson.ts`, the same shape as
`ui/theme.ts`) rather than component state, because App unmounts each view on navigation and
losing the file every time you glanced at the dashboard was untenable. That store **is
persisted**, to one IndexedDB key, `compare:person`, holding their name, their export and their
bodyweight history.

That is a deliberate reversal of what this used to do, and it deserves stating rather than
burying. The earlier design kept them in a plain module variable so a reload wiped them, on the
argument that somebody else's training history has no business in your database. What that
actually bought was a tab you used once: every visit meant re-dropping the CSV and re-typing a
whole bodyweight history. The record is now written, and the guarantees that remain are the ones
that were doing the real work — it never leaves the device (`src/network.test.ts` still fails the
build on a single network call anywhere in `src/`), *Forget* on the tab deletes the key, and so
does *Reset everything*. The tab says so where the file is dropped.

Their bodyweight is a full dated history rather than the single number it used to be, resolved
through the same `makeBodyweightResolver` yours uses, so their pull ups are computed against what
they weighed that month instead of one flat figure — the two sides of the comparison are now
computed the same way. Their export carries the `unit` it was read under, stamped at drop time:
without that, changing your own input-unit setting would silently reinterpret their entire stored
history at 2.2x on the next reload.

It also gets its own metadata map rather than the store's — partly so their exercises stay out of
your tag table and tagging tray, and partly for correctness, since the store's lazy resolver
would guess their unseen names without the observed-weights hint and resolve bodyweight movements
to `external`.

One hazard worth knowing: set and workout ids are content hashes of date plus name, and Strong's
workout names are auto-generated time-of-day labels, so **two people who trained the same evening
produce the same `workoutId`**. The two set arrays are never pooled or keyed together, which is
what keeps that harmless.

---

## The Recovery tab: fatigue is a model, said out loud

The tab colours a front and back body outline by how fatigued each muscle is, and lists the muscles
with when each will be ready again. The idea is borrowed from openGym's *Fatigue* view. The code is
not: openGym is AGPL, so the model was re-derived from its description and written fresh. The
outlines are MuscleMap by Melih Colpan (MIT), generated by `scripts/make-body-paths.mjs` from a
pinned commit; see `NOTICE.md`.

**The model** (`src/derive/recovery.ts`), per muscle:

| Step | Rule |
|---|---|
| Stimulus unit | Hard sets, not tonnage. Primary muscle 1, each secondary 0.5. Tagged `full-body`/`unknown` are left out and counted. |
| Effort | Full at RIR <= 3, linear down to 0.3 at RIR >= 6. RIR = 10 - RPE when logged; otherwise Epley inverted against the exercise's best e1RM of the previous 90 days; otherwise full. Warm-ups 0.3. |
| Per session | Capped at 12 sets per muscle, then divided by 8. |
| Familiarity | x `clamp((this week + 4) / (baseline + 4), 0.5, 2)`. "This week" is the muscle's sets on the session's **calendar day and the six before it**; the baseline is the weekly average of the four weeks before that. The same session tires a lifter who does it weekly less than one back from a break. |
| Decay | Exponential. Half-life 30 h for quads, hamstrings, glutes, lower back, adductors and abductors; 24 h for chest, back, lats, traps and calves; 18 h for shoulders, arms and trunk. Sessions older than 30 days are ignored. |
| Output | `1 - e^-x` of the decayed sum, so it saturates instead of growing without bound. |

**One threshold table.** In openGym the colour bands and the word labels are set separately and
disagree in two places: a muscle can be tinted yet labelled ready, or labelled fatigued yet drawn
orange. Here `FATIGUE_LEVELS` is the only table, and both the colour and the label are read from it:

| Fatigue | Level | State |
|---|---|---|
| < 0.25 | 0 (bare body) | ready |
| 0.25 - 0.375 | 1 | recovering |
| 0.375 - 0.5 | 2 | recovering |
| 0.5 - 0.7 | 3 | fatigued |
| >= 0.7 | 4 | fatigued |

"Ready in ~N h" is solved in closed form from the decay, assuming no more training.

**Calibration, revised once.** The first version compared each session's trailing seven *days by
the hour* against the trailing 28, and used 24/30/48 h half-lives. Both made it read too cautious:

- **Same-weekday double counting.** Someone who trains legs every Friday, starting an hour earlier
  than the week before, had last Friday land 6 days 23 hours back. That put it inside "this week",
  so the routine read as a 1.5x spike. Calendar days fix this. So does keeping the current week out
  of its own baseline: a routine is now exactly gain 1, whatever the time of day. A test pins this
  for weekly and twice-weekly patterns.
- **Half-lives.** A routine 12-set leg day read about six days to recover, against the two to three
  days commonly reported. It now reads about three (67 h on the sample's last leg day), and eight
  chest sets about two.

The gain now depends only on each session's own past. The per-session work therefore runs once
(`fatigueStimuli`), and any moment is read off it cheaply: now, a forecast, or every day of the
history strip.

**What the tab shows besides the map**

- **Train today.** Push, pull, legs and core, each as ready as its *main movers*:
  - push: chest, shoulders, triceps
  - pull: back, lats, biceps
  - legs: quads, hamstrings, glutes
  - core: abs, obliques, lower back

  Grip-tired forearms do not take "pull" off the table.
- **Forecast.** +24/48/72 h moves the map, the list and Train today forward, assuming no training in
  between. Volume and history stay at the anchor, because they describe what was done.
- **Weekly volume.** Hard sets per muscle over the last 7 days, weighted exactly as fatigue is,
  against a 10-20 band. That band is the range commonly cited for hypertrophy, and it is shown as a
  guide, not a verdict. Only muscles trained in the last four weeks are listed, so an untrained neck
  is not reported as a shortfall.
- **History.** Fatigue per muscle at the end of each of the last 42 days, with training days marked.
  A session counts as *went in fatigued* when the muscle was already at 50% or more as it started.
  Starting while merely recovering is ordinary and is not flagged.

**Now, not the last session.** This tab is the one exception to the "no wall clock" rule. When the
last session ended more than 7 days ago, decaying to today would only show a body that has recovered
from everything, so the view anchors to the end of the last session, says so, and offers the toggle.
`derive/` stays pure either way: `asOf` is a parameter. The tab ignores the date-range scope because
the model needs the four weeks before each recent session.

**Where muscles share a drawing.** MuscleMap has one upper-back shape for our `back` and `lats`, and
puts `abductors` on the glutes. A shared region shows its most fatigued muscle, which is the cautious
reading for a "should I rest this" map. The list shows each muscle on its own. `bodyRegions.test.ts`
ties the mapping to the generated geometry, so a regenerated drawing cannot leave a muscle undrawn.

The constants are judgement calls, not fitted values, and the card's caption says so. Sleep, food
and soreness are not in a Strong export.

---

## Out of scope in this iteration

Volume landmarks, DuckDB/SQL, any backend or sync. Linked filtering is limited to
the header's date-range scope (see [Architecture](architecture.md#the-date-range-scope-sits-below-m5));
full crossfilter is deferred, and the split *is* re-clustered on the scoped subset -- which is
stable for a handful of fixed presets in a way it would not be for a free brush. Where a decision would constrain later work, the code carries a
`// FUTURE:` comment rather than building ahead of scope.
