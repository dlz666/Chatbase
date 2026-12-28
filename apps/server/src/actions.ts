import { webProviders } from '../../../shared/bridge.ts';
import { organizationPlans, proposeOrganization, reviewOrganization } from './organization.ts';
import { courseFolders } from './courseFolders.ts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { tools, id, thread } from '../../../shared/tools.ts';
import { isBusy, markEdit, reseed } from './syncEngine.ts';
import { attachmentNames, listMaterials, organizeMaterial, readMaterial, saveMaterial, saveTextMaterial } from './materials.ts';
import { db, createCourse, createThread, threadLocation, messages, search, state, sideTurns, addMessage } from './db.ts';

const table = { course: sql`courses`, chapter: sql`chapters`, section: sql`sections`, thread: sql`threads` };
const node = z.object({ kind: z.enum(['course', 'chapter', 'section', 'thread']), id });
export const reads = new Set([
  'state',
  'figures',
  'list_course_tree',
  'get_thread_messages',
  'search_knowledge_base',
  'list_materials',
  'read_material',
]);

export function requireThread(threadId: string) {
  if (!db.get(sql`SELECT 1 FROM threads WHERE id=${threadId}`)) throw Error('对话不存在');
}

function hierarchy(data: unknown) {
  const { level, id: existing, parentId, code, title, description } = tools.create_or_update_hierarchy.inputSchema.parse(data);
  if (!existing && level === 'course') return { id: createCourse(title, description) };
  const key = existing ?? crypto.randomUUID();
  if (existing) {
    const fields =
      level === 'course'
        ? sql`subtitle=coalesce(${description ?? null},subtitle)`
        : sql`code=coalesce(${code ?? null},code)${level === 'section' ? sql`,description=coalesce(${description ?? null},description)` : sql``}`;
    if (!db.run(sql`UPDATE ${table[level]} SET title=${title},${fields} WHERE id=${key}`).changes) throw Error('节点不存在');
  } else {
    const order = sql`(SELECT coalesce(max(sort_order),-1)+1 FROM ${table[level]})`;
    if (!parentId) throw Error('需要指定父节点');
    else if (level === 'chapter') db.run(sql`INSERT INTO chapters VALUES (${key},${parentId},${code ?? ''},${title},${order})`);
    else db.run(sql`INSERT INTO sections VALUES (${key},${parentId},${code ?? ''},${title},${description ?? ''},0,${order})`);
  }
  return { id: key };
}

