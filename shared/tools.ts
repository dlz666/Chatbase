import { z } from 'zod';

export const id = z.string().trim().min(1);
export const thread = { threadId: id };
const message = { ...thread, messageId: id };

export const tools = {
  list_course_tree: {
    description: '列出课程、章节、小节和对话摘要，可附带未归档对话。',
    inputSchema: z.object({ includeUnfiled: z.boolean().optional() }),
  },
  create_or_update_hierarchy: {
    description: '创建或修改课程、章节或小节。修改时提供 id，新建下级节点时提供 parentId。',
    inputSchema: z.object({
      level: z.enum(['course', 'chapter', 'section']),
      id: id.optional(),
      parentId: id.optional(),
      code: z.string().optional(),
      title: id,
      description: z.string().optional(),
    }),
  },
  move_node: {
    description: '移动章节、小节或对话到目标父节点。对话的目标为 null 时移至未归档。',
    inputSchema: z.object({
      kind: z.enum(['chapter', 'section', 'thread']),
      id,
      targetParentId: id.nullable(),
    }),
  },
  get_thread_messages: {
    description: '按顺序读取对话消息，可仅返回参与上下文的消息。',
    inputSchema: z.object({ ...thread, onlyInContext: z.boolean().optional() }),
  },
  update_message_content: {
    description: '修订消息并更新同步策略。传入 null 恢复原文。',
    inputSchema: z.object({ ...message, editedContent: z.string().nullable() }),
  },
  set_message_context_flag: {
    description: '将消息移出或重新纳入后续上下文。',
    inputSchema: z.object({ ...message, includedInContext: z.boolean() }),
  },
  upsert_inline_annotation: {
    description: '为消息中的锚点文字添加或更新批注。',
    inputSchema: z.object({ ...message, anchorText: id, note: id }),
  },
  search_knowledge_base: {
    description: '按对话标题、当前正文或 LaTeX 片段全文搜索。',
    inputSchema: z.object({ query: id, limit: z.number().int().min(1).max(200).optional() }),
  },
};
