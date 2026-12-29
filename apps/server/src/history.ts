import { webProviders, type Provider } from '../../../shared/bridge.ts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { bridgeStatus, listHistory, readHistory } from './bridge.ts';
import { db, addMessage, createCourse, createThread, saveFigures } from './db.ts';
import { columns, isBusy, reseed } from './syncEngine.ts';

type Link = { id: string; courseId: string | null; binding: string | null; importedId: string | null; keys: string | null; autoSync: number | null };
function link(provider: Provider, remoteId: string) {
  const rows = db.all<Link>(sql`
    SELECT t.id, t.course_id courseId, t.${columns[provider]} binding, h.remote_id importedId, h.turn_keys keys, h.auto_sync autoSync
    FROM threads t LEFT JOIN web_history h ON h.thread_id=t.id AND h.provider=${provider}
    WHERE h.remote_id=${remoteId} OR t.${columns[provider]}=${remoteId}`);
  if (rows.length > 1) throw Error('多个本地对话关联了此网页，请检查后再同步');
  const row = rows[0] as Link | undefined;
  if (row && (row.binding !== remoteId || (row.importedId && row.importedId !== remoteId)))
    throw Error('本地对话已切换网页会话，已暂停同步');
  return row;
}

export async function historyList(provider: Provider, grouped = false) {
  const catalog = await listHistory({ provider, grouped });
  const { items } = catalog;
  const visible = new Set(items.map((i) => i.remoteId));
  type Entry = { remoteId: string; title: string; id: string; autoSync: number | null };
  const bindings = new Map<string, Entry | null>();
  for (const row of db.all<Entry>(sql`
    SELECT t.${columns[provider]} remoteId, t.title, t.id, h.auto_sync autoSync
    FROM threads t LEFT JOIN web_history h ON h.thread_id=t.id AND h.provider=${provider} AND h.remote_id=t.${columns[provider]}
    WHERE t.${columns[provider]} IS NOT NULL ORDER BY t.updated_at DESC`)) {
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
  if (provider !== 'chatgpt-web') return { ...catalog, items: linked, projects: [], projectCourses: {} };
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
  provider: z.enum(webProviders),
  courseId: z.string().trim().min(1).nullable().optional(),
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

export async function importHistory(data: unknown, background = false, progress?: (text: string) => void) {
  const { provider, remoteId, project, courseId: target, fileUnfiled } = request.parse(data);
  if (project && provider !== 'chatgpt-web') throw Error('当前平台不支持 ChatGPT 项目映射');
  const key = provider + ':' + remoteId;
  if (importing.has(key)) throw Error('对话正在同步，请稍后再试');
  const before = link(provider, remoteId);
  if (background && !before?.autoSync) return;
  if (before && isBusy(before.id, false)) throw Error('请等待当前回复完成');
  const keys: string[] = JSON.parse(before?.keys ?? '[]');
  importing.add(key);
  try {
    const snapshot = await readHistory(provider, remoteId, keys, background, progress);
    // Older clients could save the mounted middle of a virtualized conversation.
    // Only prepend on explicit import when the entire stored window occurs exactly once.
    let prefix = 0;
    if (snapshot.full) {
      const matches = snapshot.keys.flatMap((key, i) =>
        key === keys[0] && keys.every((k, j) => snapshot.keys[i + j] === k) ? [i] : []);
      if (background || provider !== 'chatgpt-web' || !keys.length || matches.length !== 1 ||
          snapshot.keys.length !== snapshot.turns.length) throw Error('网页分支已改变或无法唯一匹配，已保留本地记录');
      prefix = matches[0];
    }
    const turns = snapshot.full ? snapshot.turns.slice(prefix + keys.length) : snapshot.turns;
    if (snapshot.remoteId !== remoteId || snapshot.keys.length !== prefix + keys.length + turns.length ||
        keys.some((key, i) => key !== snapshot.keys[prefix + i])) {
      throw Error('网页分支已改变或历史未加载完整，已保留本地记录');
    }
    return db.transaction(() => {
      const current = link(provider, remoteId);
      if (background && !current?.autoSync) return;
      if (current?.id !== before?.id || current?.keys !== before?.keys ||
          (current && isBusy(current.id, false))) {
        throw Error('本地对话已变化，请稍后重试');
      }
      const title = snapshot.title.trim() || turns[0]?.question.slice(0, 40) || '网页对话';
      const canFile = fileUnfiled && before?.courseId === null && current?.courseId === null;
      let courseId = current?.courseId ?? null;
      if (!background && (!current || canFile)) {
        if (project) courseId = resolveCourse(project);
        else if (target) {
          if (!db.get(sql`SELECT 1 FROM courses WHERE id=${target}`)) throw Error('所选课程已不存在，请重新选择');
          courseId = target;
        }
      }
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
        if (tail[i].role !== 'user' || tail[i+1].role !== 'assistant' || tail[i+1].provider !== provider ||
            !normalized(question).endsWith(normalized(tail[i].body)) ||
            normalized(answer.content) !== normalized(tail[i+1].body)) {
          throw Error('网页与本地记录不一致，已停止追加');
        }
      }
      const added = turns.slice(tail.length / 2);
      function append({ question, answer }: typeof turns[number], order?: number) {
        const promptId = addMessage(id, { role: 'user', rawContent: question });
        const messageId = addMessage(id, {
          role: 'assistant', provider, model: answer.model,
          rawContent: answer.content || answer.widget!.heading, visualWidget: answer.widget,
        });
        saveFigures(messageId, answer.figures);
        if (order !== undefined) {
          db.run(sql`UPDATE messages SET sort_order=${order} WHERE id=${promptId}`);
          db.run(sql`UPDATE messages SET sort_order=${order + 1} WHERE id=${messageId}`);
        }
      }
      if (prefix) {
        const local = db.all<{ role: string; provider: string | null }>(sql`
          SELECT role,provider FROM messages WHERE thread_id=${id} AND from_side_chat=0 ORDER BY sort_order LIMIT ${keys.length * 2}`);
        if (local.length !== keys.length * 2 || local.some((m, i) => i % 2
          ? m.role !== 'assistant' || m.provider !== provider : m.role !== 'user'))
          throw Error('本地历史已重新整理，无法安全补齐，已保留本地记录');
        const first = db.get<{ n: number }>(sql`SELECT min(sort_order) n FROM messages WHERE thread_id=${id}`)!.n;
        snapshot.turns.slice(0, prefix).forEach((pair, i) => append(pair, first - 2 * (prefix - i)));
      }
      for (const pair of added) append(pair);
      if (added.length || prefix) {
        db.run(sql`UPDATE threads SET ${columns[provider]}=${remoteId},updated_at=${Date.now()} WHERE id=${id}`);
        // A patch for the previous last answer is no longer safe to send as a last-turn patch.
        if (db.get(sql`SELECT 1 FROM threads WHERE id=${id} AND sync_strategy='implicit_patch'`)) reseed(id);
      }
      if (!current?.keys || turns.length || prefix) {
        db.run(sql`INSERT INTO web_history(provider,remote_id,thread_id,turn_keys)
          VALUES (${provider},${remoteId},${id},${JSON.stringify(snapshot.keys)})
          ON CONFLICT(provider,remote_id) DO UPDATE SET turn_keys=excluded.turn_keys`);
      }
      return { id, courseId, filed, added: added.length + prefix, created: !current, autoSync: current?.autoSync !== 0 };
    });
  } finally {
    importing.delete(key);
  }
}

let checking = false;
export async function syncOpenHistory(changed: (id: string) => void) {
  if (checking || !bridgeStatus().version) return;
  checking = true;
  try {
    const enabled = db.all<{ provider: Provider }>(sql`SELECT DISTINCT provider FROM web_history WHERE auto_sync=1`);
    for (const { provider } of enabled) {
      if (!webProviders.includes(provider)) continue;
      const watch = db.all<{ id: string }>(sql`
        SELECT h.remote_id id FROM web_history h JOIN threads t ON t.id=h.thread_id
        WHERE h.provider=${provider} AND h.auto_sync=1 AND t.${columns[provider]}=h.remote_id`).map((r) => r.id);
      if (!watch.length) continue;
      const catalog = await listHistory({ provider, watch }).catch(() => undefined);
      for (const tab of catalog?.items ?? []) {
        if (!tab.open || !watch.includes(tab.remoteId)) continue;
        const result = await importHistory({ provider, remoteId: tab.remoteId }, true).catch(() => undefined);
        if (result?.added) changed(result.id);
      }
    }
  } finally {
    checking = false;
  }
}
