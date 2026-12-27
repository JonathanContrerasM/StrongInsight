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

- Each exercise page lets you set its main muscle and equipment. The app guesses both from the
  name; a name it cannot read stays "not set" until you say. What you set travels to StrongInsight
  with the hand-off, because the exported history is only names and numbers.
- Passkeys: sign in with Face ID, a fingerprint or the device PIN after adding one under Profile.
- Email and password accounts, with a profile (display name, kg or lb), a
  "forgot password" link, and a password change under Profile.
- Import a Strong or Hevy export, or any one-row-per-set CSV through the column
  mapper. Importing the same file twice overwrites; it never doubles.
- Log a workout: exercises from your own history, your custom ones, or a
  built-in catalogue of 776; sets with weight, reps, RPE and a type (normal,
  warm-up, drop, to failure); last session's numbers beside every set; notes.
  The session in progress is saved on the device at every keystroke.
- Timed and distance exercises: a plank is logged in minutes and seconds, a run
  in kilometres (miles on an account set to lb) and time. The app guesses from the name and from how the lift
  was logged before; "Options" on the exercise changes it.
- Pick several exercises in one go: tapping ticks them, "Add" adds them in the order tapped.
- A number pad of the app's own on phones, because a web page cannot add a "Next" key to the
  system keyboard. Next goes from weight to reps to RPE (which can stay empty), then ticks the set, starts
  the rest and moves to the next open set. With a real keyboard, Enter does the same.
- The greyed numbers in an empty set follow the working set above it; the first set (and warm-ups and drop
  sets) offer last time's. Ticking accepts them in any box left empty.
- Each exercise compared with last time or the average of the last ten sessions, at the same number of
  working sets.
- Swipe a set to the left to remove it.
- A summary after "Finish" (workout number, time, total weight, best sets, records, muscles worked), also
  reachable from any workout in the history.
- Supersets: link an exercise with the one after it. The rest timer waits for
  the last exercise of the round.
- Records called as they happen: a heavier load, a better estimated 1RM, or
  more reps at a load done before, by the same rules StrongInsight uses.
- A plate calculator for barbell lifts and a warm-up ramp (bar, 40%, 60%, 80%)
  added ahead of the working sets in one tap.
- History, with edit (including the date and time) and delete.
- A page per exercise: bests, a trend line and every session it appears in.
- Routines: build one, or save a past workout as one, and start a session from
  it. A routine holds the exercises, set layout (with set types and supersets)
  and an optional folder, never the weights.
- A rest timer that starts when a set is ticked (length set under Profile).
- A bodyweight log, one entry per day, typed in or imported from Strong's
  measurements export (its second CSV). It travels with the hand-off, so
  StrongInsight counts pull ups and dips at your real weight.
- Works with no signal: the app opens from a copy on the device, a workout
  finished offline waits in an outbox and is sent when the connection returns.
- Installable: "Add to Home Screen" gives it an icon and a full-screen window.
  The Log tab and Profile show the steps for the device in hand (iPhone,
  Android or desktop), with a one-tap Install button where the browser offers one.
- One tap to StrongInsight: "Open in StrongInsight" opens it in a new tab with the
  whole history loaded. The same data can be downloaded as a CSV.
- Your data is yours: "Download all my data" gives one JSON file with
  everything in the account. Under Profile, a folded "Danger zone" holds the two
  irreversible actions, each behind a confirmation dialog that has to be typed
  into: "Delete all weigh-ins" empties only the bodyweight log (type "delete
  weigh-ins"), "Delete all my data" empties the account and keeps it (type "delete my
  data"), and "Delete account" removes the account and all of it (type your
  email address).
- A welcome pop-up on a first visit that explains the two apps and what happens
  to the data, and a demo: "Try the demo" opens a made-up eight weeks of
  training with no account and no database (it runs on the in-browser stand-in
  even when Supabase is configured). Exiting removes it.
- A privacy page (`#privacy`) that states what is stored and where. It is
  written from what the code does; keep it true when the code changes.

## Setting up the backend

1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql)
   in its SQL editor. It is safe to run again, and has to be run again whenever
   it changes (it creates what is missing and leaves existing rows alone).
2. Copy `.env.example` to `.env.local` and fill in the project URL and the
   publishable key. Both are public by design; row-level security protects the
   rows.
3. In Supabase, under Authentication, URL Configuration, set the Site URL to
   where StrongLog is served and add the same address (and
   `http://localhost:5174`) to the redirect URLs. The email-confirmation and
   password-reset links return there.
4. Optional: set `VITE_OPERATOR_NAME` and `VITE_OPERATOR_CONTACT` so the
   privacy page says who runs the site and how to reach them.

If creating a routine answers "Folders need the latest database schema", the
schema has not been run since folders were added: run it again.

Deleting an account calls `delete_account()`, a database function defined in
the schema. If "Delete account" answers that the function cannot be found, the
schema has not been run since that function was added.

