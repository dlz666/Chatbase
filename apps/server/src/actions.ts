import { isBusy, markEdit, reseed } from './syncEngine.ts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { tools, id, thread } from '../../../shared/tools.ts';
import {
  db,
  createThread,
  courseFor,
  messages,
  search,
  state,
  sideTurns,
  addMessage,
} from './db.ts';

const table = {
  course: sql`courses`,
  chapter: sql`chapters`,
  section: sql`sections`,
  thread: sql`threads`,
};
const node = z.object({ kind: z.enum(['course', 'chapter', 'section', 'thread']), id });
export const reads = new Set([
  'state',
  'figures',
  'list_course_tree',
  'get_thread_messages',
  'search_knowledge_base',
]);

export function requireThread(threadId: string) {
  if (!db.get(sql`SELECT 1 FROM threads WHERE id=${threadId}`)) throw Error('对话不存在');
}

function hierarchy(data: unknown) {
  const {
    level,
    id: existing,
    parentId,
    code,
    title,
    description,
  } = tools.create_or_update_hierarchy.inputSchema.parse(data);
  const key = existing ?? crypto.randomUUID();
  if (existing) {
    const fields =
      level === 'course'
        ? sql`subtitle=coalesce(${description ?? null},subtitle)`
        : sql`code=coalesce(${code ?? null},code)${level === 'section' ? sql`,description=coalesce(${description ?? null},description)` : sql``}`;
    if (!db.run(sql`UPDATE ${table[level]} SET title=${title},${fields} WHERE id=${key}`).changes)
      throw Error('节点不存在');
  } else {
    const order = sql`(SELECT coalesce(max(sort_order),-1)+1 FROM ${table[level]})`;
    if (level === 'course')
      db.run(
        sql`INSERT INTO courses VALUES (${key},${title},${description ?? ''},${order},${Date.now()})`
      );
    else if (!parentId) throw Error('需要指定父节点');
    else if (level === 'chapter')
      db.run(sql`INSERT INTO chapters VALUES (${key},${parentId},${code ?? ''},${title},${order})`);
    else
      db.run(
        sql`INSERT INTO sections VALUES (${key},${parentId},${code ?? ''},${title},${description ?? ''},0,${order})`
      );
  }
  return { id: key };
}

