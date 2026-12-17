# Technical Specification: Two-Stage AI Trip Planner & Route Stop Finder

Revised 2026-12-16 against the current code and Google's Gemini API docs. Changes from the first draft are listed in section 9.

**Status (2026-12-17): the free route is built and deployed.** Stage 1 (`discover`), around-the-hotel and along-the-route modes, ages, the new activity fields and "record as expense" are implemented (`api/trip-planner.js`, `TripPlanner.jsx`, `utils/tripPlanner.js`). Stage 2 (`details` with Google Search grounding, sections 3 and 5.3 `details`, 6.4 "after details") is **not built**: the project has no billing, and the search returns 429. In its place, "בדוק שעות ומחירים" opens a Google search and the activity gets a Google Maps link. If billing is enabled later, build Stage 2 as written here, starting with phase 0.

## 1. Overview

An AI planning assistant inside the **טיולים** tab. It suggests attractions around the stay hotel, or along the way on transit days, and adds the chosen ones to a trip day.

Two stages:
1. **`discover`**: one cheap call, no web search. Returns 4–6 ideas with short description, duration, rough price and hours, and a rough detour on transit days. Everything here is model knowledge and is labelled **הערכה**.
2. **`details`**: only on tapping **בדוק שעות ומחירים**, for one attraction and one date, with Grounding with Google Search. Returns current hours, prices, highlights and sources.

Adding an attraction never creates an expense. An expense is created only through **רשום כהוצאה בפועל**.

## 2. Gemini: constraints that shape the design

Source: ai.google.dev pricing, deprecations, google-search, structured-output and terms pages, read 2026-12-16. Re-check before building.

