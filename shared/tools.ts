import { modelPickerProviders, webProviders } from './bridge.ts';
import { z } from 'zod';

export const id = z.string().trim().min(1);
export const thread = { threadId: id };
const message = { ...thread, messageId: id };
const webProvider = z.enum(webProviders);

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
  propose_thread_organization: {
    description: '批量整理对话时优先使用。提交移动或重命名方案，用户在 Chatbase 的 Pi MCP 面板预览、应用或撤销。仅提案，不立即修改。省略 targetParentId 保持目录，null 移至未归档。',
    inputSchema: z.object({
      changes: z.array(z.object({ ...thread, title: id.optional(), targetParentId: id.nullable().optional() })).min(1).max(100),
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
  create_thread: {
    description: '在指定课程、章节、小节或未归档（parentId 为 null 或省略）下新建一条对话，返回新建对话 id。',
    inputSchema: z.object({
      parentId: id.nullable().optional(),
      title: id,
    }),
  },
  rename_thread: {
    description: '修改指定对话的标题。',
    inputSchema: z.object({ ...thread, title: id }),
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
  list_materials: {
    description: '列出已上传的课程附件。省略 courseId 返回全部，传 null 返回未归档附件。查找磁盘上的课程笔记和讲义请使用 list_library_files。',
    inputSchema: z.object({ courseId: id.nullable().optional() }),
  },
  list_library_files: {
    description: '浏览用户设置的本地资料库目录。无参数列出根目录，path 为相对目录。query 按文件名或目录名递归搜索，recursive 可列出所有子目录内容。用 nextOffset 翻页，返回的 path 可交给 read_library_file。',
    inputSchema: z.object({
      path: z.string().max(4096).optional(),
      query: z.string().trim().min(1).max(255).optional(),
      recursive: z.boolean().optional(),
      offset: z.number().int().nonnegative().optional(),
      limit: z.number().int().min(1).max(300).optional(),
    }),
  },
  read_library_file: {
    description: '只读访问资料库，path 使用 list_library_files 返回的相对路径。文本和代码用 nextOffset 继续，PDF 用 page（从 1 开始）和 pageCount 分页。常见图片直接返回。其他文件返回本机路径，format=bytes 可分块读取 Base64。offset 和 maxBytes 以字节计。',
    inputSchema: z.object({
      path: z.string().min(1).max(4096),
      format: z.enum(['auto', 'bytes']).optional(),
      offset: z.number().int().nonnegative().optional(),
      maxBytes: z.number().int().min(16).max(128_000).optional(),
      page: z.number().int().positive().optional(),
      pageCount: z.number().int().min(1).max(20).optional(),
    }),
  },
  read_material: {
    description: '读取指定课程资料。文本/Markdown/代码资料直接返回正文；PDF 或图片等二进制资料会导出到本地临时路径并返回 tempFilePath。',
    inputSchema: z.object({
      id: z.uuid(),
      maxChars: z.number().int().min(100).max(200000).optional(),
    }),
  },
  organize_material: {
    description: '重命名或移动已有课程资料，保留原文件内容和资料 ID。省略 courseId 保持原课程，传 null 转到未归档。',
    inputSchema: z.object({
      id: z.uuid(),
      name: z.string().trim().min(1).max(255).optional(),
      courseId: id.nullable().optional(),
    }),
  },
  save_text_material: {
    description: '将文本或 Markdown 笔记保存为指定课程（或 null 未归档）的课程资料库文件。',
    inputSchema: z.object({
      courseId: id.nullable(),
      name: id,
      content: z.string().min(1),
      mime: z.string().max(128).optional(),
    }),
  },
  list_web_models: {
    description: '读取已连接网页桥接中指定网页端 AI（ChatGPT / Gemini / Claude）当前可用的模型与思考等级列表。',
    inputSchema: z.object({ provider: z.enum(modelPickerProviders) }),
  },
  ask_web_ai: {
    description:
      '通过网页桥接向指定网页端 AI（ChatGPT / Gemini / Claude / DeepSeek / 豆包 / 千问）发送问题并写入目标对话，等待完整回复后返回最新助手消息。DeepSeek、豆包和千问沿用网页设置，请省略 model 和 thinkingLevel。',
    inputSchema: z.object({
      ...thread,
      provider: webProvider,
      content: id,
      model: z.string().trim().min(1).max(120).optional(),
      thinkingLevel: z.string().trim().min(1).max(60).optional(),
      side: z.boolean().optional(),
      temporary: z.boolean().optional(),
      materialIds: z.array(z.uuid()).max(5).optional(),
    }),
  },
  recapture_latest_reply: {
    description: '重新从 ChatGPT 原网页采集目标对话最后一条未修订助手回复的完整图文和交互快照。',
    inputSchema: z.object(message),
  },
};
