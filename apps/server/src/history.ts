import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { bridgeStatus, listHistory, readHistory } from './bridge.ts';
import { db, addMessage, createCourse, createThread, saveFigures } from './db.ts';
import { isBusy, reseed } from './syncEngine.ts';

type Link = { id: string; courseId: string | null; binding: string | null; importedId: string | null; keys: string | null; autoSync: number | null };
function link(remoteId: string) {
  const rows = db.all<Link>(sql`
    SELECT t.id, t.course_id courseId, t.chatgpt_conv_id binding, h.remote_id importedId, h.turn_keys keys, h.auto_sync autoSync
    FROM threads t LEFT JOIN chatgpt_history h ON h.thread_id=t.id
    WHERE h.remote_id=${remoteId} OR t.chatgpt_conv_id=${remoteId}`);
  if (rows.length > 1) throw Error('多个本地对话关联了此网页，请检查后再同步');
  const row = rows[0] as Link | undefined;
  if (row && (row.binding !== remoteId || (row.importedId && row.importedId !== remoteId)))
    throw Error('本地对话已切换网页会话，已暂停同步');
  return row;
}

export async function historyList(grouped = false) {
  const catalog = await listHistory({ grouped });
  const { items } = catalog;
  const visible = new Set(items.map((i) => i.remoteId));
  type Entry = { remoteId: string; title: string; id: string; autoSync: number | null };
  const bindings = new Map<string, Entry | null>();
  for (const row of db.all<Entry>(sql`
    SELECT t.chatgpt_conv_id remoteId, t.title, t.id, h.auto_sync autoSync
    FROM threads t LEFT JOIN chatgpt_history h ON h.thread_id=t.id AND h.remote_id=t.chatgpt_conv_id
    WHERE t.chatgpt_conv_id IS NOT NULL ORDER BY t.updated_at DESC`)) {
    const { remoteId, title } = row;
    bindings.set(remoteId, bindings.has(remoteId) ? null : row);
    if (row.autoSync !== null && !visible.has(remoteId)) {
      items.push({ remoteId, title, open: false, localOnly: true });
      visible.add(remoteId);
    }
  }
  const linked = items.map((item) => {
    const existing = bindings.get(item.remoteId);
    return { ...item, threadId: existing?.id, autoSync: existing?.autoSync == null ? undefined : !!existing.autoSync };
  });
  if (!grouped) return linked;
  const projects = new Set(catalog.projects.map((p) => p.id));
  const mappings = db.all<{ projectId: string; courseId: string | null }>(
    sql`SELECT project_id projectId, course_id courseId FROM chatgpt_project_courses`);
  const projectCourses = Object.fromEntries(mappings.filter((m) => projects.has(m.projectId)).map((m) => [m.projectId, m.courseId]));
  return { ...catalog, items: linked, projectCourses };
}

const importing = new Set<string>();
const projectTarget = z.object({
  id: z.string().regex(/^[\w-]{1,200}$/),
  title: z.string().trim().min(1).max(512),
  // Omitted means create by name, null means explicitly unfiled.
  courseId: z.string().trim().min(1).nullable().optional(),
});
const request = z.object({
  remoteId: z.string().regex(/^[\w-]{1,160}$/),
  project: projectTarget.optional(),
  fileUnfiled: z.boolean().optional(),
});
const normalized = (s: string) => s.replace(/\s+/g, ' ').trim();

// Run inside the import transaction, after the page was read successfully.
function resolveCourse(project: z.infer<typeof projectTarget>) {
  let courseId = project.courseId;
  if (courseId === undefined) {
    const matches = db.all<{ id: string }>(sql`SELECT id FROM courses WHERE title=${project.title} LIMIT 2`);
    if (matches.length > 1) throw Error('有多门同名课程，请选择要导入的课程');
    courseId = matches[0]?.id ?? createCourse(project.title);
  } else if (courseId !== null && !db.get(sql`SELECT 1 FROM courses WHERE id=${courseId}`)) {
    throw Error('所选课程已不存在，请重新选择');
  }
  db.run(sql`INSERT INTO chatgpt_project_courses(project_id,course_id) VALUES (${project.id},${courseId})
    ON CONFLICT(project_id) DO UPDATE SET course_id=excluded.course_id`);
  return courseId;
}

