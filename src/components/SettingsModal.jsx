import React from 'react';
import { X, RotateCcw, Users, ChevronLeft, ChevronDown } from 'lucide-react';
import { DEFAULT_HOLIDAY_GROUPS, isHolidayGroupSelected } from '../utils/jewishHolidays';
import { DEFAULT_SETTINGS } from '../utils/settings';
import FamilyInfo from './FamilyInfo';
import LegacyImport from './LegacyImport';
import { useBackHandler } from '../utils/backStack';

const LEGACY_IMPORT_ENABLED = import.meta.env.VITE_ENABLE_LEGACY_IMPORT === '1';

const TAB_OPTIONS = [
  { id: 'schedule', name: 'לו"ז' },
  { id: 'todos', name: 'משימות' },
  { id: 'shopping', name: 'קניות ומלאי' },
  { id: 'assets', name: 'פיננסי' },
];

const VIEW_OPTIONS = [
  { id: 'day', name: 'יום' },
  { id: 'week', name: 'שבוע' },
  { id: 'month', name: 'חודש' },
];

const selectClass =
  'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none';

function Row({ label, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <div className="text-sm font-bold text-slate-800">{label}</div>
        {hint && <div className="text-[11px] text-slate-500">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function OptionSelect({ value, options, onChange }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.name}</option>
      ))}
    </select>
  );
}

// רשימת כל החגים שמחזיר השירות, עם תיבת סימון לכל אחד (נפתחת כמו תפריט נפתח)
function HolidayPicker({ settings, catalog, onChange, disabled }) {
  const [open, setOpen] = React.useState(false);
  const keys = catalog.map((g) => g.key);
  const selectedCount = catalog.filter((g) => isHolidayGroupSelected(settings, g.key)).length;
  const toggle = (key) => {
    const current = catalog.filter((g) => isHolidayGroupSelected(settings, g.key)).map((g) => g.key);
    onChange(current.includes(key) ? current.filter((k) => k !== key) : [...current, key]);
  };
  return (
    <div className={`py-2.5 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-start hover:bg-slate-50"
      >
        <span className="min-w-0">
          <span className="block text-sm font-bold text-slate-800">אילו חגים להציג</span>
          <span className="block text-[11px] text-slate-500">
            {catalog.length === 0 ? 'טוען את רשימת החגים...' : `${selectedCount} מתוך ${catalog.length} נבחרו`}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && catalog.length > 0 && (
        <div className="mt-1.5 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center gap-3 border-b border-slate-100 px-3 py-1.5 text-[11px] font-bold">
            <button type="button" onClick={() => onChange(keys)} className="text-blue-600 hover:underline">הכל</button>
            <button type="button" onClick={() => onChange([])} className="text-blue-600 hover:underline">אף אחד</button>
            <button type="button" onClick={() => onChange(null)} className="text-blue-600 hover:underline">ברירת מחדל</button>
          </div>
          <div className="max-h-56 overflow-y-auto py-1">
            {catalog.map((g) => (
              <label key={g.key} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={isHolidayGroupSelected(settings, g.key)}
                  onChange={() => toggle(g.key)}
                  className="h-4 w-4 cursor-pointer rounded text-blue-600"
                />
                <span className="min-w-0 flex-1 truncate">{g.label}</span>
                {!DEFAULT_HOLIDAY_GROUPS.includes(g.key) && <span className="shrink-0 text-[10px] text-slate-400">נוסף</span>}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-blue-600' : 'bg-slate-300'}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
          checked ? 'right-0.5' : 'right-[1.375rem]'
        }`}
      />
    </button>
  );
}

