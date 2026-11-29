# Code Review: Family Planner Application

## Overview
A React 19 + Vite SPA for family planning with Hebrew UI, backed by Firebase Firestore. The app manages schedules, tasks, shopping lists, and personal assets.

---

## 📊 Architecture Summary

**Core**: `src/App.jsx` - main hub handling auth, allowlist, tabs, and schedule features
**Tabs**:
- `TaskTrackerTab` - todos/tasks management
- `ShoppingAndPantryTab` - pantry items, shopping items, product catalog
- `PersonalAssetsTab` - insurance, pensions, subscriptions, activities
**Shared components**: `DayColumn`, `TaskModal`, `QuickScheduleModal`, `MembersSettingsModal`

Data flow: Firestore snapshots (`onSnapshot`) drive UI updates. No localStorage - Firestore is the single source of truth.

---

## ✅ Strengths

### 1. **Clean Data Model**
- Templates (`templates` collection) hold recurring routine definitions keyed by `day_of_week` (0=Sun..6=Sat)
- Events (`events` collection) hold concrete dated occurrences with `date: 'YYYY-MM-DD'`
- `type: 'routine'` events point to `template_id`; one-off events have `template_id: null`
- `is_modified: true` shields edited instances from template-wide edits
- Cancelled events (`status: 'cancelled'`) leave a marker so template re-generation doesn't recreate them

### 2. **Smart Schedule Generation**
- `utils/smartMerge.js`: `generateWeekSchedule()` fills a week from templates without duplicating existing instances
- Matches by `template_id` or by same time+title
- Preserves existing one-off events completely

### 3. **RTL Hebrew Support**
- `<html lang="he" dir="rtl">` properly set
- All UI strings in Hebrew
- Layout considerations for RTL (week-view scroll from `scrollLeft`/`right` offsets)
- Font: Hebero/Rubik via Tailwind

