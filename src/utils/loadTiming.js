// מדידת זמני הטעינה (במילישניות מתחילת טעינת הדף), להצגה במסך ההגדרות
const marks = {};

export const markTiming = (name) => {
  if (marks[name] === undefined && typeof performance !== 'undefined') {
    marks[name] = Math.round(performance.now());
  }
};

export const getTimings = () => ({ ...marks });