| Fact | Effect |
|---|---|
| `gemini-2.5-flash` was shut down on 2026-12-01 (requests are rerouted to `gemini-3.5-flash-lite`). `gemini-2.5-flash-lite` is limited to projects that used it before. | Use `gemini-3.5-flash-lite` for both stages. Keep the model names in env vars (`GEMINI_DISCOVER_MODEL`, `GEMINI_DETAILS_MODEL`); `gemini-3.8-flash` is the upgrade if quality is poor (its price doubles on 2027-01-01). |
| Grounding with Google Search is **not available on the free tier** for Gemini 3+. | The key must belong to a project with billing enabled. |
| Paid tier: 5,000 search queries a month free, then $14 per 1,000. One call may run several queries. | Family use should stay inside the free allowance. Tokens are billed: $0.30 / $2.50 per 1M in/out for 3.5 Flash-Lite. |
| Apps serving users in the EEA, Switzerland or the UK may use only paid services. | Another reason for billing: the app is used while travelling in Europe. |
| Free-tier content is used to improve Google products; paid content is not. | Use paid. Still send no names (section 4.3). |
| Grounded results and Search Suggestions may not be cached or stored (narrow exceptions, e.g. the user's own chat history). | **No `localStorage` cache and no grounded data in Firestore** (section 3). |
| Search Suggestions must be shown with grounded results, without other content mixed into them. | Render the block returned by the API under the details, in an isolated container. |

## 3. What may be saved

- **Stage 2 (grounded)**: kept in React state only, while the planner is open. Re-opening a card in the same session does not call again; a new session does. Show it with its sources and Search Suggestions.
- **Stage 1 (not grounded)**: may be saved on the activity, marked as an estimate.
- **Typed by the user**: after checking the official site the user can enter the real price and hours in the activity form. These replace the estimate.

This replaces the first draft's `localStorage` cache and "save the verified hours and prices" behaviour.

## 4. Data model

Activities live in `families/{familyId}/trips/{tripId}/activities/{activityId}` with a `date` field. There is no `days` collection. No change to `firestore.rules` is needed.

### 4.1 Participants
`trip.participants[]` is `{id, name, memberId?, familyId}`. Add one optional field, `age` (integer at the time of the trip). An age under 18 means child; empty means adult. No `type` field. The planner shows the composition and links to the trip form so wrong or missing ages can be fixed. Each family edits only its own participants, as today.

### 4.2 New optional activity fields
```json
{
  "openingHours": "09:00–18:00",
  "highlights": ["מסלול צמרות", "אומגה מעל האגם"],
  "duration": "2–3 שעות",
  "estimate": { "amount": 59, "currency": "EUR", "familyIds": ["fam_1"], "source": "ai" },
  "routeStop": { "detourMinutes": 10 }
}
```
- `estimate.source` is `ai` (shown with הערכה) or `user`.
- `familyIds` records whom the total covers.
- Use the existing `link` field for the website; no `officialUrl`. Do not save a model-written URL.
- No `actualExpenseId`. Expenses already carry `activityId`, so "was it paid" is derived from the loaded expenses. A stored id would go stale on delete and would not fit personal expenses, which only their own family can read.

### 4.3 Who is counted
Default: the current user's family. Chips let the user add other families. The request carries only counts and ages, hotel names and cities, dates and existing activity titles. No participant or family names, booking references or notes.

## 5. Backend: `api/trip-planner.js` (POST)

### 5.1 Access control (required)
Without this, anyone who finds the URL can spend money on the key.
- The client sends `Authorization: Bearer <Firebase ID token>` plus `familyId`.
- The function reads `families/{familyId}` through the Firestore REST API with that token. The existing rules allow this only for members, so no Admin SDK or service account is needed.
- `familyId` must also appear in the server env var `AI_ALLOWED_FAMILY_IDS`, because anyone with a Google account can create a family.
- Guests on shared trips do not get the planner.
- Set a low daily quota and a budget alert on the Google project. A budget alert only notifies; the quota is what stops calls.

### 5.2 Request
```json
{
  "familyId": "…",
  "mode": "discover",
  "searchType": "around_stay",
  "context": {
    "tripType": "abroad",
    "date": "2027-07-25",
    "origin": { "name": "…", "place": "Warsaw" },
    "destination": { "name": "…", "place": "Krakow" },
    "people": { "adults": 2, "childAges": [9] },
    "existingActivities": ["סיור בעיר העתיקה"],
    "exclude": []
  },
  "userPrompt": "פארק חבלים בדרך",
  "stopType": "any",
  "attraction": { "name": "…", "place": "…" }
}
```
- `searchType`: `around_stay` | `along_route`. `stopType`: `any` | `short_break` | `half_day` | `food_picnic`. `attraction` only in `details`.
- `place` comes from the hotel's `destination`, falling back to `address`.
- The server computes the weekday from `date` without UTC conversion.
- Validate types, cap string and list lengths, and limit `userPrompt` to 300 characters.
- No conversation history. Each search stands alone; "עוד רעיונות" passes the shown names in `exclude`.

### 5.3 Responses
`discover`:
```json
{ "suggestions": [ {
  "id": "s1", "name": "שם בעברית (Original name)", "description": "…",
  "category": "nature|museum|adventure|city|food|indoor",
  "duration": "2–3 שעות", "openingHours": "",
  "estimate": { "amount": 59, "currency": "EUR" },
  "detourMinutes": 10, "positionHint": "…"
} ] }
```
`details`:
```json
{
  "details": {
    "openingHours": "…", "closedOnDate": false,
    "pricing": { "adult": "€22", "child": "€15", "total": 59, "currency": "EUR" },
    "highlights": ["…"], "note": "…"
  },
  "sources": [ { "title": "…", "url": "…" } ],
  "searchSuggestionsHtml": "…"
}
```
- `amount` / `total` may be `null` when unknown. The prompt must forbid guessing and must say when hours for that date are not yet published.
- `currency` must be in `CURRENCIES` (`src/utils/trips.js`); otherwise drop the amount.
- `sources` come from the API's grounding metadata, not from the model text.
- Errors: `401` / `403` access, `400` input, `429` quota, `502` model failure or invalid JSON, each with a Hebrew message.

### 5.4 Implementation notes
- `@google/genai` with JSON-schema structured output. Hebrew for all text.
- Structured output together with Google Search is a preview feature. Prove it first (phase 0).
- The docs now use `client.interactions.create`. Set `store: false` so requests are not kept as interaction history (confirm in phase 0).
- `export const config = { maxDuration: 60 }`; the client also times out.
- `GEMINI_API_KEY` has no `VITE_` prefix. Do not log request bodies or the token.

## 6. UI (RTL, Hebrew, mobile first)

### 6.1 Entry points
- **✨ תכנן עם AI** on each `DayBlock` (תכנון sub-tab), in the row with "הוסף פעילות". The block appears both in the overview and in the day page.
- On route days the label is **🚗 עצירות בדרך**.
- Hidden for guests and for families not enabled (client flag `VITE_AI_PLANNER_FAMILY_ID`; the server still enforces).

### 6.2 Default mode and end points
Computed from `assignDaysToHotels`, all editable:

| Day | Default |
|---|---|
| Hotel differs from the previous day's hotel | route: previous hotel → today's hotel |
| Flight arrives that day and there is a hotel | route: arrival airport → hotel |
| Flight departs that day (return) | route: hotel → departure airport |
| Otherwise, with a hotel | around the hotel |
| No hotel, or `domestic_day` | around a place the user types |

### 6.3 Planner sheet
- Built on `TripSheet` (it already registers the back button).
- Context line: date, hotel or מוצא ← יעד, composition ("2 מבוגרים, ילד/ה בגיל 9").
- Toggle **באזור** / **בדרך**; stop-type chips in route mode; quick chips ("יום גשום", "פארק מים", "עם ילדים") and free text.

### 6.4 Cards
- Before details: name, category, duration, description, estimate marked הערכה, detour and position in route mode.
- **🔍 בדוק שעות ומחירים** (spinner, disabled while loading), **+ הוסף ליום**.
- After details: hours (with a clear warning if closed that date), adult / child / total, highlights, source links, Search Suggestions, "מומלץ לאמת באתר הרשמי לפני רכישה".
- In route mode: **בדוק במפות** opens Google Maps directions with the attraction as a waypoint. The model's detour minutes are a guess; this shows the real route.
- **+ הוסף ליום** writes an activity from the **Stage 1** data (section 3) and shows "נוסף". Time stays empty.

### 6.5 Activity row and expense
- Badges for `openingHours` and `estimate` (with הערכה when `source` is `ai`).
- The activity form gets editable fields for hours, estimated amount and currency; editing the amount sets `source: "user"`.
- **רשום כהוצאה בפועל** opens the existing `ExpenseForm` through `scopeLink(trip, {kind:'activity', …})`, pre-filled with title, amount, currency, and `splitBetween` = `estimate.familyIds` with `splitMode: "members"`. The user confirms or changes before saving. `paidBy` is the current family, as for every expense.
- The button is replaced by "נרשמה הוצאה" when a visible expense has this `activityId`.
- Estimates never enter totals or settlement.

## 7. Implementation plan

Each phase ends with `npm run lint` and `npm run build`.

**Phase 0 – setup and proof (no app code)**
1. Google AI Studio project with billing, API key, daily quota, budget alert.
2. Throwaway script: grounded call with a JSON schema on `gemini-3.5-flash-lite` for 3 real attractions. Check: Hebrew quality, correct prices against the official sites, sources and Search Suggestions present, `store: false` accepted, latency.
3. Decide the models. If grounded JSON fails, ask for JSON in the prompt and validate on the server.

**Phase 1 – backend**
- `api/trip-planner.js`: access check, validation, both modes, error mapping.
- Add `@google/genai`. Vercel env: `GEMINI_API_KEY`, `AI_ALLOWED_FAMILY_IDS`, model names, Firebase project id and web API key for the REST check.
- `vite.config.js`: `/api` currently proxies to production, so a new function cannot be tried locally. Allow overriding the target (preview deployment), or use `vercel dev`.

**Phase 2 – data and activity UI (works without AI)**
- `age` in the trip form's participants.
- New activity fields, badges, form inputs, "רשום כהוצאה בפועל" (`TripDetail.jsx`, `TripExpenses.jsx`, `utils/trips.js`).

**Phase 3 – planner, around-hotel mode**
- `utils/tripPlanner.js` (request building, default context, API client).
- `components/TripPlanner.jsx` (sheet and cards), entry button in `DayBlock`.

**Phase 4 – route mode**
- Defaults table in 6.2, editable end points, stop types, maps link.

**Phase 5 – finish**
- Section in `CLAUDE.md` (endpoint, env vars, the no-storing rule).
- Run the checklist on a phone.

## 8. Verification checklist

- [ ] The key and `@google/genai` are absent from `dist/`.
- [ ] No token, a non-member, a guest and a family not on the list all get 401/403.
- [ ] `discover` sends no search tool.
- [ ] `details` runs only on tap, once per card per session.
- [ ] Nothing from `details` appears in Firestore or `localStorage`.
- [ ] Search Suggestions and sources show with every grounded result.
- [ ] No names or notes in the request body.
- [ ] Each row of the table in 6.2 gives the expected default.
- [ ] Adding to a day creates no expense; the expense form pre-fills correctly and the total is unchanged until saved.
- [ ] Old trips and activities without the new fields render as before.
- [ ] Offline, timeout and quota errors show a Hebrew message and the sheet stays usable.
- [ ] Back button closes the sheet; RTL layout holds at phone width.

## 9. Changes from the first draft

- Activity path corrected (no `days` collection); hotel field is `destination`, not `location`.
- Participants have no `type`; only `age` is added.
- Model updated from the shut-down `gemini-2.5-flash`.
- Free tier cannot do Stage 2; billing required.
- Removed caching and saving of grounded results (terms).
- Added access control, input limits, data minimisation and error handling.
- Removed `officialUrl`, `actualExpenseId` and conversation history.
- Added flight-day route defaults, maps check, supported-currency rule and the plan.