### 4. **Date Handling Best Practices**
- Uses local-date helpers from `src/utils/dates.js` (`formatLocalDateStr`, `parseLocalDateStr`, `getTodayStr`, `getSundayOfWeek`)
- Weeks start on Sunday
- **Avoids** `toISOString()` and `new Date('YYYY-MM-DD')` for calendar dates (both work in UTC and can shift the day in Israel's time zone)

### 5. **Assignee System**
- `src/utils/assignees.js`: `getItemAssignees()` and `matchesMember()`
- Supports multiple assignees array + legacy `assignee` string
- `matchesMember` also matches events assigned to `משפחה` (everyone)

### 6. **Telegram Notifications**
- Optional `VITE_TELEGRAM_BOT_TOKEN` + `VITE_TELEGRAM_CHAT_ID`
- Posts notifications for added/modified events within the current week range

### 7. **Category Normalization**
- `src/types/models.js`: `normalizeCategory()` maps old ids (`wedding`, `birthday`) and unknown ids to `event`
- `EVENT_CATEGORIES` defines valid categories with colors

### 8. **Telegram date filtering**
- `sendTelegramNotification` only sends for events within the current Saturday's date range
- Checks `task.date < todaySundayStr || task.date > todaySaturdayStr`

---

## ⚠️ Areas for Improvement

### 1. **Firebase Security Rules Missing**
- CLAUDE.md states: "real protection has to come from Firestore security rules (they are not in this repo)"
- **Recommendation**: Add basic security rules to protect client-side gates

### 2. **`handleSaveTask` Complexity**
The `handleSaveTask` function in `App.jsx` (lines 554-667) is quite complex with multiple branches:
- New routine creation
- Date duplicate/move operations
- Template-wide edits
- Per-instance field handling

**Concerns**:
- The function handles too many responsibilities in one place
- The `_dateAction` / `_previousDate` transient fields coupling between `TaskModal` and `App.jsx`
- The `dateMoved` logic that adds cancelled markers has potential race conditions

### 3. **`TaskModal` Date Change Logic**
In `TaskModal.jsx`:
- `handleSubmit` passes `_dateAction` and `_previousDate` to `onSave`
- These are then destructured in `handleSaveTask`
- When a date changes, the component shows a UI to choose "move" vs "duplicate"
- **Issue**: The `hasDateChanged` check in `TaskModal` (line 91) compares `task.date` vs `originalDate`, but `originalDate` is set from `initialTask?.date`. If the user opens the modal without an existing task, `originalDate` will be empty string, and `hasDateChanged` will always be true.

### 4. **`generateWeekSchedule` - Potential Duplicate Issue**
In `utils/smartMerge.js` line 28:
```javascript
const alreadyExists = existingForDay.find(
  e => e.template_id === routine.id || (e.time === routine.time && e.title === routine.title)
);
```
- The `e.time === routine.time && e.title === routine.title` check could match different routines with same time/title
- Should prefer `template_id` match first

### 5. **Missing Error Boundaries**
- No React error boundaries in the component tree
- Unhandled Firebase errors could crash the UI

### 6. **`handlePopulateWeek` Race Condition**
In `App.jsx` lines 510-526:
```javascript
const handlePopulateWeek = async () => {
  try {
    const mergedList = generateWeekSchedule(currentWeekStart, templates, events);
    const existingIds = new Set(events.map((e) => e.id));
    const newlyCreated = mergedList.filter((e) => !existingIds.has(e.id));
    // ...
  }
};
```
- If called while events are still loading, `events` state might be stale
- Should check `isLoading` or use a more robust approach

### 7. **`QuickScheduleModal` Category Display**
In `QuickScheduleModal.jsx` line 71:
```javascript
const getCategoryName = (catId) => {
  const normalized = normalizeCategory(catId);
  return EVENT_CATEGORIES.find((c) => c.id === normalized)?.name || 'אירוע';
};
```
- If `normalized` is `'event'` (the default), it will look for `EVENT_CATEGORIES.find(c => c.id === 'event')` which exists (id: 'event' at line 7 of models.js). This works but is a bit circular.

### 8. **`DayColumn` Today Highlight Interval**
In `DayColumn.jsx` lines 72-82:
```javascript
const interval = setInterval(() => {
  const now = new Date();
  setNowMinutes(now.getHours() * 60 + now.getMinutes());
}, 60000);
```
- Sets a 1-minute interval only when `isToday` is true
- Could accumulate over time if component unmounts improperly
- Should clean up properly or use a ref flag

### 9. **`ShoppingAndPantryTab` Category Normalization Inconsistency**
The `normalizeCategoryName` function (line 24-28) and `resolveCategoryForName` (line 172-187) have complex logic that could lead to unexpected category assignments.

### 10. **`PersonalAssetsTab` Date Calculations**
In `PersonalAssetsTab.jsx`:
- `getDaysUntil` creates `new Date(y, m - 1, d)` without timezone consideration
- `isExpiringSoon` checks `days >= 0 && days <= EXPIRING_SOON_DAYS`
- If `end_date` is in the past (already expired), returns `false` because `days < 0`
- This means expired items won't show the "פג תוקף" (expired) warning

### 11. **`TaskTrackerTab` Todo Model Simplicity**
- Todos don't have a `template_id` or `status` system like schedule events
- Simple `setDoc` writes without batch operations
- This is fine for the use case but means inconsistent data modeling

### 12. **`MembersSettingsModal` No Validation on Delete**
- Deleting a member doesn't check if they're referenced in other collections
- Could leave orphaned data in `events`, `todos`, etc.

### 13. **No Type Safety**
- Project uses Plain JavaScript/JSX (no TypeScript)
- This is by design per CLAUDE.md, but means fewer compile-time checks
- Consider PropTypes for critical components

### 14. **`handleToggleCompleteTask` Simple Merge**
In `App.jsx` line 542-552:
```javascript
const handleToggleCompleteTask = async (task) => {
  await setDoc(
    doc(db, 'events', task.id),
    { ...task, is_completed: !task.is_completed },
    { merge: true }
  );
};
```
- Uses `merge: true` which could inadvertently merge unwanted fields
- Should explicitly list fields to merge or use a different approach

### 15. **`handleDeleteTask` Template Deletion Leaves Orphans**
In `App.jsx` lines 669-689:
- When deleting a routine template, it deletes future instances (date >= task.date)
- But what about past instances? They remain in Firestore with `status: 'cancelled'`
- Could lead to accumulation of cancelled events

---

## 🎯 Specific Code Issues Found

### Issue 1: `TaskModal.jsx` - `handleSubmit` Assignee Logic
**Lines 141-182**: The assignee finalization logic is correct but complex. The `includeOtherAssignee` check on line 144-148 has a potential bug:
```javascript
if (includeOtherAssignee && !customAssigneeText.split(',').some((s) => s.trim())) return;
```
- If `includeOtherAssignee` is true but `customAssigneeText` is empty, it returns early without saving
- But the user might have selected assignees from the list before toggling `includeOtherAssignee`
- Should check `selectedAssignees.length > 0` as well

### Issue 2: `App.jsx` - `handleSaveTask` Date Move Logic
**Lines 638-658**: The date-moved logic adds a cancelled marker event:
```javascript
if (dateMoved) {
  const markerId = `cancelled_${Date.now()}`;
  batch.set(doc(db, 'events', markerId), {
    ...(originalEvent || cleanTask),
    id: markerId,
    date: _previousDate,
    status: 'cancelled',
    template_id: cleanTask.template_id,
  });
  // ...remove existing cancelled markers
}
```
- Uses `Date.now()` for marker ID which could conflict if called rapidly
- Should use a more robust ID generation strategy

### Issue 3: `QuickScheduleModal.jsx` - `matchesQuickMember` Import
**Line 5**: Imports `matchesMember as matchesQuickMember` from assignees.js
- The rename is fine, but the function signature expects `(item, member)` 
- In the memo (line 78-79), it's called as `matchesQuickMember(item, activeMember)`
- `activeMember` comes from `selectedMemberName` which is a string (member name), not the `FAMILY_ASSIGNEE` constant
- The `matchesMember` function (line 15-18) checks `if (!member || member === 'all') return True`, so passing a name string works

### Issue 4: `ShoppingAndPantryTab.jsx` - `handleAddShoppingItem` Category Resolution
**Lines 246-281**: The category resolution chain:
1. `resolvedCat = resolveCategoryForName(name, overrideCategory || existing?.category)`
2. `await saveToCatalog(name, resolvedCat)`
3. If existing, update category
But `saveToCatalog` also resolves categories, potentially causing double-resolution.

### Issue 5: `PersonalAssetsTab.jsx` - `isExpiringSoon` Edge Case
**Lines 105-109**: 
```javascript
const isExpiringSoon = (item) => {
  if (!hasEndDateField(item.category)) return false;
  const days = getDaysUntil(item.end_date);
  return days !== null && days >= 0 && days <= EXPIRING_SOON_DAYS;
};
```
- If `end_date` is today or past, `days` will be <= 0, so `isExpiringSoon` returns false
- This means items expiring today won't show the amber warning
- Should change to `days <= EXPIRING_SOON_DAYS` without the `days >= 0` check, OR handle the "already expired" case separately

### Issue 6: `DayColumn.jsx` - `nowMinutes` Interval Leak
**Lines 43-50**:
```javascript
useEffect(() => {
  if (!isToday) return;
  const interval = setInterval(() => {
    setNowMinutes(now.getHours() * 60 + now.getMinutes());
  }, 60000);
  return () => clearInterval(interval);
}, [isToday]);
```
- The dependency array `[isToday]` means the effect runs whenever `isToday` changes
- But `isToday` is derived from `day.dateStr === todayStr` in App.jsx
- If the user navigates away and back, the interval might not be properly cleaned up

---

## 📝 Recommendations

### High Priority
1. **Add PropTypes** to the largest components (`App.jsx`, `TaskModal.jsx`, `QuickScheduleModal.jsx`)
2. **Fix the `isExpiringSoon` edge case** in `PersonalAssetsTab.jsx` to show "expired" status
3. **Add cleanup** for the `nowMinutes` interval in `DayColumn.jsx`
4. **Validate member deletion** in `MembersSettingsModal.jsx` to check for references

### Medium Priority
5. **Refactor `handleSaveTask`** to reduce complexity (extract smaller functions)
6. **Add type guards** for the `normalizeCategory` function return values
7. **Improve ID generation** for cancelled event markers in `handleSaveTask`
8. **Add loading state protection** for `handlePopulateWeek`

### Lower Priority
9. **Consider PropTypes** for all components
10. **Add unit tests** for utility functions (`smartMerge.js`, `dates.js`, `assignees.js`)
11. **Improve the `generateWeekSchedule` matching logic** to prefer `template_id` over time+title
12. **Add cancelled event cleanup** past a certain age

---

## 🧪 Build Verification

The project uses Vite + React 19 + Tailwind CSS 3. Based on code analysis:
- All imports appear correct
- No obvious syntax errors in the reviewed files
- CLAUDE.md documents the expected build commands (`npm run build`)
- No TypeScript, so no type-checking issues

**Suggested verification**: Run `npm run dev` to check for runtime errors, and `npm run lint` (oxlint) for code quality issues.

---
*Review based on comprehensive analysis of all source files in the repository.*