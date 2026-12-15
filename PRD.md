# Gym Log — product requirements

What the app does and how we know each feature works. For how each feature looks to the user, see the README; for why things were decided, see `CLAUDE.md`. When a feature changes, update its section here in the same commit.

## Product

A personal calisthenics workout tracker for one person, used from the iPhone Home Screen at the gym (bar, dip bars, rings, bands; weights logged in kg). No account and no server: all data lives in the browser's local storage on the device, and the app works offline.

**Principles:** quick to use between sets with one hand; never lose a logged workout; say plainly when something can't be done instead of failing silently.

---

## 1. Logging a workout

**Behaviour:** Start an empty workout or start one from a plan, add exercises from the library or your own, and log sets of weight + reps (or seconds for timed exercises). Weight is *added* weight: 0 is bodyweight, negative is assisted (e.g. a band).

**Acceptance criteria**
- Starting a workout shows a top bar that stays in view: ‹ Back, the name (tap to edit the name and date), "N of M sets" with a progress line, and Finish.
- Exercises can be added, reordered (↑/↓) and removed (asks first). Sets can be added (copying the last set) and removed from the end.
- Each exercise shows last time's sets and the note you wrote for it in your most recent workout; a newly added exercise is pre-filled from last time.
- Finishing saves the workout to History. Discard / ‹ Back saves nothing.

**Edge cases**
- ‹ Back with nothing ticked leaves straight away; with anything ticked it asks first.
- Finishing with unticked sets asks: save them as done, leave them out (disabled if none are ticked), or go back.
- Number fields accept decimals and commas while typing.
- A workout in progress survives closing and reopening the app.

## 2. Ticking sets, folding and jumping to the next set

**Behaviour:** Each set has a large tick. Finished exercises fold to one line; single-set warm-ups and stretches are one-line rows with their own tick. After a tick, the next set to do is scrolled into view.

**Acceptance criteria**
- The tick is at least 64×48 px with nothing destructive beside it.
- An exercise with every set ticked folds to one line (sets summarised, 🏆 if a personal best); tapping it reopens it, and only one folded item is open at a time.
- After ticking a set (by hand or by a hold reaching its end), the next set is brought into view if it isn't fully visible: the next exercise in the superset/circuit, round again to the first, then the exercises below.

