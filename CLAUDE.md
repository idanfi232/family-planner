# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Family planner (Hebrew UI, `המערכת המשפחתית`): a React 19 + Vite SPA backed directly by Firebase Firestore. The only server code is one Vercel serverless function (`api/track-performance.js`, see below). Plain JavaScript/JSX (no TypeScript), styled with Tailwind CSS 3, icons from `lucide-react`.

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
- Access is by family membership, not an email list (the old `VITE_AUTHORIZED_EMAILS` is gone). Real protection is in `firestore.rules` (in this repo; publish it by pasting into Firebase console > Firestore > Rules).
- `.env.test` (gitignored) points at a separate test Firebase project; run it with `npm run dev:test`.
- `VITE_TELEGRAM_FAMILY_ID`: Telegram notifications are sent only while the active family has this id (so other families never post to the owner's chat).
- `VITE_ENABLE_LEGACY_IMPORT=1`: shows a one-time backup/import tool in Settings that copies the old root-level collections into the family (`utils/legacyImport.js`, `LegacyImport.jsx`). Remove once migration is finished.
- `npm run dev` proxies `/api` to the production URL (`vite.config.js`), so the track-performance function works locally without `vercel dev`.
- `VITE_TELEGRAM_BOT_TOKEN`, `VITE_TELEGRAM_CHAT_ID`: optional. When set, adding or editing a schedule event posts a message from the browser through the Telegram Bot API (`sendTelegramNotification` in `App.jsx`). Because of the `VITE_` prefix, the token ends up in the client bundle.

## Architecture

- **`src/App.jsx`** is the hub: auth (Google popup via `src/firebase.js`), the family-membership check, the tab bar (`schedule`, `todos`, `shopping`, `assets`, and `trips` unless the family setting `showTripsTab` is off), and the whole schedule feature (day/week/month views, filters, and every schedule write handler). It subscribes to the `templates`, `events` and `members` collections and passes `members` down to the other tabs.
- **Other tabs own their data.** `TaskTrackerTab` (`todos`), `ShoppingAndPantryTab` (`pantry_items`, `shopping_items`, `product_catalog`, `product_categories`), `PersonalAssetsTab` (`personal_assets`) and `TripsTab` (`trips`) each run their own `onSnapshot` listeners and write to Firestore directly. Firestore is the only data store (localStorage keeps only per-device settings and the last signed-in user/family for fast startup), and the UI updates through the snapshot listeners rather than through local state after a write.
- **Multi-family.** All data lives under `families/{familyId}/{collection}`; `App.jsx` builds `familyRef = doc(db, 'families', familyId)` and passes it to the tabs, which call `collection(familyRef, name)` / `doc(familyRef, name, id)`. `users/{uid}` is the profile (holds `familyId`); `families/{id}/memberships/{uid}` (role owner/member) is what the security rules check; `invites/{code}` maps an invite code to a family. `utils/families.js` has `createFamily`, `joinFamily` (invite code), `leaveFamily`; `FamilySetup.jsx` is the create/join screen shown to users without a family, `FamilyInfo.jsx` (in Settings) shows the invite code and the leave button. A family owner cannot leave while other members remain.
- **Document IDs are made on the client** with prefixes plus `Date.now()` (`tpl_`, `instance_`, `oneoff_`, `dup_`, `member_`, `todo_`, `lesson_`…) and written with `setDoc`, not `addDoc`. Each document also stores its own `id` field.

### Schedule data model (routine templates vs. event instances)

This is the part that needs several files to follow (`App.jsx` handlers, `TaskModal.jsx`, `utils/smartMerge.js`, `types/models.js`):
- `templates` holds recurring "routine" definitions keyed by `day_of_week` (0 = Sunday … 6 = Saturday). `events` holds concrete dated occurrences (`date: 'YYYY-MM-DD'`).
- An event with `type: 'routine'` points to its template through `template_id`; a one-off event has `template_id: null`. `is_modified: true` marks an instance edited on its own, which shields it from later template-wide edits.
- Deleting or moving a single routine instance does not remove its slot: it leaves an event with `status: 'cancelled'` (same `template_id`) on the original date, so `generateWeekSchedule` doesn't recreate it. All views filter out `status: 'cancelled'`. Template-wide edits copy only the whitelisted `ROUTINE_FIELDS` in `App.jsx`, never per-instance fields such as `is_completed` or `status`.
- Cancelling a single routine instance from `TaskModal` also stores `cancel_reason` (`CANCEL_REASONS` in `types/models.js`: `no_show` | `external` | `other`, default `external`, shown as `בוטל · <reason>` in `DayColumn`); restoring sets it back to `null`. One-time events are deleted outright, and a date move leaves a cancelled marker without a reason (legacy cancellations also have none).
- Creating a routine event writes a new template and its first instance in one `writeBatch`.
- `TaskModal` calls `onSave(task, editScope)` / `onDelete(task, editScope)`, where `editScope` is `'template'` ("update all future") or `'instance'`. Template scope rewrites the template and every unmodified instance with `date >= task.date`; delete with template scope removes the template and those future instances.
- When an event's date changes, `TaskModal` passes `_dateAction` (`'move'` or `'duplicate'`) and `_previousDate`. `handleSaveTask` strips these transient `_` fields before writing.
- `generateWeekSchedule` in `utils/smartMerge.js` fills a week from the templates without duplicating instances that already exist (it matches by `template_id`, or by the same time and title).
- `category` values come from `EVENT_CATEGORIES` in `types/models.js`. Pass stored values through `normalizeCategory`, which maps old ids (`wedding`, `birthday`) and unknown ids to `event`. The `school_schedule` category also carries a `schedule_lessons` array.
- Assignees: newer events can have several assignees (`assignees` array; `assignee` is the comma-joined legacy string). Use `getItemAssignees` / `matchesMember` from `src/utils/assignees.js` rather than reading `assignee` directly; `matchesMember` also matches events assigned to `משפחה` (everyone).

### Schedule search and holidays

- The filter panel has a free-text search (`searchText`, `searchCancelled`, `cancelReasonFilter` in `App.jsx`). When search text or "cancelled events" is active the main area shows a result list (`searchResults` memo, cap 200, newest first) instead of the day/week/month views: one-time events from every date, or, with the cancelled checkbox, cancelled events that have a `cancel_reason` (optionally one reason) with a "שחזר" button.
- Israeli holidays are not stored in Firestore. `utils/jewishHolidays.js` fetches Hebcal once per Gregorian year (memory Map + localStorage `il_holidays_v5_{year}`, 30-day TTL, failures not cached) and normalizes each item to `{date,title,kind:'chag'|'erev'|'chol',group,label}`; derived extras are Mimouna and the eve of the last day of Pesach/Hoshana Raba (Hebcal has no Mimouna or Erev Pesach Sheni). **Bump the cache prefix whenever the stored shape or classification changes.** `useJewishHolidays(dateStrs, enabled, needCatalog)` returns `{holidaysByDate, catalog}`; `visibleHolidaysFor` applies the per-device settings (`showHolidays`, `showCholHamoed`, `showHolidayEves`, `holidayGroups`: null = `DEFAULT_HOLIDAY_GROUPS`). They render as `HolidayBanner` (day view and under the week-day header) and amber pills in month cells that count toward the 4-row cap.

### Dates

Use the local-date helpers in `src/utils/dates.js` (`formatLocalDateStr`, `parseLocalDateStr`, `getTodayStr`, `getSundayOfWeek`) for `YYYY-MM-DD` strings. Weeks start on Sunday. Never use `toISOString()` or `new Date('YYYY-MM-DD')` for calendar dates: both work in UTC and can shift the day in Israel's time zone.

## UI conventions

- The app is RTL Hebrew (`<html lang="he" dir="rtl">`). UI strings and most code comments are in Hebrew; keep new UI text in Hebrew and check layouts in RTL (for example, the week-view scroll code in `App.jsx` works from `scrollLeft`/`right` offsets).
- The layout is mobile-first (the viewport disables zoom). Font is Heebo/Rubik (`tailwind.config.js`).
- Keep all hooks above the early `return`s for auth/loading in `App.jsx`. A hook placed after them caused React error #310 before (see git history).
- User feedback for schedule actions goes through `showToast` in `App.jsx` (rendered by `components/Toast.jsx`); deletes pass an `actionLabel`/`onAction` to offer "בטל" (undo), which restores the removed Firestore docs. Firestore writes don't reject while offline, so an offline banner covers that case.
- Schedule conflicts (same named assignee, overlapping times, within one day) come from `findConflicts` in `src/utils/conflicts.js` and are shown as an amber badge on the task card in `DayColumn`. Events assigned to `משפחה`, cancelled events and `school_schedule` are ignored.
- `PersonalAssetsTab` (פיננסי) has two tabs: monthly fixed expenses (all categories except `pension_savings`) and pension/gemel (`category: pension_savings`, with `pension_type`, `is_active`, investment track, no monthly cost or renewal date). Old pension records without `pension_type` get it guessed from title/provider in `getPensionType`.
- Family-wide settings live in `families/{id}/settings/general` (`showTimetableButton`, `showSchoolSchedulePanel`, `showTripsTab`) and reach components through `familySettings`; per-device settings (view, holidays, collapse cancelled…) are in localStorage via `utils/settings.js`.
- The main tab bar switches to 12px text and hides the icons on phones when the Trips tab is on (five tabs), and uses 13px with icons when it is off.
- Each family member gets a stable colour from `getPersonColor` (`src/utils/personColors.js`, based on member order by id); it is used for the assignee chips in `DayColumn` and the member filter. `NowNextStrip` shows the current and next event in the day view when the selected day is today.

### Finance: expenses and fund performance

- Monthly expenses carry `payment_method` (`credit` | `bank`) and a free-text `payment_source`; a filter sheet (owner, payment method, source) shows totals per method/source. Names sort Hebrew first, then other, then English last (`compareNames`); the expenses list defaults to sort by name.
- Pension/gemel/hishtalmut items store their investment tracks in `tracks: [{code, percent, name, use_custom_name}]`. `track_code` (first code) and `investment_track` (joined names) are kept for compatibility, and old records with only `track_code` are read through `getTracks`/`getFormTracks`. The edit form always shows at least one track block (name, track number, % of the whole fund, read-only automatic name, and the choice of which name the list shows).
- `api/track-performance.js` (Vercel function, public data.gov.il CKAN datasets `gemelnet` and `pensia-net`, no CORS so it needs the proxy) takes `code` (digits) and optional `type` (`gemel` | `pension`) and returns periods (ytd, 12 months, 3y, 5y: return, rank, gap from #1), `board` (all peers with the four returns, used by the ranking table), `trackName` and short `company`. Resources are resolved dynamically from the package metadata; responses are CDN-cached ~12h, so bump the `&v=N` query in `TrackPerformance.jsx` whenever the response shape changes.
- Peer group for ranking: gemel = classification + specialization + sub-specialization (age bracket) + target population; pension = classification + a track type derived from the track name (`pensionTrackType`; unofficial, the card says so). Rank = 1 + peers with a strictly higher value; only tracks that reported in the latest period count. The 12-month return is the compounded last 12 monthly yields.
- `TrackPerformance.jsx` has the module-level fetch cache, `FundRow`/`TrackLine` (list rows on fixed grid columns, one track = one row, several = a bordered nested block with the weighted return), `FundListLegend` (sortable headers), `PeriodChips` (list-wide period, kept in localStorage `family-planner-track-period`), `useFundMetrics` (data for sorting), `BlendedReturn` (weighted by the percents, assumes a constant split) and the details-card ranking table that ends at the user's own track.

- Monthly expenses can be paid in installments: `is_installments`, `installments_count`, `installments_total`, `installments_end_date` (separate from `end_date`, the policy end). Once the installments end date has passed, `applyInstallmentStatus` shows the expense as "שולם" with an empty monthly amount; this is derived at render only, and the stored amount is cleared the next time the expense is saved.

### Trips (טיולים)

- `TripsTab.jsx` (list + create/edit form) → `TripDetail.jsx` (one trip, sub-tabs תכנון / הוצאות / ציוד / קניות). Other files: `TripLogistics.jsx` (flights + car), `TripExpenses.jsx` (expense form, per-day lines, read-only settlement overview), `TripLists.jsx` (packing + trip shopping), `TripSheet.jsx` (shared bottom-sheet form shell), `utils/trips.js` (types, factories, day/hotel assignment, settlement math, `deleteTripCascade`).
- Data under `families/{id}/trips/{tripId}`: the trip doc holds `title, tripType ('abroad'|'domestic_overnight'|'domestic_day'), startDate, endDate, participants [{id,name,memberId?}], expenseParties [{id,name,memberId?}], hotels[], flights[], cars[], dayNotes{date:text}, dayRates{date:{CUR:rateToIls}}`; subcollections `activities`, `expenses`, `packing`, `shopping` hold one document per item (so two people editing at once don't overwrite each other). Ids are `p_<memberId>` for family members and `p_ext_<time>` for free names. The trips rules block in `firestore.rules` lists those four subcollections; add any new one there and to `TRIP_SUBCOLLECTIONS` so deleting a trip removes it. `useTripCollection` (`utils/tripData.js`) subscribes to a subcollection.
- Day-to-hotel assignment is computed at render (`assignDaysToHotels`), never stored: a day belongs to the hotel with `checkIn <= day < checkOut` (a transition day goes to the new hotel), the departure day to the hotel whose `checkOut` is that day, otherwise it is "ימים ללא מלון משויך".
- Flights are one booking per document in `flights[]`: `{id, outbound: leg, inbound: leg|null, bookingRef, link, notes}` with a leg = `{airline, flightNumber, from, to, depDate, depTime, arrDate, arrTime}`. Older single-leg entries (`direction`) are converted on read by `normalizeFlights`. Cars are rentals only and, like hotels, there can be several (`cars[]`, each with an `id`); a trip saved with the old single `car{}` is read as one car by `getCars` and migrated to `cars[]` on the next car save. `getDayLogistics` shows each leg's departure (with landing time) on its departure day, the landing on the arrival day when it differs, and the car pickup/return, inside the day blocks.
- Expense parties (`getParties` = `trip.expenseParties`, defined by the user in the trip form, never filled in automatically) are who pays and settles, usually families, and are chosen separately from the trip participants. Expenses are stored with `amount`, `currency`, `paidBy`, `splitBetween`, `shared` (false = personal) and exactly one link: `dayDate` (+ `activityId`), `hotelId`, `flightId` or `carId`; they are added only from inside an opened day (the day view), activity form, hotel form, flight form or car form (`ExpensesBlock`), via `expenseInScope` / `scopeLink`; the main planning page shows no expenses. Personal (`shared === false`) expenses are excluded from balances/settlement and shown in their own section of the expenses tab.
- Planning tab: a pill row under the sub-tabs switches between the overview and a single-day view (`viewDay` in `TripDetail`, with previous/next day and that day's expenses). A day block is not clickable; the full day view opens only from the pill row. Each day block has a "הוצאות" button next to "הוסף פעילות" that opens a popup (`daySheet`) with that day's expenses and the add button (both in the overview and the day view). Logistics strips in the day blocks are purple; each hotel card has its own colour (`HOTEL_COLORS`, by order in `trip.hotels`), and purple is reserved for flights/cars. Expenses can be added from the form of a new (unsaved) activity/hotel/flight/car because the item id exists up front; closing such a form without saving deletes the expenses added meanwhile (`closeNewItem`). Edit forms don't autofocus a field (only forms for new items do). Packing and trip shopping share the aligned table layout (`TableRow`, `CheckCell`): clicking a row opens its edit form. An activity can be pushed to the family schedule (`activityToScheduleEvent` writes a one-time `events` doc `trip_event_<activityId>`, stored as `scheduleEventId` on the activity and kept in sync on save/delete).
- Exchange rates are per day, not per expense: `trip.dayRates[date][currency]`, shown and overridable in the expense form (the saved/fetched rate fills an editable box; an override is saved to that day) and fetched live by `fetchRateToIls`: Frankfurter (`https://api.frankfurter.dev/v2/rate/{CUR}/ILS?date=`, no key, CORS open), then the jsDelivr currency-api as a fallback, each with a 7s timeout; future dates use the latest rate. `resolveExpense` picks the rate: the exact day, else a legacy stored `rateToIls`, else the nearest day with a rate, else it is flagged `missingRate` and excluded from totals. A new foreign-currency expense fetches and stores the day's rate when that day has none.
- Trip shopping items (`assignedTo` party, `price`, `currency`, `isBought`, `boughtDate`) that are bought, priced and assigned count as expenses paid by the assignee and split between all parties (`shoppingAsExpenses`, shown read-only in the expenses overview). The packing list has a quantity and an owner (`assignedTo`, shared or one participant) per item.
- All settlement math (`computeBalances`, `computeSettlements`) runs in whole agorot, with the equal-split remainder given to the first parties so the sum is exact.

### Timetable (מערכת שעות)

- The header button opens `TimetableModal.jsx` (replaced the old "מבט מהיר" / `QuickScheduleModal`). It is independent of the `school_schedule` event category, which still exists and is planned to be removed later.
- Data (all under `families/{id}/`): `timetables/{memberId}` = `{activeDays (0=Sunday..5=Friday), timeSlots: [{id,startTime,endTime,label}], lessons: {"<day>_<slotId>": {subject,teacher,notes}}}`; `timetable_overrides/{memberId}_{YYYY-MM-DD}` = `{memberId,dateStr,isDayOff,dayOffReason,slotOverrides: {slotId: {status:'modified'|'cancelled', subject?,teacher?,notes?}}}` (one date, not a whole week; the doc is deleted when it has no day-off and no slot overrides); `settings/general` = family-wide settings (`showTimetableButton`, shown through `familySettings` in `App.jsx`; the per-device settings stay in localStorage). The three collections must be in the `firestore.rules` list.
- `utils/timetable.js` `resolveDay` merges the permanent timetable with a date's override (cancelled keeps the base lesson text, modified fields replace it, notes row = non-empty notes of non-cancelled lessons). Overrides for a week are loaded with a document-id range query (`documentId() >=/<=`) so no composite index is needed. `TimetableSetupModal.jsx` edits the permanent timetable; orphaned override entries for deleted slots are ignored, not cleaned up.
