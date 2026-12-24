export const STUDENT_SORTS = {
  newest: { _id: -1 },
  cgpa_desc: { CGPA: -1, _id: -1 },
  cgpa_asc: { CGPA: 1, _id: 1 },
  name: { name: 1, _id: 1 }
};

export const DEFAULT_SORT = "newest";
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;
