// שלבים באירוע אחד: למשל הסעה לבית ספר / בית ספר / איסוף, כל שלב עם שעות ומשתתפים משלו.

const toMinutes = (t) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};
const toTime = (total) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

export const createEmptyStage = () => ({
  id: `stage_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  label: '',
  time: '',
  end_time: '',
  assignees: [],
});

export const stageAssignees = (stage) => (Array.isArray(stage?.assignees) ? stage.assignees : []);

const isMeaningful = (stage) =>
  Boolean(stage && ((stage.label || '').trim() || stage.time || stage.end_time || stageAssignees(stage).length > 0));

// שלבים תקינים של אירוע (בלי שורות ריקות), ממוינים לפי שעת התחלה
export const getStages = (item) => {
  if (!Array.isArray(item?.stages)) return [];
  return item.stages
    .filter(isMeaningful)
    .map((stage, index) => ({ stage, index }))
    .sort((a, b) => {
      const am = toMinutes(a.stage.time);
      const bm = toMinutes(b.stage.time);
      if (am === null && bm === null) return a.index - b.index;
      if (am === null) return 1;
      if (bm === null) return -1;
      return am - bm || a.index - b.index;
    })
    .map(({ stage }) => stage);
};

// שעות ומשתתפים של האירוע כולו, לפי השלבים: ההתחלה המוקדמת, הסיום המאוחר, וכל המשתתפים
export const deriveFromStages = (stages) => {
  const starts = stages.map((s) => toMinutes(s.time)).filter((m) => m !== null);
  const ends = stages
    .map((s) => toMinutes(s.end_time) ?? toMinutes(s.time))
    .filter((m) => m !== null);
  const startMin = starts.length ? Math.min(...starts) : null;
  const endMin = ends.length ? Math.max(...ends) : null;
  const assignees = [];
  stages.forEach((s) =>
    stageAssignees(s).forEach((name) => {
      if (!assignees.includes(name)) assignees.push(name);
    })
  );
  return {
    time: startMin !== null ? toTime(startMin) : '',
    end_time: startMin !== null && endMin !== null && endMin > startMin ? toTime(endMin) : '',
    assignees,
  };
};

export const formatStageTime = (stage) => {
  if (!stage.time) return '';
  return stage.end_time ? `${stage.time}-${stage.end_time}` : stage.time;
};
