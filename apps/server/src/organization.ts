import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { tools } from '../../../shared/tools.ts';
import type { OrganizationPlan, ThreadPlacement } from '../../../shared/pi.ts';
import { db, threadLocation } from './db.ts';
import { isBusy } from './syncEngine.ts';

const load = (row: { id: string; applied: number; changes: string }): OrganizationPlan =>
  ({ id: row.id, applied: !!row.applied, changes: JSON.parse(row.changes) });

export function organizationPlans() {
  return db.all<Parameters<typeof load>[0]>(sql`SELECT id, applied, changes_json changes FROM thread_organization ORDER BY rowid DESC`).map(load);
}

function placement(title: string, parentId: string | null): ThreadPlacement {
  if (!parentId) return { title, parentId, path: '未归档' };
  const { courseId, chapterId, sectionId } = threadLocation(parentId);
  const row = db.get<{ course: string; chapter?: string; section?: string }>(sql`
    SELECT c.title course, ch.title chapter, s.title section FROM courses c
      LEFT JOIN sections s ON s.id=${sectionId}
      LEFT JOIN chapters ch ON ch.id=coalesce(${chapterId}, s.chapter_id)
      WHERE c.id=${courseId}`);
  if (!row) throw Error('目录已不存在');
  return { title, parentId, path: [row.course, row.chapter, row.section].filter(Boolean).join(' / ') };
}

function current(threadId: string) {
  const row = db.get<{ title: string; parentId: string | null }>(sql`
    SELECT title, coalesce(section_id,chapter_id,course_id) parentId FROM threads WHERE id=${threadId}`);
  if (!row) throw Error('对话已不存在');
  return placement(row.title, row.parentId);
}

export function proposeOrganization(data: unknown) {
  const input = tools.propose_thread_organization.inputSchema.parse(data);
  const unique = new Set<string>();
  const changes = input.changes.map(({ threadId, title, targetParentId }) => {
    if (unique.has(threadId)) throw Error('同一对话只能出现一次');
    unique.add(threadId);
    const before = current(threadId);
    const after = placement(title ?? before.title, targetParentId === undefined ? before.parentId : targetParentId);
    return { threadId, before, after };
  }).filter(({ before, after }) => before.title !== after.title || before.parentId !== after.parentId);
  if (!changes.length) throw Error('没有需要应用的修改');
  const id = crypto.randomUUID();
  db.run(sql`INSERT INTO thread_organization(id,changes_json) VALUES(${id}, ${JSON.stringify(changes)})`);
  return { id, changes, status: 'pending' };
}

// Called only from the review UI, inside the same transaction as other knowledge-base mutations.
export function reviewOrganization(data: unknown) {
  const { id, operation } = z.object({ id: z.uuid(), operation: z.enum(['apply', 'undo', 'dismiss']) }).parse(data);
  const row = db.get<Parameters<typeof load>[0]>(sql`SELECT id, applied, changes_json changes FROM thread_organization WHERE id=${id}`);
  if (!row) throw Error('整理方案已失效');
  const plan = load(row);
  if (operation !== 'dismiss') {
    if (plan.applied !== (operation === 'undo')) throw Error('整理方案已变更，请刷新');
    for (const { threadId, before, after } of plan.changes) {
      const from = plan.applied ? after : before;
      const to = plan.applied ? before : after;
      const now = current(threadId);
      if (isBusy(threadId, true) || isBusy(threadId, false)) throw Error('请等待相关对话完成回复');
      if (now.title !== from.title || now.parentId !== from.parentId || now.path !== from.path ||
          placement(to.title, to.parentId).path !== to.path) throw Error('对话或目录已变更，整批操作已取消');
      const loc = threadLocation(to.parentId);
      db.run(sql`UPDATE threads SET title=${to.title},course_id=${loc.courseId},chapter_id=${loc.chapterId},section_id=${loc.sectionId} WHERE id=${threadId}`);
    }
  }
  if (operation === 'apply') db.run(sql`UPDATE thread_organization SET applied=1 WHERE id=${id}`);
  else db.run(sql`DELETE FROM thread_organization WHERE id=${id}`);
  return { id };
}