export default function SettingsModal({ isOpen, onClose, settings, onChange, members = [], familyRef = null, familySettings = {}, onFamilySettingChange, onLeaveFamily, onOpenMembers, holidayCatalog = [] }) {
  useBackHandler(isOpen, onClose);
  if (!isOpen) return null;

  const set = (key, value) => onChange({ ...settings, [key]: value });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h3 className="text-lg font-bold text-slate-800">הגדרות</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="סגור">
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-3">
          {familyRef && <FamilyInfo familyRef={familyRef} onLeave={onLeaveFamily} />}
          {onOpenMembers && (
            <button
              type="button"
              onClick={onOpenMembers}
              className="mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-start hover:bg-slate-50"
            >
              <span className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Users className="h-4 w-4 text-blue-600" />
                ניהול משתתפים
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">{members.length}</span>
              </span>
              <ChevronLeft className="h-4 w-4 text-slate-400" />
            </button>
          )}
          {familyRef && LEGACY_IMPORT_ENABLED && <LegacyImport familyRef={familyRef} />}
          <p className="mb-1 text-[11px] text-slate-500">
            ההגדרות נשמרות במכשיר הזה בלבד. לשונית, תצוגה וסינון פתיחה ייכנסו לתוקף בפתיחה הבאה של האפליקציה.
          </p>

          <div className="divide-y divide-slate-100">
            <Row label="לשונית פתיחה" hint="איזו לשונית תיפתח ראשונה">
              <OptionSelect value={settings.defaultTab} options={TAB_OPTIONS} onChange={(v) => set('defaultTab', v)} />
            </Row>

            <Row label="תצוגת לו&quot;ז" hint="יום, שבוע או חודש">
              <OptionSelect value={settings.defaultView} options={VIEW_OPTIONS} onChange={(v) => set('defaultView', v)} />
            </Row>

            <Row label="סינון משתתף" hint="הלו&quot;ז ייפתח מסונן לפי משתתף">
              <select
                value={settings.defaultMember}
                onChange={(e) => set('defaultMember', e.target.value)}
                className={selectClass}
              >
                <option value="all">כולם</option>
                {members.map((m) => (
                  <option key={m.id} value={m.name}>{m.name}</option>
                ))}
              </select>
            </Row>

            <Row label="הצג שעה בכרטיס שבועי">
              <Toggle checked={settings.showWeekTimes} onChange={(v) => set('showWeekTimes', v)} label="הצג שעה" />
            </Row>

            <Row label="הצג סטטוס (פעיל / הבא)" hint="התווית על הכרטיס. הצבע של אירוע פעיל נשאר">
              <Toggle checked={settings.showStatusLabels} onChange={(v) => set('showStatusLabels', v)} label="הצג סטטוס" />
            </Row>

            <Row label="כפתור מערכת שעות" hint="מוצג בלו&quot;ז. ההגדרה חלה על כל המשפחה">
              <Toggle
                checked={familySettings?.showTimetableButton !== false}
                onChange={(v) => onFamilySettingChange?.({ showTimetableButton: v })}
                label="הצג כפתור מערכת שעות"
              />
            </Row>

            <Row label="פאנל מערכת שעות באירוע" hint="קטגוריית &quot;מערכת שעות&quot; ורשימת השיעורים בחלון האירוע. ההגדרה חלה על כל המשפחה">
              <Toggle
                checked={familySettings?.showSchoolSchedulePanel === true}
                onChange={(v) => onFamilySettingChange?.({ showSchoolSchedulePanel: v })}
                label="הצג פאנל מערכת שעות באירוע"
              />
            </Row>

            <Row label="לשונית טיולים" hint="מוצגת בשורת הלשוניות הראשית. ההגדרה חלה על כל המשפחה">
              <Toggle
                checked={familySettings?.showTripsTab !== false}
                onChange={(v) => onFamilySettingChange?.({ showTripsTab: v })}
                label="הצג לשונית טיולים"
              />
            </Row>

            <Row label="אירועים שבוטלו" hint="מכווץ: רואים רק את שם האירוע ואייקון ביטול, ולחיצה פותחת את הפרטים">
              <Toggle checked={settings.collapseCancelled} onChange={(v) => set('collapseCancelled', v)} label="הצג מכווץ" />
            </Row>

            <Row label="חגי ישראל בלו&quot;ז" hint="מוצגים בתצוגות יום, שבוע וחודש. לא נשמרים כאירועים">
              <Toggle checked={settings.showHolidays} onChange={(v) => set('showHolidays', v)} label="הצג חגי ישראל" />
            </Row>

            <HolidayPicker
              settings={settings}
              catalog={holidayCatalog}
              disabled={!settings.showHolidays}
              onChange={(groups) => set('holidayGroups', groups)}
            />

            <Row label="חול המועד" hint="פסח וסוכות">
              <div className={settings.showHolidays ? '' : 'pointer-events-none opacity-40'}>
                <Toggle checked={settings.showCholHamoed} onChange={(v) => set('showCholHamoed', v)} label="הצג חול המועד" />
              </div>
            </Row>

            <Row label="ערבי חג" hint="ערב ראש השנה, כיפור, סוכות, פסח, שבועות ועוד">
              <div className={settings.showHolidays ? '' : 'pointer-events-none opacity-40'}>
                <Toggle checked={settings.showHolidayEves} onChange={(v) => set('showHolidayEves', v)} label="הצג ערבי חג" />
              </div>
            </Row>

            <Row label="הצג משתתפים בכרטיס שבועי">
              <Toggle checked={settings.showWeekAssignees} onChange={(v) => set('showWeekAssignees', v)} label="הצג משתתפים" />
            </Row>
          </div>
        </div>

        <div className="flex items-center justify-between border-t px-5 py-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_SETTINGS })}
            className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" /> איפוס
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            סגור
          </button>
        </div>
      </div>
    </div>
  );
}