export function action(name: string, data: unknown): unknown {
  switch (name) {
    case 'figures': {
      const key = z.object({ id }).parse(data).id;
      const row = db.get<{ figures: string }>(
        sql`SELECT figures FROM message_figures WHERE id=${key}`
      );
      return row ? JSON.parse(row.figures) : [];
    }
    case 'state':
      return state();
    case 'list_course_tree': {
      const { includeUnfiled } = tools.list_course_tree.inputSchema.parse(data);
      const { courses, threads } = state();
      const summaries = (sectionId: string | null) =>
        threads
          .filter((t) => t.sectionId === sectionId)
          .map(({ id, title, pinned, messages }) => ({
            id,
            title,
            pinned,
            messageCount: messages.length,
          }));
      return {
        courses: courses.map((c) => ({
          ...c,
          chapters: c.chapters.map((ch) => ({
            ...ch,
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
      // The UI opens a starter section immediately after creating a course or chapter.
      const input = tools.create_or_update_hierarchy.inputSchema.parse(data);
      if (input.id || input.level === 'section') throw Error('无效目录');
      const parent = hierarchy(input);
      const chapter =
        input.level === 'course'
          ? hierarchy({
              level: 'chapter',
              parentId: parent.id,
              title: '绪论与核心概念',
              code: '第一章',
            })
          : parent;
      const section = hierarchy({
        level: 'section',
        parentId: chapter.id,
        title: '导论',
        code: input.level === 'course' ? '1.1' : '1',
      });
      return {
        courseId: input.level === 'course' ? parent.id : input.parentId,
        sectionId: section.id,
      };
    }
    case 'move_node': {
      const { kind, id, targetParentId: p } = tools.move_node.inputSchema.parse(data);
      if (kind !== 'thread' && !p) throw Error('章节和小节需要父节点');
      const assignment =
        kind === 'chapter'
          ? sql`course_id=${p}`
          : kind === 'section'
            ? sql`chapter_id=${p}`
            : sql`section_id=${p},course_id=${courseFor(p)}`;
      if (!db.run(sql`UPDATE ${table[kind]} SET ${assignment} WHERE id=${id}`).changes)
        throw Error('节点不存在');
      return { id };
    }
    case 'delete': {
      const { kind, id } = node.parse(data);
      if (kind === 'thread' && (isBusy(id, true) || isBusy(id, false)))
        throw Error('请等待当前回复完成');
      if (kind === 'course' && !db.get(sql`SELECT 1 FROM courses WHERE id!=${id}`))
        throw Error('请至少保留一门课程');
      db.run(sql`DELETE FROM ${table[kind]} WHERE id=${id}`);
      return { id };
    }
    case 'pin': {
      const { kind, id } = node.parse(data);
      if (kind !== 'section' && kind !== 'thread') throw Error('不支持置顶');
      db.run(sql`UPDATE ${table[kind]} SET pinned=NOT pinned WHERE id=${id}`);
      return { id };
    }
    case 'rename': {
      const input = z.object({ ...thread, title: id }).parse(data);
      db.run(sql`UPDATE threads SET title=${input.title} WHERE id=${input.threadId}`);
      return { id: input.threadId };
    }
    case 'create_thread': {
      const { sectionId, title } = z.object({ sectionId: id.nullable(), title: id }).parse(data);
      return { id: createThread(sectionId, title) };
    }
    case 'update_message_content':
    case 'set_message_context_flag':
    case 'upsert_inline_annotation': {
      const input = tools[name].inputSchema.parse(data);
      const { threadId, messageId } = input;
      if (isBusy(threadId, false) && !('note' in input))
        throw Error('请等当前回复完成后再修改上下文');
      const turns = messages(threadId);
      const m = turns.find((t) => t.id === messageId);
      if (!m) throw Error('对话中没有此消息');
      if ('editedContent' in input) {
        const edit = input.editedContent === m.rawContent ? null : input.editedContent;
        if (edit !== m.editedContent) {
          db.run(sql`UPDATE messages SET edited_content=${edit} WHERE id=${messageId}`);
          const lastInContext = turns.filter((t) => t.includedInContext).at(-1);
          markEdit(threadId, m, m === lastInContext, edit ?? m.rawContent);
        }
      } else if ('includedInContext' in input) {
        if (m.includedInContext !== input.includedInContext) {
          db.run(
            sql`UPDATE messages SET included_in_context=${+input.includedInContext} WHERE id=${messageId}`
          );
          reseed(threadId);
        }
      } else {
        const { anchorText, note } = input;
        const notes = m.annotations ?? [];
        const current = notes.find((a) => a.anchorText === anchorText);
        if (current) current.note = note;
        else notes.push({ id: crypto.randomUUID(), anchorText, note });
        db.run(
          sql`UPDATE messages SET annotations_json=${JSON.stringify(notes)} WHERE id=${messageId}`
        );
      }
      return { id: messageId };
    }
    case 'clear_side':
    case 'promote_side': {
      const { threadId } = z.object(thread).parse(data);
      requireThread(threadId);
      if (isBusy(threadId, true)) throw Error('旁路对话正在生成');
      let target = threadId;
      const sideMeta = db.get<{ sideGroupId: string | null }>(
        sql`SELECT side_group_id sideGroupId FROM side_context WHERE thread_id=${threadId}`
      );
      if (name === 'promote_side') {
        const turns = sideTurns(threadId);
        if (!turns.length) throw Error('旁路对话为空');
        const row = db.get<{ section_id: string | null }>(
          sql`SELECT section_id FROM threads WHERE id=${threadId}`
        );
        target = createThread(row.section_id, turns[0].content.slice(0, 24));
        for (const m of turns)
          addMessage(target, {
            role: m.role,
            provider: m.provider,
            model: m.model,
            rawContent: m.quote ? '「' + m.quote.text + '」\n' + m.content : m.content,
          });
        reseed(target);
        // Remove the folded non-context copy from the original thread since it was promoted to its own thread
        const groupId =
          sideMeta?.sideGroupId ??
          db.get<{ sideGroupId: string | null }>(
            sql`SELECT side_group_id sideGroupId FROM messages
              WHERE thread_id=${threadId} AND from_side_chat=1 AND included_in_context=0
              ORDER BY sort_order DESC LIMIT 1`
          )?.sideGroupId;
        if (groupId) {
          db.run(
            sql`DELETE FROM messages WHERE thread_id=${threadId} AND side_group_id=${groupId} AND included_in_context=0`
          );
        }
      }
      // Note: clear_side only resets the active right-drawer session; archived folded turns in `messages` are preserved!
      db.run(sql`DELETE FROM side_context WHERE thread_id=${threadId}`);
      db.run(sql`DELETE FROM side_chat_messages WHERE thread_id=${threadId}`);
      return { id: target };
    }
    case 'adopt': {
      const { threadId, prompt, chosenContent, provider, model } = z
        .object({
          ...thread,
          prompt: id,
          chosenContent: id,
          provider: z.enum(['chatgpt-web', 'gemini-web', 'merged']),
          model: z.string().max(120).optional(),
        })
        .parse(data);
      requireThread(threadId);
      if (isBusy(threadId, false)) throw Error('请等待当前回复完成');
      addMessage(threadId, { role: 'user', rawContent: prompt });
      addMessage(threadId, { role: 'assistant', rawContent: chosenContent, provider, model });
      reseed(threadId);
      return { id: threadId };
    }
    default:
      throw Error('未知操作');
  }
}
