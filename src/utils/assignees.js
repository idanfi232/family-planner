export const FAMILY_ASSIGNEE = 'משפחה';

// שמות מופרדים בפסיק (למשל "מישהו אחר" או השדה הישן assignee) לרשימה נקייה
export const splitNames = (text) =>
  String(text)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const getItemAssignees = (item) => {
  if (Array.isArray(item?.assignees) && item.assignees.length > 0) {
    return item.assignees;
  }
  if (!item?.assignee) return [];
  return splitNames(item.assignee);
};

// האם הפריט רלוונטי לבן משפחה: משויך אליו ישירות, או משויך ל"משפחה" (כולם)
export const matchesMember = (item, member) => {
  if (!member || member === 'all') return true;
  const assignees = getItemAssignees(item);
  return assignees.includes(FAMILY_ASSIGNEE) || assignees.includes(member);
};