Deploying: a static Vite build. Set the project's root directory to `logger`,
keep "include files outside the root directory" on (the build imports
`../src`), and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`.

### Rest notifications (optional)

"Rest over" on a locked phone. After running `schema.sql`:

1. In the Supabase dashboard, open Edge Functions and deploy a new function
   named exactly `rest-alert` with the contents of
   [`supabase/functions/rest-alert/index.ts`](supabase/functions/rest-alert/index.ts).
2. In that function's settings, switch **Verify JWT off** and save. Check it
   again after redeploying. (The function checks its own secret; see the file.)
3. In StrongLog, under Profile, "Turn on", then "Send a test" and lock the phone.

There are no keys to create: the function makes its own on the first call and
keeps them in `push_config`, which no signed-in user can read. On an iPhone this
needs iOS 16.4 and StrongLog opened from the Home Screen.

How it works: ticking a set writes one row to `rest_alerts` (when, and where the
device is reached). While any such row exists, a database job looks every five
seconds for rests about to end (it stops itself when there are none) and hands them to the function, which waits for the exact moment, takes the
row and sends. Skipping deletes the row and +15 moves it, so neither sends a stale
alert. If nothing arrives, look at the function's logs, then at
`select * from net._http_response order by created desc limit 5;`.

## Security

What protects an account's data, and where each piece lives:

- **Row-level security** (`supabase/schema.sql`): every table is "your own rows only". The key in
  the page is public by design and can do nothing without a signed-in user's token.
- **Size limits** (same file): a note, a workout or a routine cannot be made arbitrarily large, so
  one account cannot use up the project's storage.
- **A content security policy** (`../csp.ts`, written into the page at build time): the app may
  talk to itself and to the Supabase project it was built for, and to nothing else; a script that
  was not part of the build does not run. This is the second line of defence for the session, which
  like in every browser app lives in `localStorage`.
- **Response headers** (`vercel.json`): the app cannot be embedded in another site. Do not add
  `Cross-Origin-Opener-Policy` there: it would cut the link the hand-off to StrongInsight uses.
- **Sign-in links**: a link that carries a different account than the one signed in is ignored, and
  a sign-in by link always says which account it led to.
- **Passkeys** (`src/lib/webauthn.ts`, and the passkey calls in `src/backend/supabase.ts`): once
  signed in, a passkey can be added under Profile, and from then on "Sign in with a passkey" asks for
  Face ID, a fingerprint or the device PIN instead of the password. On top of the password, never
  instead of it. In Supabase, under Authentication -> Passkeys, the Relying Party ID must be the bare
  domain StrongLog is served from and the origin its full `https://` address. A passkey is bound to
  that domain: change it and every existing passkey stops working, and on `localhost` passkeys do
  not work while the ID names the deployed site.
- **Passwords**: eight characters or more when choosing one. Supabase has its own minimum
  (Authentication -> Sign In / Providers -> Email); set it to match, and switch on leaked-password
  protection if your plan offers it.

In the Supabase dashboard, under Authentication -> URL Configuration, the Site URL and the redirect
list should name the deployed StrongLog address and nothing broader: no wildcard, no other site.
Email links can only lead back to an address on that list.

## Offline, and what it does not cover

Three pieces, each small:

- `public/sw.js` caches this site's own page and hashed assets, so the app
  starts with no network. It never touches a request to another origin.
- The store keeps a copy of the last loaded state in IndexedDB and opens from it
  when the server cannot be reached.
- A finished workout that cannot be sent is written to an outbox in
  `localStorage` in the same tick as "Finish", and sent on the next `online`
  event, every 30 seconds while waiting, and at the next start.

That outbox is the only write that succeeds offline. Importing, deleting,
editing the profile, routines and bodyweight entries all report the failure
instead: showing them as saved when they were not would be worse than an error.

The rest timer beeps while the page is on screen. A locked phone is reached by
a notification, which needs a connection at the moment the set is ticked.

## The hand-off to StrongInsight

StrongLog opens StrongInsight at `#receive` in a new tab. StrongInsight announces
it is ready, StrongLog answers with the history as a CSV, and StrongInsight
imports it as if the file had been dropped on the page. The data goes from one
tab to the other with `postMessage`; no server is involved and StrongInsight
still makes no network call. The message shapes live in
`../src/handoff/protocol.ts`, which both apps import.

The two public deployments know each other's address out of the box
(`DEPLOYED_INSIGHT_URL` and `DEPLOYED_LOG_ORIGIN` in `../src/handoff/protocol.ts`):
StrongLog at `https://strong-logger.vercel.app` opens StrongInsight at
`https://strong-insight.vercel.app`. Another deployment uses one setting on each
side:

| App | Setting | Value |
|---|---|---|
| StrongLog | `VITE_INSIGHT_URL` | Address of StrongInsight's `app.html` (replaces the deployed one) |
| StrongInsight | `VITE_HANDOFF_ORIGINS` | Origin StrongLog is served from, comma-separated for several (added to the deployed one) |

StrongInsight ignores a hand-off unless it comes from the window that opened it
and from an origin on that list. In development the local servers
(`localhost:5173` and `localhost:5174`) find each other. If StrongInsight already
holds a history, it asks before replacing it.

## How it is put together

```
src/
  model.ts      WorkoutDoc: one workout is one document, weights in kg
  backend/      the Backend interface; Supabase over plain fetch; a local stand-in
  lib/          pure rules: the workout in progress, import conversion, the library
  state/        one provider holding the signed-in user's data
  views/        Auth, Logger, RestTimer, Routines, ExercisePicker, History, Exercises, Profile
  data/         catalogue.json, built by scripts/build-catalogue.mjs
```

There is no Supabase SDK: `backend/supabase.ts` speaks to the two HTTP APIs
directly and handles token refresh itself. The app has the same five runtime
dependencies as StrongInsight.

The exercise catalogue is derived from
[free-exercise-db](https://github.com/yuhonas/free-exercise-db), released into
the public domain under The Unlicense.
