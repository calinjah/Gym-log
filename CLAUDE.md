# Gym Log — notes for Claude

Personal calisthenics workout tracker: Vite + React 19 + TypeScript (strict), data in `localStorage` (key `gym-data`), offline PWA, deployed to GitHub Pages (https://calinjah.github.io/Gym-log/). The user trains calisthenics (bar, dip bars, rings, bands), logs in kg, and uses the app from the iPhone Home Screen. The README lists the features.

## How the user wants us to work

- Simple beats complex; no fallbacks; one way to do things; clarity over compatibility; fail fast (throw) when preconditions aren't met; single responsibility; surgical changes; fix root causes; let TypeScript catch errors.
- **Detective method for bugs:** state the theory, collect evidence (reproduce it, minimal targeted logging), and only fix once the evidence proves it.
- Every fix or feature gets a test that fails before the change and passes after (check by temporarily reverting).
- Big changes or product decisions: present options with a recommendation and ask first. Be honest about limits and about anything not verified on a real iPhone.
- Explain results to the user in plain language (they are not a developer).

## Workflow

- Repo `calinjah/Gym-log` (renamed from My-Project; a new session may need it attached with `add_repo`, cloned to `/home/user/gym-log`).
- Develop on `claude/gym-workout-tracker-app-3xzvs0`; push to that branch **and** `main` (`git push origin claude/gym-workout-tracker-app-3xzvs0:main`). `main` runs "Test and deploy" (lint, typecheck, unit, e2e, then Pages). Check the run succeeded (GitHub MCP `actions_list`, owner `calinjah`, repo `Gym-log`) before saying something is live.
- Before pushing: `npm run lint`, `npx tsc -b`, `npm test`, `npx playwright test` (and `npx tsc -p tsconfig.e2e.json --noEmit` for e2e changes).
- "This repository moved" on push is harmless.
- With every feature change, update `PRD.md` (behaviour, acceptance criteria, edge cases) and the README's Implementation Status (Completed / In Progress / Remaining) in the same commit.
- Commit messages: explain the why; end with the attribution lines from the session's system reminder.

## Gotchas we've hit

- **No Prettier config:** running Prettier rewrites whole files (double quotes, short lines). Match the house style by hand.
- Playwright wipes `test-results/` every run: save screenshots to the scratchpad.
- e2e uses `page.clock.install` (time still flows; `runFor` jumps). A jump past a deadline also jumps `Date.now()` for code measuring elapsed time: fast-forward to just before, let it end in real time.
- The seeded test RNG (`seed * 16807 % 2^31-1`) gives near-identical first values for small consecutive seeds: spread seeds out (e.g. `i * 104_729 + 17`) when a test needs variety.
- An unused import fails `tsc -b`, which is part of the build the e2e web server runs: e2e then fails to start.
- This environment can't fetch `*.github.io` (proxy 403): verify deploys via the Actions run.
- Fixture `test` in `e2e/helpers.ts` fails on page errors; tests needing to observe crashes use `@playwright/test` directly.
- `openApp` stores test data from `/icon.svg` (same origin, no app running), then opens `/`. Storing it from the app page let the app's own pending save overwrite it (`e2e/helpers.spec.ts` guards this).
- CI runs on `ubuntu-24.04`, not `ubuntu-latest`: Playwright 1.56.1 can't install Chromium on Ubuntu 26.04 (the deploy failed at "playwright install" before any test ran). Unpin only together with a Playwright upgrade that supports it.
- In a live workout an exercise folds to one line (`.entry-row.done`) once all its sets are ticked, and a single-set Warm-up/Stretch entry is a row (`.entry-row`), not an `.entry` card: a test that needs the card to stay open adds a second set, or taps the row to reopen it.
- If e2e can't launch Chromium ("Executable doesn't exist"), the sandbox's browser is for a newer Playwright than `package.json` pins: `npm i --no-save @playwright/test@<version of /opt/node-tools/node_modules/playwright>` (don't commit it).

## Data model

- `src/types.ts` `Data` is versioned (currently **24**). To change it: bump the version, add a step in `parseData` (`src/store.ts`), update `src/validate.ts` (full check of every field and reference), `src/test/fixtures.ts`, `e2e/helpers.ts` `appData`, the version assertions in tests, and add a migration test.
- `validateData` runs on import **and** on every app start; `RecoveryScreen` (error boundary) offers download/try again/reset if anything crashes.

## Decisions (and why)

- **iPhone audio:** `navigator.audioSession.type = 'ambient'` so Spotify keeps playing; beeps never queue on paused audio — resume first, drop the beep if it can't restart within 1 s (otherwise it played late on the next tap). Safari on iPhone has no vibration.
- Only **generated** plans (`dayType !== null`) auto-progress and deload; the user's own plans never change.
- Generator: daily undulating periodisation; ~14 hard sets per muscle group per week (research: 10–20); time limit is a cap, trimmed evenly (sets 4→3 before dropping exercises); rests 150/90/60 s; effort targets (reps in reserve); deload every 5th programme week (half the sets); ramp-up set on strength days; warm-ups and stretches chosen from the session's movements.
- **Minimal style:** A (vertical pull + push, squat/lunge) and B (horizontal pull + push, hinge). Plans repeat weekly, so with 3 days it's A, B, A every week (no week-to-week alternation).
- **Prefer rings:** restrict to ring exercises only when one is as close to the target level as anything available.
- Levels: history (last 8 weeks, or since the starting test if newer) → starting test → level setting. Starting test: 6–11 reps = the exercise's own difficulty, 12–19 +1, 20+ +2, 1–5 −1, 0 −2.
- Skill paths are named after their final step (derived, never typed). Next step at 12 reps, or a per-step hold time (`HOLD_TARGETS`: 60 s basics, 10–15 s levers and planches, from coaching guides; user chose this over a flat 20 s); a step logged only at 0 is attempted, not reached (user decision).
- **Past days are pinned:** repeats only compute today onwards; `pinPastDays` (on start and when the app returns from the background) saves each passed day's repeating plan into `schedule`, tracked by `pinnedThrough` (null = never: the last 7 days). A past planned day with no workout logged is `missed` (red ring). Deleting a plan (e.g. regenerating a programme) moves its past days to `pastPlanNames` (day → name, shown as "(deleted plan)"); upcoming days just lose it. A day is never in both `schedule` and `pastPlanNames`.
- **Next up / early workouts** (user chose this): with no plan today, or today's done, the Workout tab offers the next planned day's plan (within 7 days). Finishing that plan early (any Start button, dated today) skips its own day in `schedule` and, if today had no plan, puts it on today (`moveEarlyWorkout`, after `finishWorkout`). Doing a different plan, or today's own, leaves the calendar alone.
- **Difficulty is 1–6** (`MAX_LEVEL`); only Typewriter Pull-up is 6, so pulls step Explosive (4) → Archer (5) → Typewriter (6) (user: Archer is easier than Typewriter). The pull-up skill path runs Pull-up → Explosive → Archer → Typewriter.
- **Easier/Harder** work in a live workout (sets still to do) and when editing a plan or past workout (all sets). They don't skip exercises already in the workout (that hid Archer after a Repeat); landing on the exercise linked right next to it merges the two.
- **Each side:** `countsEachSide` (a list in `library.ts`, library exercises only; custom exercises can't be marked without a data change) adds "each side" to sets and a note in the editor, and session timing counts both sides (`setSeconds`). User trains 60 min and chose honest timing: 60-minute programmes are unchanged apart from the estimate (~4 min longer); 45-minute ones lose volume. The whole session is checked against the limit after the warm-up, ramp-up, accessories and stretches are chosen: over it, fewer stretches (down to 1), then accessories, then main exercises.
- **Fair cuts and accessories** (user chose these after asking how balanced the weeks are): main exercises are dropped from the group with the most sets that week (`generateDay` gets `otherDays`; ties drop the last), and 45-minute sessions have one core exercise (`FULL_CORE_MINUTES`): 3 days × 45 min went from hips 6 to 9–13 per group. 60-minute sessions add accessories (`ACCESSORY_FOR`): side shoulders and calves only, 3×12 (user chose these over rotating five small muscles, which gave ~3 sets each); progression ceiling 20 reps. I wrongly first promised ~6 sets per muscle from a rotation: measure (a throwaway vitest printing weekly sets per group) before quoting numbers.
- **Live workout layout** (user approved a mock-up): a top bar that stays in view (name, sets done, progress line, Finish; the name and date fields open from it); finished exercises fold to one line; single-set warm-ups and stretches are one-line rows with their own tick (ramp-up sets stay full cards: they may need adjusting); one folded item at a time can be reopened (`opened`, by position, so anything that reorders exercises closes it). The tick is 64×48 with nothing destructive beside it: "− Remove set" removes the last set only (user accepted losing mid-list removal) and asks first if that set is ticked. No elapsed time in the bar: it would be wrong when the workout's date is changed. A "‹" Back button (user request) on the left discards the workout: straight away if nothing is ticked, otherwise it asks like Discard.
- **Jump to the next set** (user asked for the biggest-difference improvement): ticking a set, by hand or by a hold reaching its end, scrolls the next set to do into the middle of the space between the top bar and the bottom bars, only if it isn't fully visible already (`nextSet` in `sets.ts`: rest of the superset/circuit, round again, then exercises below; never back up to a skipped set). Unticking never scrolls. Rows carry `data-set="entry-set"` for this.
- **Up next in the rest bar** (user request): a second line "Next: <exercise> set N, <formatSet>" from `upNext` (`sets.ts`: first unticked set in workout order; `upNextLabel` in `App`). A rest starts only after a whole round of a group, so this matches where `nextSet` scrolls unless a set further up was skipped (then the bar names the skipped one). Ellipsis for long names on 320 px.
- **Screen stays on during a workout** (user request): `useWakeLock` (`src/wakeLock.ts`, called in `App` so it holds on every tab) keeps a screen wake lock while `data.active` exists. Works in iPhone Home Screen apps from iOS 18.4 (WebKit bug 254545). The phone drops it whenever the app is hidden and may refuse it (WebKit bug 255363: refused after returning from the background), so it is requested again on `visibilitychange` and on every tap until it holds. Verified on the user's iPhone (the first try ran the cached old version: after a deploy, reopen the app twice). A refusal or a browser without it shows "The screen may lock: …" under the workout bar (no silent failure). e2e fakes `navigator.wakeLock` (`e2e/wake-lock.spec.ts`).
- **Training type** (user chose Calisthenics / Gym / Mixed, weights learnt from the first workout, and the six-item gym equipment list): `trainingType` is generator-screen state like `style`, not stored. A *gym lift* (`isLoaded`) needs only gym equipment; its level is how demanding the lift is (1 machines … 4 main barbell lifts, `HEAVIEST_LIFT`), and `distance` caps targets at 4 so an advanced lifter still gets barbell lifts. Gym lifts never turn into bodyweight exercises (or back) by progression or Easier/Harder, don't count in `historyLevels`, and their plan keeps the heaviest weight lifted (`keepLiftedWeight`). Bench presses and the hip thrust need a bench too (`NEEDS_BENCH`, library only, like `countsEachSide`).
- **Chest press first on full-body strength days** (user reported a 3-day Monday with no chest; user chose it for all three types after asking the science: chest presses train the front shoulders, overhead presses barely the chest). Ties in the fair cuts drop a pull first, so tight 45-minute strength days keep legs (user's choice over avoiding one-side chest exercises). Reordering the list to get this instead knocked hips and calves out elsewhere: compare weekly minimums across all settings before and after any change to `MAIN` or the cut rules.
- Light-mode accent is `#0369a1` so white text on it passes 4.5:1 contrast (`e2e/accessibility.spec.ts` checks both colour schemes).
- **Sections:** each entry has `section` (`warmup`, `skill`, `rampUp`, `core`, `stretch`, or null for the main work), set by the generator; `notes` is only what the user typed. The editor shows a heading wherever the section changes ("Main" for null) in any workout that has at least one section; the user's own plans have none. Until v22 the label was stored as the note, so typing a note took the exercise out of its section (user chose the data change over a display-only fix).

## Known limitations (not fixed, by decision)

- Weights first logged in lb shift by 0.1 lb after a kg round trip (would need storing kg internally). The user logs in kg.
- Equipment is "any of": an exercise can't require two items (e.g. band-assisted pull-up on rings assumes a band).
- Negative reps/rest are accepted if pasted (iPhone number pad has no minus).

## Ideas offered, not built

They are the **Remaining** list in the README's Implementation Status. Add new ones there.

## Daily check

A scheduled task ("Gym-log daily app check", weekdays 09:55 Europe/London) runs a baseline plus 2–3 new exploratory areas, fixes quick low-risk bugs, and reports major ones for a decision. Areas already covered: odd numeric inputs; damaged backup imports; a year of history (performance); kg↔lb round trips; DST and midnight; accessibility names (now a permanent test); generator combinations (equipment × level × length × style × days); calendar month boundaries 2024–2032 across time zones; long and emoji names on a 320px screen; the starting test; the hold timer (with swaps, ticks, reloads); skill paths; auto-progression over 40 rounds of perfect workouts on generated plans; backups carrying a running hold timer; supersets and circuits with the rest timer (tick order, unticking, unlinking); deload weeks (half sets, no progression, calendar); History edit/repeat/save as plan/delete; custom exercises (delete guard, swaps); plans during a workout (generator and plan list hidden); weekday scheduling and pinning; offline cache contents (the SVG-only Home Screen icon shows correctly on the user's iPhone: no PNG needed); personal bests, progress chart edge cases and History counts (streak, this week/month); equipment changed after plans exist. Pick new areas next.
