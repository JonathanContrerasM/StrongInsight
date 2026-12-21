# StrongLog

The logging half: sign in, log workouts, keep them in your account. It lives in
this repository so it can share StrongInsight's design and CSV readers, but it
is a separate app with a separate build and deployment.

**StrongInsight's promise is unchanged.** Nothing under the repository's `src/`
makes a network call, and `src/network.test.ts` still enforces that. Everything
that talks to a server is in `logger/`.

```bash
npm install              # at the repository root: one install for both apps
npm run dev -w logger    # http://localhost:5174
npm test -w logger
npm run build -w logger
```

Open `http://localhost:5174/?local` to run against an in-browser stand-in with
no account and no network. That is also what you get when no Supabase project is
configured.

## What it does today

- Email and password accounts, with a profile (display name, kg or lb).
- Import a Strong or Hevy export, or any one-row-per-set CSV through the column
  mapper. Importing the same file twice overwrites; it never doubles.
- Log a workout: exercises from your own history, your custom ones, or a
  built-in catalogue of 776; sets with weight, reps, RPE and a type (normal,
  warm-up, drop, to failure); last session's numbers beside every set; notes.
  The session in progress is saved on the device at every keystroke.
- History, with edit and delete.
- One tap to StrongInsight: "Open in StrongInsight" opens it in a new tab with the
  whole history loaded. The same data can be downloaded as a CSV.

## Setting up the backend

1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql)
   once in its SQL editor.
2. Copy `.env.example` to `.env.local` and fill in the project URL and the
   publishable key. Both are public by design; row-level security protects the
   rows.
3. In Supabase, under Authentication, URL Configuration, set the Site URL to
   where StrongLog is served and add the same address (and
   `http://localhost:5174`) to the redirect URLs. The email-confirmation link
   returns there.

Deploying: a static Vite build. Set the project's root directory to `logger`,
keep "include files outside the root directory" on (the build imports
`../src`), and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`.

## The hand-off to StrongInsight

StrongLog opens StrongInsight at `#receive` in a new tab. StrongInsight announces
it is ready, StrongLog answers with the history as a CSV, and StrongInsight
imports it as if the file had been dropped on the page. The data goes from one
tab to the other with `postMessage`; no server is involved and StrongInsight
still makes no network call. The message shapes live in
`../src/handoff/protocol.ts`, which both apps import.

Two settings connect a deployment, one on each side:

| App | Setting | Value |
|---|---|---|
| StrongLog | `VITE_INSIGHT_URL` | Address of StrongInsight's `app.html` |
| StrongInsight | `VITE_HANDOFF_ORIGINS` | Origin StrongLog is served from (comma-separated for several) |

StrongInsight ignores a hand-off unless it comes from the window that opened it
and from an origin on that list. With neither set, the local dev servers
(`localhost:5173` and `localhost:5174`) find each other. If StrongInsight already
holds a history, it asks before replacing it.

## How it is put together

```
src/
  model.ts      WorkoutDoc: one workout is one document, weights in kg
  backend/      the Backend interface; Supabase over plain fetch; a local stand-in
  lib/          pure rules: the workout in progress, import conversion, the library
  state/        one provider holding the signed-in user's data
  views/        Auth, Logger, ExercisePicker, History, Exercises, Profile
  data/         catalogue.json, built by scripts/build-catalogue.mjs
```

There is no Supabase SDK: `backend/supabase.ts` speaks to the two HTTP APIs
directly and handles token refresh itself. The app has the same five runtime
dependencies as StrongInsight.

The exercise catalogue is derived from
[free-exercise-db](https://github.com/yuhonas/free-exercise-db), released into
the public domain under The Unlicense.
