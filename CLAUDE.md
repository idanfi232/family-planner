# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Family planner (Hebrew UI, `המערכת המשפחתית`): a React 19 + Vite SPA backed directly by Firebase Firestore, with no server of its own. Plain JavaScript/JSX (no TypeScript), styled with Tailwind CSS 3, icons from `lucide-react`.

## Commands

```bash
npm install
npm run dev       # Vite dev server
npm run build     # production build to dist/
npm run preview   # serve the built dist/
npm run lint      # oxlint (config: .oxlintrc.json; react + oxc plugins, rules-of-hooks is an error)
```

There is no test suite or test runner.

## Configuration

All config comes from `VITE_*` env vars in `.env` (gitignored), read through `import.meta.env`:
- `VITE_FIREBASE_*`: Firebase web config (`src/firebase.js`)
- `VITE_AUTHORIZED_EMAILS`: comma-separated allowlist. Google sign-in works for anyone, but `App.jsx` shows data and subscribes to Firestore only when the signed-in email is on this list. This is a client-side gate only; real protection has to come from Firestore security rules (they are not in this repo).
- `VITE_TELEGRAM_BOT_TOKEN`, `VITE_TELEGRAM_CHAT_ID`: optional. When set, adding or editing a schedule event posts a message from the browser through the Telegram Bot API (`sendTelegramNotification` in `App.jsx`). Because of the `VITE_` prefix, the token ends up in the client bundle.

## Architecture

- **`src/App.jsx`** is the hub: auth (Google popup via `src/firebase.js`), the allowlist check, the tab bar (`schedule`, `todos`, `shopping`, `assets`), and the whole schedule feature (day/week/month views, filters, and every schedule write handler). It subscribes to the `templates`, `events` and `members` collections and passes `members` down to the other tabs.
- **Other tabs own their data.** `TaskTrackerTab` (`todos`), `ShoppingAndPantryTab` (`pantry_items`, `shopping_items`, `product_catalog`, `product_categories`) and `PersonalAssetsTab` (`personal_assets`) each run their own `onSnapshot` listeners and write to Firestore directly. Nothing is stored in localStorage; Firestore is the only state store, and the UI updates through the snapshot listeners rather than through local state after a write.
- **Document IDs are made on the client** with prefixes plus `Date.now()` (`tpl_`, `instance_`, `oneoff_`, `dup_`, `member_`, `todo_`, `lesson_`…) and written with `setDoc`, not `addDoc`. Each document also stores its own `id` field.

### Schedule data model (routine templates vs. event instances)

This is the part that needs several files to follow (`App.jsx` handlers, `TaskModal.jsx`, `utils/smartMerge.js`, `types/models.js`):
- `templates` holds recurring "routine" definitions keyed by `day_of_week` (0 = Sunday … 6 = Saturday). `events` holds concrete dated occurrences (`date: 'YYYY-MM-DD'`).
- An event with `type: 'routine'` points to its template through `template_id`; a one-off event has `template_id: null`. `is_modified: true` marks an instance edited on its own, which shields it from later template-wide edits.
- Deleting or moving a single routine instance does not remove its slot: it leaves an event with `status: 'cancelled'` (same `template_id`) on the original date, so `generateWeekSchedule` doesn't recreate it. All views filter out `status: 'cancelled'` (`QuickScheduleModal` shows them in its cancelled section). Template-wide edits copy only the whitelisted `ROUTINE_FIELDS` in `App.jsx`, never per-instance fields such as `is_completed` or `status`.
- Creating a routine event writes a new template and its first instance in one `writeBatch`.
- `TaskModal` calls `onSave(task, editScope)` / `onDelete(task, editScope)`, where `editScope` is `'template'` ("update all future") or `'instance'`. Template scope rewrites the template and every unmodified instance with `date >= task.date`; delete with template scope removes the template and those future instances.
- When an event's date changes, `TaskModal` passes `_dateAction` (`'move'` or `'duplicate'`) and `_previousDate`. `handleSaveTask` strips these transient `_` fields before writing.
- `generateWeekSchedule` in `utils/smartMerge.js` fills a week from the templates without duplicating instances that already exist (it matches by `template_id`, or by the same time and title).
- `category` values come from `EVENT_CATEGORIES` in `types/models.js`. Pass stored values through `normalizeCategory`, which maps old ids (`wedding`, `birthday`) and unknown ids to `event`. The `school_schedule` category also carries a `schedule_lessons` array.
- Assignees: newer events can have several assignees (`assignees` array; `assignee` is the comma-joined legacy string). Use `getItemAssignees` / `matchesMember` from `src/utils/assignees.js` rather than reading `assignee` directly; `matchesMember` also matches events assigned to `משפחה` (everyone).

### Dates

Use the local-date helpers in `src/utils/dates.js` (`formatLocalDateStr`, `parseLocalDateStr`, `getTodayStr`, `getSundayOfWeek`) for `YYYY-MM-DD` strings. Weeks start on Sunday. Never use `toISOString()` or `new Date('YYYY-MM-DD')` for calendar dates: both work in UTC and can shift the day in Israel's time zone.

## UI conventions

- The app is RTL Hebrew (`<html lang="he" dir="rtl">`). UI strings and most code comments are in Hebrew; keep new UI text in Hebrew and check layouts in RTL (for example, the week-view scroll code in `App.jsx` works from `scrollLeft`/`right` offsets).
- The layout is mobile-first (the viewport disables zoom). Font is Heebo/Rubik (`tailwind.config.js`).
- Keep all hooks above the early `return`s for auth/loading in `App.jsx`. A hook placed after them caused React error #310 before (see git history).
- User feedback for schedule actions goes through `showToast` in `App.jsx` (rendered by `components/Toast.jsx`); deletes pass an `actionLabel`/`onAction` to offer "בטל" (undo), which restores the removed Firestore docs. Firestore writes don't reject while offline, so an offline banner covers that case.
- Schedule conflicts (same named assignee, overlapping times, within one day) come from `findConflicts` in `src/utils/conflicts.js` and are shown as an amber badge on the task card in `DayColumn`. Events assigned to `משפחה`, cancelled events and `school_schedule` are ignored.
- `PersonalAssetsTab` (פיננסי) has two tabs: monthly fixed expenses (all categories except `pension_savings`) and pension/gemel (`category: pension_savings`, with `pension_type`, `is_active`, investment track, no monthly cost or renewal date). Old pension records without `pension_type` get it guessed from title/provider in `getPensionType`.
- Each family member gets a stable colour from `getPersonColor` (`src/utils/personColors.js`, based on member order by id); it is used for the assignee chips in `DayColumn` and the member filter. `NowNextStrip` shows the current and next event in the day view when the selected day is today.