export function action(name: string, data: unknown): unknown {
  switch (name) {
    case 'figures': {
      const row = db.get<{ figures: string }>(sql`SELECT figures FROM message_figures WHERE id=${z.object({ id }).parse(data).id}`);
      return row ? JSON.parse(row.figures) : [];
    }
    case 'state': {
      const plans = organizationPlans();
      const data = state();
      const folders = courseFolders();
      for (const course of data.courses) course.folder = folders.get(course.id);
      return { ...data, materials: listMaterials(), ...(plans.length ? { plans } : {}) };
    }
    case 'propose_thread_organization':
      return proposeOrganization(data);
    case 'review_thread_organization':
      return reviewOrganization(data);
    case 'save_material':
      return saveMaterial(data);
    case 'organize_material':
      return organizeMaterial(data);
    case 'save_text_material':
      return saveTextMaterial(data);
    case 'list_materials': {
      const { courseId } = tools.list_materials.inputSchema.parse(data);
      return listMaterials(courseId);
    }
    case 'read_material':
      return readMaterial(data);
    case 'set_history_sync': {
      const { threadId, provider, enabled } = z.object({ ...thread, provider: z.enum(webProviders).default('chatgpt-web'), enabled: z.boolean() }).parse(data);
      if (!db.run(sql`UPDATE web_history SET auto_sync=${+enabled} WHERE provider=${provider} AND thread_id=${threadId}`).changes)
        throw Error('请先导入此对话');
      return { id: threadId };
    }
    case 'delete_material': {
      const { id } = z.object({ id: z.uuid() }).parse(data);
      db.run(sql`DELETE FROM course_materials WHERE id=${id}`);
      return { id };
    }
    case 'list_course_tree': {
      const { includeUnfiled } = tools.list_course_tree.inputSchema.parse(data);
      const { courses, threads } = state();
      const byParent = Map.groupBy(threads, (t) => t.parentId);
      const summaries = (parentId: string | null) =>
        (byParent.get(parentId) ?? []).map(({ id, title, pinned, messages }) => ({ id, title, pinned, messageCount: messages.length }));
      return {
        courses: courses.map((c) => ({
          ...c, threads: summaries(c.id),
          chapters: c.chapters.map((ch) => ({
            ...ch, threads: summaries(ch.id),
            sections: ch.sections.map((s) => ({ ...s, threads: summaries(s.id) })),
          })),
        })),
        unfiled: includeUnfiled ? summaries(null) : undefined,
      };
    }
    case 'get_thread_messages': {
      const { threadId, onlyInContext } = tools.get_thread_messages.inputSchema.parse(data);
      requireThread(threadId);
      return messages(threadId, onlyInContext);
    }
    case 'search_knowledge_base': {
      const { query, limit } = tools.search_knowledge_base.inputSchema.parse(data);
      return search(query, limit);
    }
    case 'create_or_update_hierarchy':
      return hierarchy(data);
    case 'create_folder': {
      const input = tools.create_or_update_hierarchy.inputSchema.parse(data);
      if (input.id || input.level === 'section') throw Error('无效目录');
      const parent = hierarchy(input);
      const chapter = input.level === 'course' ? hierarchy({ level: 'chapter', parentId: parent.id, title: '绪论与核心概念', code: '第一章' }) : parent;
      const section = hierarchy({ level: 'section', parentId: chapter.id, title: '导论', code: input.level === 'course' ? '1.1' : '1' });
      return { courseId: input.level === 'course' ? parent.id : input.parentId, sectionId: section.id };
    }
    case 'move_node': {
      const { kind, id, targetParentId: p } = tools.move_node.inputSchema.parse(data);
      if (kind !== 'thread' && !p) throw Error('章节和小节需要父节点');
      let assignment;
      if (kind === 'chapter') assignment = sql`course_id=${p}`;
      else if (kind === 'section') assignment = sql`chapter_id=${p}`;
      else {
        const { courseId, chapterId, sectionId } = threadLocation(p);
        assignment = sql`course_id=${courseId},chapter_id=${chapterId},section_id=${sectionId}`;
      }
      if (!db.run(sql`UPDATE ${table[kind]} SET ${assignment} WHERE id=${id}`).changes) throw Error('节点不存在');
      return { id };
    }
    case 'delete': {
      const { kind, id } = node.parse(data);
      if (kind === 'thread' && (isBusy(id, true) || isBusy(id, false))) throw Error('请等待当前回复完成');
      db.run(sql`DELETE FROM ${table[kind]} WHERE id=${id}`);
      return { id };
    }
    case 'pin': {
      const { kind, id } = node.parse(data);
      if (kind !== 'section' && kind !== 'thread') throw Error('不支持置顶');
      db.run(sql`UPDATE ${table[kind]} SET pinned=NOT pinned WHERE id=${id}`);
      return { id };
    }
    case 'rename':
    case 'rename_thread': {
      const { threadId, title } = z.object({ ...thread, title: id }).parse(data);
      requireThread(threadId);
      db.run(sql`UPDATE threads SET title=${title} WHERE id=${threadId}`);
      return { id: threadId };
    }
    case 'create_thread': {
      const input = z
        .object({ parentId: id.nullable().optional(), sectionId: id.nullable().optional(), title: id })
        .parse(data);
      return { id: createThread(input.parentId ?? input.sectionId ?? null, input.title) };
    }
    case 'set_message_context_flag': {
      const input = z
        .object({ ...thread, messageId: id.optional(), messageIds: z.array(id).min(1).optional(), includedInContext: z.boolean() })
        .refine((v) => !!(v.messageId || v.messageIds?.length), '缺少消息 ID')
        .parse(data);
      const { threadId, includedInContext } = input;
      if (isBusy(threadId, false)) throw Error('请等当前回复完成后再修改上下文');
      const targetIds = input.messageIds ?? [input.messageId!];
      const byId = new Map(messages(threadId).map((t) => [t.id, t]));
      let changed = false;
      for (const messageId of targetIds) {
        const m = byId.get(messageId);
        if (!m) throw Error('对话中没有此消息');
        if (m.includedInContext !== includedInContext) {
          db.run(sql`UPDATE messages SET included_in_context=${+includedInContext} WHERE id=${messageId}`);
          changed = true;
        }
      }
      if (changed) reseed(threadId);
      return { id: targetIds[0] };
    }
    case 'update_message_content':
    case 'upsert_inline_annotation': {
      const input = tools[name].inputSchema.parse(data);
      const { threadId, messageId } = input;
      if (isBusy(threadId, false) && !('note' in input)) throw Error('请等当前回复完成后再修改上下文');
      const turns = messages(threadId);
      const m = turns.find((t) => t.id === messageId);
      if (!m) throw Error('对话中没有此消息');
      const { expectedContent } = z.object({ expectedContent: z.string().optional() }).parse(data);
      if (expectedContent !== undefined && expectedContent !== (m.editedContent ?? m.rawContent))
        throw Error('消息已更新，未覆盖新的内容，请重新选择');
      if ('editedContent' in input) {
        const edit = input.editedContent === m.rawContent ? null : input.editedContent;
        if (edit !== m.editedContent) {
          db.run(sql`UPDATE messages SET edited_content=${edit} WHERE id=${messageId}`);
          markEdit(threadId, m, m === turns.filter((t) => t.includedInContext).at(-1), edit ?? m.rawContent);
        }
      } else {
        const notes = m.annotations ?? [];
        const current = notes.find((a) => a.anchorText === input.anchorText);
        if (current) current.note = input.note;
        else notes.push({ id: crypto.randomUUID(), anchorText: input.anchorText, note: input.note });
        db.run(sql`UPDATE messages SET annotations_json=${JSON.stringify(notes)} WHERE id=${messageId}`);
      }
      return { id: messageId };
    }
    case 'clear_side':
    case 'promote_side': {
      const { threadId } = z.object(thread).parse(data);
      requireThread(threadId);
      if (isBusy(threadId, true)) throw Error('旁路对话正在生成');
      let target = threadId;
      if (name === 'promote_side') {
        const turns = sideTurns(threadId);
        if (!turns.length) throw Error('旁路对话为空');
        const row = db.get<{ parentId: string | null }>(sql`SELECT coalesce(section_id,chapter_id,course_id) parentId FROM threads WHERE id=${threadId}`);
        target = createThread(row.parentId, turns[0].content.slice(0, 24));
        for (const m of turns)
          addMessage(target, { role: m.role, provider: m.provider, model: m.model, rawContent: m.quote ? `「${m.quote.text}」\n${m.content}` : m.content });
        reseed(target);
        const groupId =
          db.get<{ g: string | null }>(sql`SELECT side_group_id g FROM side_context WHERE thread_id=${threadId}`)?.g ??
          db.get<{ g: string | null }>(sql`SELECT side_group_id g FROM messages WHERE thread_id=${threadId} AND from_side_chat=1 AND included_in_context=0 ORDER BY sort_order DESC LIMIT 1`)?.g;
        if (groupId) db.run(sql`DELETE FROM messages WHERE thread_id=${threadId} AND side_group_id=${groupId} AND included_in_context=0`);
      }
      db.run(sql`DELETE FROM side_context WHERE thread_id=${threadId}`);
      db.run(sql`DELETE FROM side_chat_messages WHERE thread_id=${threadId}`);
      return { id: target };
    }
    case 'adopt': {
      const { threadId, prompt, chosenContent, provider, model, attachmentNames: names } = z
        .object({ ...thread, prompt: id, attachmentNames, chosenContent: id, provider: z.enum([...webProviders, 'merged']), model: z.string().max(120).optional() })
        .parse(data);
      requireThread(threadId);
      if (isBusy(threadId, false)) throw Error('请等待当前回复完成');
      addMessage(threadId, { role: 'user', rawContent: prompt, attachmentNames: names });
      addMessage(threadId, { role: 'assistant', rawContent: chosenContent, provider, model });
      reseed(threadId);
      return { id: threadId };
    }
    default:
      throw Error('未知操作');
  }
}
