import type { HistoryCatalog, HistoryItem } from '../../../shared/bridge.ts';

export type HistoryGroup = {
  key: string;
  title: string;
  kind: 'pinned' | 'project' | 'recent' | 'local';
  items: HistoryItem[];
  projectId?: string;
  empty?: boolean;
};

export type Course = { id: string; title: string; subtitle: string };
export type Project = HistoryCatalog['projects'][number];

// A remembered ID survives course renames. Never pick arbitrarily between
// duplicate titles or silently fall back to unfiled if a target disappeared.
export function projectPlan(project: Project, courses: Course[], preferred?: string | null) {
  const matches = courses.filter((course) => course.title === project.title);
  let courseId = preferred;
  if (courseId === undefined) courseId = matches.length > 1 ? '' : matches[0]?.id;
  else if (courseId !== null && !courses.some((course) => course.id === courseId)) courseId = '';
  return { id: project.id, title: project.title, courseId, canCreate: !matches.length };
}

export function historyGroups(catalog: HistoryCatalog, search: string) {
  const query = search.trim().toLowerCase();
  const pinned: HistoryItem[] = [], recent: HistoryItem[] = [], local: HistoryItem[] = [];
  const projects = new Map(catalog.projects.map(({ id, title, empty }) => [id, {
    key: 'project:' + id, projectId: id, title, empty, kind: 'project' as const, items: [] as HistoryItem[],
  }]));
  for (const item of catalog.items) {
    if (item.pinned) pinned.push(item);
    const project = item.projectId && projects.get(item.projectId);
    if (project) project.items.push(item);
    else if (!item.pinned) (item.localOnly ? local : recent).push(item);
  }

  const groups: HistoryGroup[] = [
    { key: 'pinned', kind: 'pinned', title: '置顶', items: pinned },
    ...projects.values(),
    { key: 'recent', kind: 'recent', title: '最近对话', items: recent },
    { key: 'local', kind: 'local', title: '其他已关联对话', items: local },
  ];
  const matches = groups.flatMap((group) => {
    const byName = group.title.toLowerCase().includes(query);
    const items = byName ? group.items : group.items.filter((i) => i.title.toLowerCase().includes(query));
    if (!items.length && !(byName && group.kind === 'project')) return [];
    return [{ ...group, items }];
  });
  const ids = [...new Set(matches.flatMap((group) => group.items.map((i) => i.remoteId)))];
  return { groups: matches, ids };
}

export function toggleHistoryIds(selected: string[], ids: string[]) {
  const next = new Set(selected);
  const remove = ids.every((id) => next.has(id));
  for (const id of ids) {
    if (remove) next.delete(id);
    else next.add(id);
  }
  return [...next];
}
