import React, { useState, useEffect, useMemo } from 'react';
import { Plus, CheckCircle2, Circle, Calendar, User, FileText, Trash2, X, Search, StickyNote } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { createEmptyTodo } from '../types/models';
import { getTodayStr, parseLocalDateStr } from '../utils/dates';
import NotesField from './NotesField';
import NoteViewer from './NoteViewer';
import { useBackHandler } from '../utils/backStack';

// כמה ימים לפני תאריך הסיום המשימה מסומנת בצהוב
const DUE_SOON_DAYS = 3;

const formatShortDate = (dateStr) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  const sameYear = Number(y) === new Date().getFullYear();
  return sameYear ? `${d}/${m}` : `${d}/${m}/${y.slice(2)}`;
};

const daysUntil = (dateStr, todayStr) =>
  Math.round((parseLocalDateStr(dateStr) - parseLocalDateStr(todayStr)) / 86400000);

// משימות עם תאריך סיום: מהקרוב לרחוק. משימות בלי תאריך סיום: אחרי הכל, לפי תאריך התחלה מהמאוחר למוקדם.
const compareActive = (a, b) => {
  if (a.end_date && b.end_date) return a.end_date.localeCompare(b.end_date);
  if (a.end_date) return -1;
  if (b.end_date) return 1;
  return (b.start_date || '').localeCompare(a.start_date || '');
};

// בארכיון: האחרונה שהושלמה ראשונה
const compareDone = (a, b) => (b.completed_at || 0) - (a.completed_at || 0);