**Edge cases**
- Unticking never scrolls; nothing scrolls when no set is left below (a skipped set further up isn't jumped back to).
- Ramp-up sets stay full cards (they may need adjusting).
- Anything that reorders exercises closes the reopened item.

## 3. Rest timer

**Behaviour:** Ticking a set starts a countdown (per-exercise rest, default 90 s) shown above the tabs, with −15 / +15 / Skip, and beeps at the end. Under it, the bar names the next set, e.g. "Next: Pull-up set 2, 10 reps".

**Acceptance criteria**
- "Next" is the first set still to do, in workout order, with its weight and reps or seconds (and "each side"); it updates as sets are ticked or edited during the rest.
- No "Next" line once every set is ticked.
- The timer survives a reload and keeps counting from the real time.
- Unticking the set that started it stops it.
- Beep volume is set in Settings with a Test beep button.

**Edge cases**
- Reopened more than 5 s after it ended: cleared quietly, no late beep.
- iPhone audio is "ambient" so music keeps playing; if the phone paused the app's audio, the beep is dropped unless audio restarts within 1 s (never played late on the next tap).
- Safari on iPhone can't vibrate; the beep is silent with the side switch on silent.
- A set skipped further up is named as next (the scroll after a tick doesn't go back to it).
- A long exercise name is cut with "…" so the line stays on one row on a 320 px screen.

## 4. Supersets and circuits

**Behaviour:** "+ Link as superset" between two exercises groups them (A1, A2…); a third makes it a circuit.

**Acceptance criteria**
- Ticking a set in a group doesn't start the rest; ticking the last exercise of the group does ("Rest after round").
- "Superset · tap to unlink" removes the link and the labels.

**Edge cases**
- Only the last exercise of a group has a rest field.

## 5. Hold timer

**Behaviour:** Timed sets have ▶: a 5 s get-ready countdown, one beep, the target seconds, three beeps; reaching the target ticks the set and starts the rest.

**Acceptance criteria**
- Stop early records the whole seconds actually held; Cancel during get-ready records nothing.
- While a hold runs, exercises and sets can't be moved, removed or swapped.

**Edge cases**
- A running hold survives a reload and a backup/restore.
- Done sets have no ▶; rep-based exercises have none.

## 6. Easier / Harder variations

**Behaviour:** Exercises with a movement tag offer the closest variation one difficulty step down or up that your equipment allows.

**Acceptance criteria**
- In a live workout only the sets still to do move to the new exercise; ticked sets stay with the original, and the plan doesn't change.
- When editing a plan or a past workout, every set moves.
- Easier then Harder returns to the exercise you started with. Reps are kept, weight is cleared.

**Edge cases**
- A variation already in the workout is still offered; landing on the exercise linked right next to it merges the two.
- Not offered during a hold, or when every set is ticked.

## 7. Each side

**Behaviour:** One-leg, one-arm and side-to-side library exercises say their reps or hold time are for each side.

**Acceptance criteria**
- The editor shows "Reps are for each side." / "Hold for this long on each side." and sets read "each side".
- The generator counts both sides when fitting a session into its time limit.

**Edge cases**
- Two-legged exercises such as the Nordic curl don't count as each side; custom exercises can't be marked.

## 8. Keeping the screen on

**Behaviour:** While a workout is running, the screen doesn't dim or lock (iOS 18.4+ in Home Screen apps).

**Acceptance criteria**
- The lock is held on every tab from starting (or reopening the app during) a workout until it is finished or discarded.
- After the phone drops it (leaving the app), it is requested again on return and on the next tap.

**Edge cases**
- Refused (e.g. Low Power Mode) or unsupported: the workout shows "The screen may lock: …" — never a silent failure.

## 9. Plans

**Behaviour:** Build workouts in advance (exercises with target sets, reps, weights), start them with one tap, and save any past workout as a plan.

**Acceptance criteria**
- Starting a plan copies it into a new workout with every set unticked; the plan itself is unchanged.
- A plan can repeat on chosen weekdays (one plan per weekday).
- Deleting a plan removes it from upcoming days; past days keep its name, marked "(deleted plan)".

**Edge cases**
- The plan list and generator are hidden while a workout runs.

## 10. Calendar, scheduling and "Next up"

**Behaviour:** History opens with a month calendar: trained days filled, planned days dashed, missed days red, deload weeks shaded; this week, this month and the weekly streak above it. Tap a day to see its workouts or to plan, skip or swap it.

**Acceptance criteria**
- The Workout tab shows "Today: <plan>" with Start on a planned day, and ✓ Completed once done.
- On a rest day, or once today's done, it shows "Next up" (the next planned day within 7 days) with "Start now"; finishing it early moves it to today and takes it off its own day.
- Once a day passes, its planned workout is kept ("pinned") even if the repeat changes later; a past planned day without a workout is marked missed.

**Edge cases**
- Pinning runs on start and when the app returns from the background; the first run covers the last 7 days.
- A day is never both scheduled and listed as a deleted plan's.
- Month boundaries, DST changes and midnight are handled in local time.

## 11. History and progress

**Behaviour:** Every finished workout is kept with all its sets. Each exercise shows its best set, a progress chart and every past session that included it.

**Acceptance criteria**
- Past workouts can be edited, deleted (asks first), repeated, or saved as a plan.
- The chart shows top weight, most reps / longest hold, or total reps/time per workout; tap or drag to read a workout.
- A 🏆 marks a ticked set that beats the previous best.
- "This week" counts only this week's workouts; the streak counts weeks in a row with at least one workout.

**Edge cases**
- A year of history stays fast.
- Deload workouts are tagged in History.

## 12. Exercise library and custom exercises

**Behaviour:** About 100 calisthenics exercises and 28 gym lifts (barbell, dumbbells, kettlebell, cables, machines) tagged with category, muscles, movement pattern, difficulty (1–6) and equipment, searchable by name or muscle; plus your own exercises.

**Acceptance criteria**
- Custom exercises can be created (also from the workout's picker), edited and deleted, measured in reps or seconds, and tagged so the generator can use them.
- Equipment: Pull-up bar, Rings, Dip bars, Bands, Barbell & rack, Dumbbells, Bench, Cable machine, Weight machines, Kettlebell. An exercise needs any one of its listed items; bench presses and the hip thrust also need the bench.
- A gym lift is an exercise that needs only gym equipment (yours too). Its difficulty step says how demanding the lift is: 1 machines and cables, 2 dumbbells and kettlebells, 3 secondary free-weight lifts, 4 the main barbell lifts. Its weight column reads "kg" (the whole weight), not "+kg".

**Edge cases**
- An exercise used in a workout, plan or swap trail can't be deleted.
- Long and emoji names fit on a 320 px screen.
- v24 adds the movements *Side shoulders* and *Calves* (taggable on your own exercises) and the *Accessories* section; older data needs no conversion.
- Data from before v23 had one "Weights / kettlebell" option: it becomes all six gym items, for your equipment and your own exercises.

## 13. Skill paths

**Behaviour:** 13 goals shown as ladders of library exercises, each named after its final step, with your place on each from your history.

**Acceptance criteria**
- The current step is the hardest one done; the next step is reached at 12 reps or the step's hold time (60 s basics, 10–15 s levers and planches).
- Tapping a step shows its history and chart.

**Edge cases**
- A step logged only at 0 counts as attempted, not reached.

## 14. Weekly programme generator

**Behaviour:** Pick 2–4 training days, the training type (Calisthenics, Gym or Mixed), 45 or 60 minutes, full or minimal style, your level and equipment; it builds a week of plans offline. Preview, swap exercises, regenerate a day, then save.

**Acceptance criteria**
- Each session runs warm-up → (strength days) skill → main work → (60 minutes) accessories → core → stretches, with section headings.
- Undulating week: Strength (4×5), Muscle (3×10 supersets), Endurance (circuits); 4 days = upper/lower.
- About 14 hard sets per muscle group per week (10–20 allowed); rests 150 / 90 / 60 s; effort targets shown.
- Sessions fit the time limit, counting both sides of one-side exercises; when trimming, sets go 4 → 3 before exercises are dropped. An exercise is dropped from the muscle group with the most sets that week (the other days included; ties: the last in the session), so with 3 days × 45 minutes every group keeps about 9–13 sets (it was 6 for hips).
- Full-body strength days put a chest press (bench press, push-up family) before an overhead press: with 3 days that day fits one push, and a chest press trains the chest and the front shoulders while an overhead press barely trains the chest. Chest went from 6 to 10 hard sets a week (9 with 45 minutes); overhead pressing from 10 to 6, the front shoulders still getting every chest press set.
- When groups tie for the most sets that week, a pull is dropped first: a tight 45-minute strength day keeps its legs and loses its pull (user's choice; an advanced one-arm push-up takes twice as long). No generated session is without legs (non-upper days) or a push (non-lower days).
- Core: one exercise on strength days and in 45-minute sessions (so 3 days × 45 minutes is 9 core sets a week instead of 15), otherwise a pair mixing reps and a hold.
- Accessories (60-minute sessions only; user's choice): one side-shoulder and one calf exercise on full-body days (side shoulders on upper days, calves on lower days), 3×12 as a superset with 60 s rest, chosen for the training type like the main work. They are the first thing dropped when a session would run over (after stretches are cut to one), so 3 days × 60 minutes gives about 9 sets a week each (calisthenics calves 6–9, as single-leg calf raises take twice as long). Biceps, triceps and rear shoulders get no accessories: pulls and pushes train them (16 sets a week). Curls, triceps and face-pull exercises are in the library for your own plans.
- Only the chosen equipment is used, with no duplicate exercises in a session. "Prefer rings" uses a ring version only when it is as close to your level as anything else.
- Minimal style: A (vertical pull + push, squat/lunge) and B (horizontal pull + push, hinge), 3×10, about 25–35 minutes.
- Saving replaces the previous generated plans only; your own plans stay.
- Training type decides the main work (and the skill block): Calisthenics uses only bodyweight exercises, even with gym equipment ticked; Gym uses only gym lifts and has no skill block; Mixed picks the best fit for each movement from both. Warm-ups, core and stretches are bodyweight for all three. Swaps (⇄) stay within the training type.
- Gym lifts are chosen by the same level rules, capped at the main barbell lifts (step 4): strength days aim for the big barbell lifts, endurance days lighter ones; an advanced lifter gets the barbell lifts, not harder ones.
- Gym lifts start with no weight; in the workout each shows "Pick a weight you could lift for these reps with about 2 to spare." until a weight is entered.

**Edge cases**
- Every combination of days × length × level × equipment × style passes the rules above (unit-tested), and Gym weeks for several gym set-ups (full gym, dumbbells and bench, barbell with bench and cables, machines and cables, dumbbells and kettlebell).
- No band (calisthenics) or no dumbbells/cable (gym): no side-shoulder accessory; no dumbbells or kettlebell (gym): no calf accessory.
- Gym with too little equipment for a movement leaves that movement out (e.g. no bench: no bench presses); with nothing for the session it says no exercises match.
- Equipment changed after plans exist doesn't break existing plans.

## 15. Levels, starting test, progression and deloads

**Behaviour:** Difficulty per movement comes from your history (last 8 weeks), else the starting test, else the level setting. Generated plans progress automatically and deload every 5th week.

**Acceptance criteria**
- Starting test: 6–11 reps = the exercise's own difficulty, 12–19 one above, 20+ two above, 1–5 one below, 0 two below; skipped exercises fall back to the level.
- Finishing a generated plan with every target hit adds +1 rep (+5 s, +2 s for skills) up to the day type's ceiling, then +2.5 kg if weighted, else the next harder variation; a "Next time" card lists the changes.
- Accessories start at 12 reps on every day type and add a rep up to 20, then weight (gym) or the harder variation (Calf Raise → Single-leg Calf Raise).
- Gym lifts: after every workout of a generated plan the plan keeps the heaviest weight you lifted (even if you missed reps: then no rep is added). They progress only by weight, never to another exercise; with no weight logged they stay as they are.
- Bodyweight exercises and gym lifts never turn into each other (progression and Easier/Harder), and gym lifts don't set your bodyweight level from history.
- Deload weeks start with about half the sets and an easier effort target, don't trigger progression, and are shaded on the calendar.

**Edge cases**
- Your own plans, warm-ups and ramp-ups never progress.
- 40 rounds of perfect workouts progress sensibly without errors.

## 16. Settings, backup and recovery

**Behaviour:** Choose kg or lb, beep volume, and export/import all data as a JSON file.

**Acceptance criteria**
- Imports are checked in full (every field and reference); a damaged file is refused with a message saying what's wrong and the current data is untouched.
- The Workout tab reminds you to back up when you have workouts and haven't backed up for 7+ days (or ever).
- If anything crashes, the recovery screen offers Download your data, Try again and Reset the app (asks first) instead of a blank page.

**Edge cases**
- Saved data is validated on every start, and older data versions are migrated step by step.
- kg ↔ lb round trips: weights first logged in lb may shift by 0.1 lb (accepted limitation).

## 17. Offline and install

**Behaviour:** After the first visit the app opens without signal; updates download in the background and apply on the next open.

**Acceptance criteria**
- Everything the app needs is in the offline cache; the Home Screen icon shows correctly on iPhone.
- Tapping the current tab scrolls to the top.
- Text on the accent colour passes 4.5:1 contrast in light and dark mode, and every control has an accessible name.