export async function importHistory(data: unknown, background = false) {
  const { remoteId, project, fileUnfiled } = request.parse(data);
  if (importing.has(remoteId)) throw Error('对话正在同步，请稍后再试');
  const before = link(remoteId);
  if (background && !before?.autoSync) return;
  if (before && isBusy(before.id, false)) throw Error('请等待当前回复完成');
  const keys: string[] = JSON.parse(before?.keys ?? '[]');
  importing.add(remoteId);
  try {
    const snapshot = await readHistory(remoteId, keys.length, background);
    if (snapshot.remoteId !== remoteId || snapshot.keys.length !== keys.length + snapshot.turns.length ||
        keys.some((key, i) => key !== snapshot.keys[i])) {
      throw Error('网页分支已改变或历史未加载完整，已保留本地记录');
    }
    return db.transaction(() => {
      const current = link(remoteId);
      if (background && !current?.autoSync) return;
      if (current?.id !== before?.id || current?.keys !== before?.keys ||
          (current && isBusy(current.id, false))) {
        throw Error('本地对话已变化，请稍后重试');
      }
      const { turns } = snapshot;
      const title = snapshot.title.trim() || turns[0]?.question.slice(0, 40) || 'ChatGPT';
      const canFile = fileUnfiled && before?.courseId === null && current?.courseId === null;
      const courseId = !background && project && (!current || canFile)
        ? resolveCourse(project) : current?.courseId ?? null;
      const id = current?.id ?? createThread(courseId, title);
      const filed = !!current && current.courseId === null && courseId !== null;
      if (filed) db.run(sql`UPDATE threads SET course_id=${courseId} WHERE id=${id}`);
      // A local continuation may already have been saved by the send pipeline.
      // Compare only unsynced main turns, always against the original text.
      const tail = db.all<{ role: string; body: string; provider: string | null }>(sql`
        SELECT role,raw_content body,provider FROM messages WHERE thread_id=${id}
        AND from_side_chat=0 ORDER BY sort_order LIMIT -1 OFFSET ${keys.length * 2}`);
      if (tail.length % 2 || tail.length > turns.length * 2) throw Error('网页消息不完整，已保留本地记录');
      for (let i = 0; i < tail.length; i += 2) {
        const { question, answer } = turns[i / 2];
        if (tail[i].role !== 'user' || tail[i+1].role !== 'assistant' || tail[i+1].provider !== 'chatgpt-web' ||
            !normalized(question).endsWith(normalized(tail[i].body)) ||
            normalized(answer.content) !== normalized(tail[i+1].body)) {
          throw Error('网页与本地记录不一致，已停止追加');
        }
      }
      const added = turns.slice(tail.length / 2);
      for (const { question, answer } of added) {
        addMessage(id, { role: 'user', rawContent: question });
        const messageId = addMessage(id, {
          role: 'assistant', provider: 'chatgpt-web', model: answer.model,
          rawContent: answer.content || answer.widget!.heading, visualWidget: answer.widget,
        });
        saveFigures(messageId, answer.figures);
      }
      if (added.length) {
        db.run(sql`UPDATE threads SET chatgpt_conv_id=${remoteId},updated_at=${Date.now()} WHERE id=${id}`);
        // A patch for the previous last answer is no longer safe to send as a last-turn patch.
        if (db.get(sql`SELECT 1 FROM threads WHERE id=${id} AND sync_strategy='implicit_patch'`)) reseed(id);
      }
      if (!current?.keys || turns.length) {
        db.run(sql`INSERT INTO chatgpt_history(remote_id,thread_id,turn_keys)
          VALUES (${remoteId},${id},${JSON.stringify(snapshot.keys)})
          ON CONFLICT(remote_id) DO UPDATE SET turn_keys=excluded.turn_keys`);
      }
      return { id, courseId, filed, added: added.length, created: !current, autoSync: current?.autoSync !== 0 };
    });
  } finally {
    importing.delete(remoteId);
  }
}

let checking = false;
export async function syncOpenHistory(changed: (id: string) => void) {
  if (checking || !bridgeStatus().version) return;
  const watch = db.all<{ id: string }>(sql`
    SELECT h.remote_id id FROM chatgpt_history h JOIN threads t ON t.id=h.thread_id
    WHERE h.auto_sync=1 AND t.chatgpt_conv_id=h.remote_id`).map((r) => r.id);
  if (!watch.length) return;
  checking = true;
  try {
    const { items: tabs } = await listHistory({ watch });
    for (const tab of tabs) {
      if (!tab.open || !watch.includes(tab.remoteId)) continue;
      const result = await importHistory({ remoteId: tab.remoteId }, true).catch(() => undefined);
      if (result?.added) changed(result.id);
    }
  } finally {
    checking = false;
  }
}
