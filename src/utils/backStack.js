import { useEffect, useRef } from 'react';

// כפתור "חזור" של הטלפון: כל חלון או מסך פנימי שפתוח נרשם כאן, ו"חזור" סוגר את האחרון שנפתח.
// לכל שכבה פתוחה יש רשומה אחת בהיסטוריה של הדפדפן. כשאין שכבות, "חזור" יוצא מהאפליקציה כרגיל.

const stack = [];
let depth = window.history.state?.backDepth || 0; // כמה רשומות הוספנו להיסטוריה
let rewinding = false; // מחכים ל-popstate של history.go שאנחנו הפעלנו
let timer = null;

// משווה את ההיסטוריה למספר השכבות. נדחה לסוף התור, כדי שסגירה ופתיחה באותה פעולה יתקזזו
function sync() {
  timer = null;
  if (rewinding) return;
  if (stack.length < depth) {
    rewinding = true;
    window.history.go(stack.length - depth);
    return;
  }
  while (depth < stack.length) {
    depth += 1;
    window.history.pushState({ backDepth: depth }, '');
  }
}

function scheduleSync() {
  if (timer === null) timer = setTimeout(sync, 0);
}

window.addEventListener('popstate', (event) => {
  depth = event.state?.backDepth || 0;
  if (rewinding) rewinding = false;
  else if (stack.length > depth) stack[stack.length - 1].current();
  scheduleSync();
});

export function useBackHandler(active, onBack) {
  const handler = useRef(onBack);
  useEffect(() => {
    handler.current = onBack;
  });
  useEffect(() => {
    if (!active) return undefined;
    stack.push(handler);
    scheduleSync();
    return () => {
      stack.splice(stack.indexOf(handler), 1);
      scheduleSync();
    };
  }, [active]);
}