export default function TaskTrackerTab({ members, familyRef }) {
  const [todos, setTodos] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [viewedNote, setViewedNote] = useState(null);
  const [currentTodo, setCurrentTodo] = useState(createEmptyTodo());
  const [assigneeMode, setAssigneeMode] = useState('');
  const [customAssigneeText, setCustomAssigneeText] = useState('');
  const [view, setView] = useState('active'); // 'active' | 'done'
  const [searchQuery, setSearchQuery] = useState('');
  useBackHandler(view !== 'active', () => setView('active'));
  useBackHandler(isModalOpen, () => setIsModalOpen(false));

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(familyRef, 'todos'), (snapshot) => {
      const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setTodos(list);
      setIsLoading(false);
    }, (error) => {
      console.error("Error fetching todos:", error);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [familyRef]);

  const handleOpenAddModal = () => {
    setCurrentTodo(createEmptyTodo());
    setAssigneeMode('');
    setCustomAssigneeText('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (todo) => {
    setCurrentTodo({ ...todo });
    const isCustom = todo.assignee && !members.some(m => m.name === todo.assignee || m.id === todo.assignee);
    setAssigneeMode(isCustom ? 'other' : (todo.assignee || ''));
    setCustomAssigneeText(isCustom ? todo.assignee : '');
    setIsModalOpen(true);
  };

  const handleSaveTodo = async (e) => {
    e.preventDefault();
    const finalAssignee = assigneeMode === 'other' ? customAssigneeText : assigneeMode;
    const updatedTodo = { ...currentTodo, assignee: finalAssignee };

    try {
      await setDoc(doc(familyRef, 'todos', updatedTodo.id), updatedTodo);
      setIsModalOpen(false);
    } catch (err) {
      console.error("Error saving todo:", err);
      alert("שגיאה בשמירת המשימה לענן.");
    }
  };

  const handleToggleStatus = async (todo) => {
    const nextStatus = todo.status === 'completed' ? 'pending' : 'completed';
    const { completed_at: _prevCompletedAt, ...rest } = todo;
    try {
      await setDoc(doc(familyRef, 'todos', todo.id), {
        ...rest,
        status: nextStatus,
        ...(nextStatus === 'completed' ? { completed_at: Date.now() } : {}),
      });
    } catch (err) {
      console.error("Error updating status:", err);
    }
  };

  const handleDeleteTodo = async (id) => {
    if (!window.confirm('האם למחוק את המשימה?')) return;
    try {
      await deleteDoc(doc(familyRef, 'todos', id));
    } catch (err) {
      console.error("Error deleting todo:", err);
    }
  };

  const todayStr = getTodayStr();

  const { activeTodos, doneTodos } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matches = (todo) =>
      !query ||
      [todo.title, todo.description, todo.assignee].some((v) => String(v || '').toLowerCase().includes(query));

    return {
      activeTodos: todos.filter((t) => t.status !== 'completed' && matches(t)).sort(compareActive),
      doneTodos: todos.filter((t) => t.status === 'completed' && matches(t)).sort(compareDone),
    };
  }, [todos, searchQuery]);

  const totalActive = todos.filter((t) => t.status !== 'completed').length;
  const totalDone = todos.length - totalActive;
  const visibleTodos = view === 'active' ? activeTodos : doneTodos;

  // כפתור בתוך שורה: לא פותח את חלון העריכה של השורה
  const toggleStatusFromRow = (e, todo) => {
    e.stopPropagation();
    handleToggleStatus(todo);
  };

  const getEmptyMessage = () => {
    if (searchQuery.trim()) return 'לא נמצאו משימות תואמות לחיפוש';
    return view === 'active' ? 'אין משימות פעילות' : 'אין משימות שהושלמו';
  };

  const tabClass = (isActive) =>
    `inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
      isActive ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200/70'
    }`;

  return (
    <div className="space-y-2">
      <div className="sticky top-[88px] sm:top-[108px] z-20 space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/95 px-3 py-2 shadow-2xs backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">ניהול משימות</h2>
          <button
            onClick={handleOpenAddModal}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>משימה חדשה</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-slate-100 p-0.5">
            <button type="button" onClick={() => setView('active')} className={tabClass(view === 'active')}>
              פעילות <span className="opacity-80">{totalActive}</span>
            </button>
            <button type="button" onClick={() => setView('done')} className={tabClass(view === 'done')}>
              הושלמו <span className="opacity-80">{totalDone}</span>
            </button>
          </div>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="חיפוש חופשי..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-7 pl-7 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="נקה חיפוש"
                className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex h-48 items-center justify-center text-sm text-slate-500">
          טוען משימות מהענן...
        </div>
      ) : visibleTodos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
          <FileText className="h-9 w-9 text-slate-300 mb-2" />
          <p className="text-sm font-medium text-slate-600">{getEmptyMessage()}</p>
          {!searchQuery.trim() && view === 'active' && (
            <p className="text-xs text-slate-400 mt-1">הוסף משימה חדשה כדי להתחיל לעקוב</p>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="divide-y divide-slate-100">
            {visibleTodos.map((todo) => {
              const isCompleted = todo.status === 'completed';
              const daysLeft = !isCompleted && todo.end_date ? daysUntil(todo.end_date, todayStr) : null;
              const isOverdue = daysLeft !== null && daysLeft < 0;
              const isDueSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= DUE_SOON_DAYS;

              let rowStateClass = 'hover:bg-slate-50';
              if (isCompleted) rowStateClass = 'bg-slate-50/60 opacity-70 hover:bg-slate-100';
              else if (isDueSoon) rowStateClass = 'bg-yellow-100/80 hover:bg-yellow-100';

              let dueDateClass = 'text-slate-500';
              if (isOverdue) dueDateClass = 'text-red-600';
              else if (isDueSoon) dueDateClass = 'text-yellow-800';

              return (
                <div
                  key={todo.id}
                  onClick={() => handleOpenEditModal(todo)}
                  className={`flex cursor-pointer items-center gap-2 px-2.5 py-1.5 transition-colors ${rowStateClass}`}
                >
                  <button
                    type="button"
                    onClick={(e) => toggleStatusFromRow(e, todo)}
                    className={`shrink-0 rounded p-0.5 transition-colors ${
                      isCompleted ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-600'
                    }`}
                    title={isCompleted ? 'החזר למשימות פעילות' : 'סמן כהושלם'}
                  >
                    {isCompleted ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                  </button>

                  <span
                    className={`min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-bold leading-tight ${
                      isCompleted ? 'line-through text-slate-400' : 'text-slate-800'
                    }`}
                  >
                    {todo.title}
                  </span>

                  {todo.description && todo.description.trim() && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewedNote({ title: todo.title, notes: todo.description });
                      }}
                      title="הצג הערה"
                      aria-label="הצג הערה"
                      className="shrink-0 rounded-md p-1 text-amber-600 hover:bg-amber-50"
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {todo.end_date && (
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold ${dueDateClass}`}
                      title={`תאריך סיום: ${todo.end_date}`}
                    >
                      <Calendar className="h-3 w-3" />
                      {formatShortDate(todo.end_date)}
                    </span>
                  )}

                  {isCompleted && (
                    <button
                      type="button"
                      onClick={(e) => toggleStatusFromRow(e, todo)}
                      className="shrink-0 rounded-md border border-emerald-300 bg-white px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50"
                    >
                      החזר
                    </button>
                  )}

                  {todo.assignee && (
                    <span className="max-w-[4.5rem] shrink-0 truncate rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      {todo.assignee}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* מודאל הוספה / עריכה */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl transition-all">
            
            <div className="flex items-center justify-between border-b px-6 py-4">
              <h3 className="text-xl font-bold text-slate-800">
                {currentTodo.title ? 'עריכת משימה' : 'הוספת משימה חדשה'}
              </h3>
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={handleSaveTodo} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">כותרת המשימה</label>
                <input 
                  type="text"
                  required
                  placeholder="למשל: תיקון ברז במטבח..."
                  value={currentTodo.title}
                  onChange={(e) => setCurrentTodo({ ...currentTodo, title: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Calendar className="h-4 text-slate-400" /> תאריך התחלה
                  </label>
                  <input 
                    type="date"
                    value={currentTodo.start_date || ''}
                    onChange={(e) => setCurrentTodo({ ...currentTodo, start_date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Calendar className="h-4 text-slate-400" /> תאריך סיום (אופציונלי)
                  </label>
                  <input 
                    type="date"
                    value={currentTodo.end_date || ''}
                    onChange={(e) => setCurrentTodo({ ...currentTodo, end_date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <User className="h-4 text-slate-400" /> מי מבצע?
                </label>
                <select 
                  value={assigneeMode}
                  onChange={(e) => setAssigneeMode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  <option value="">ללא אחראי...</option>
                  {members.map(member => (
                    <option key={member.id} value={member.name}>{member.name}</option>
                  ))}
                  <option value="other">מישהו אחר...</option>
                </select>

                {assigneeMode === 'other' && (
                  <input 
                    type="text"
                    required
                    placeholder="הקלד שם..."
                    value={customAssigneeText}
                    onChange={(e) => setCustomAssigneeText(e.target.value)}
                    className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">פרטים והערות</label>
                <NotesField
                  title="פרטים והערות"
                  placeholder="פרטים נוספים..."
                  value={currentTodo.description || ''}
                  onChange={(val) => setCurrentTodo((prev) => ({ ...prev, description: val }))}
                />
              </div>

              {currentTodo.status === 'completed' && (
                <button
                  type="button"
                  onClick={() => {
                    handleToggleStatus(currentTodo);
                    setIsModalOpen(false);
                  }}
                  className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  החזר לפעילות
                </button>
              )}

              <div className="flex items-center justify-between border-t pt-4">
                {currentTodo.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteTodo(currentTodo.id);
                      setIsModalOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" /> מחיקת משימה
                  </button>
                ) : <div />}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 bg-white border border-slate-200"
                  >
                    ביטול
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-blue-200 hover:bg-blue-700"
                  >
                    שמור משימה
                  </button>
                </div>
              </div>
            </form>

          </div>
        </div>
      )}

      {viewedNote && <NoteViewer title={viewedNote.title} notes={viewedNote.notes} onClose={() => setViewedNote(null)} />}
    </div>
  );
}