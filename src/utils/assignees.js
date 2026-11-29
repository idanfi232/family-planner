export const FAMILY_ASSIGNEE = 'משפחה';

export const getItemAssignees = (item) => {
  if (Array.isArray(item?.assignees) && item.assignees.length > 0) {
    return item.assignees;
  }
  if (!item?.assignee) return [];
  return String(item.assignee)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

// האם הפריט רלוונטי לבן משפחה: משויך אליו ישירות, או משויך ל"משפחה" (כולם)
export const matchesMember = (item, member) => {
  if (!member || member === 'all') return true;
  const assignees = getItemAssignees(item);
  return assignees.includes(FAMILY_ASSIGNEE) || assignees.includes(member);
};
