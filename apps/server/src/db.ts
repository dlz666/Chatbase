import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { sql } from 'drizzle-orm';
import { conversationPrefix, type Provider } from '../../../shared/bridge.ts';
import type { ConversationThread, CourseNode, ChapterNode, SectionNode, MessageNode, SideChatTurn } from '../../web/src/types/study.ts';

const dbPath = process.env.CHATBASE_DB ?? fileURLToPath(new URL('../../../data/chatbase.db', import.meta.url));
mkdirSync(dirname(dbPath), { recursive: true });
const sqlite = new Database(dbPath);
sqlite.pragma('foreign_keys=ON');
sqlite.pragma('journal_mode=WAL');
export const db = drizzle(sqlite);
sqlite.transaction(() => {
  const hasTable = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  const migrate = !hasTable.get('web_history') && hasTable.get('chatgpt_history');
  sqlite.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
  if (migrate) sqlite.exec(`INSERT INTO web_history(provider,remote_id,thread_id,turn_keys,auto_sync)
    SELECT 'chatgpt-web',remote_id,thread_id,turn_keys,auto_sync FROM chatgpt_history`);
})();

function ensureColumn(table: string, column: string, def: string): boolean {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return false;
  sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  return true;
}

const MIGRATIONS: [string, string, string][] = [
  ['threads', 'deepseek_conv_id', 'TEXT'],
  ['threads', 'doubao_conv_id', 'TEXT'],
  ['threads', 'qianwen_conv_id', 'TEXT'],
  ['threads', 'chapter_id', 'TEXT REFERENCES chapters ON DELETE SET NULL'],
  ['messages', 'model', 'TEXT'],
  ['messages', 'attachment_names', 'TEXT'],
  ['side_chat_messages', 'model', 'TEXT'],
  ['messages', 'from_side_chat', 'INTEGER NOT NULL DEFAULT 0'],
  ['messages', 'side_group_id', 'TEXT'],
  ['side_context', 'provider', 'TEXT'],
  ['side_context', 'remote_id', 'TEXT'],
  ['side_context', 'side_group_id', 'TEXT'],
];
let addedFromSideCol = false;
for (const [t, c, d] of MIGRATIONS) {
  if (ensureColumn(t, c, d) && t === 'messages' && c === 'from_side_chat') addedFromSideCol = true;
}

export function addMessage(threadId: string, m: Pick<MessageNode, 'role' | 'rawContent'> & Partial<MessageNode>, at = Date.now()) {
  const id = m.id ?? crypto.randomUUID();
  db.run(sql`INSERT INTO messages(
    id,thread_id,role,provider,model,raw_content,edited_content,attachment_names,
    included_in_context,from_side_chat,side_group_id,visual_widget_json,annotations_json,sort_order,created_at
  ) VALUES (${id},${threadId},${m.role},${m.provider ?? null},${m.model ?? null},
    ${m.rawContent},${m.editedContent ?? null},${JSON.stringify(m.attachmentNames) ?? null},${Number(m.includedInContext ?? true)},
    ${Number(!!m.fromSideChat)},${m.sideGroupId ?? null},
    ${JSON.stringify(m.visualWidget) ?? null},${JSON.stringify(m.annotations) ?? null},
    (SELECT coalesce(max(sort_order),-1)+1 FROM messages WHERE thread_id=${threadId}),${at})`);
  return id;
}

const archiveSideTurn = (
  threadId: string,
  turn: { role: 'user' | 'assistant'; provider?: MessageNode['provider']; model?: string; content: string; quote?: { text: string } },
  sideGroupId: string,
  at: number
) =>
  addMessage(
    threadId,
    {
      role: turn.role,
      provider: turn.provider,
      model: turn.model,
      rawContent: turn.quote ? `> 「${turn.quote.text}」\n\n${turn.content}` : turn.content,
      includedInContext: false,
      fromSideChat: true,
      sideGroupId,
    },
    at
  );

if (addedFromSideCol) {
  const existing = sqlite
    .prepare('SELECT thread_id, role, provider, model, content, quote_json, created_at FROM side_chat_messages ORDER BY thread_id, created_at, rowid')
    .all() as { thread_id: string; role: 'user' | 'assistant'; provider: MessageNode['provider'] | null; model: string | null; content: string; quote_json: string | null; created_at: number }[];
  if (existing.length) {
    const groups = new Map<string, string>();
    db.transaction(() => {
      for (const s of existing) {
        let groupId = groups.get(s.thread_id);
        if (!groupId) {
          groupId = crypto.randomUUID();
          groups.set(s.thread_id, groupId);
          db.run(sql`UPDATE side_context SET side_group_id=${groupId} WHERE thread_id=${s.thread_id} AND side_group_id IS NULL`);
        }
        archiveSideTurn(
          s.thread_id,
          { role: s.role, provider: s.provider ?? undefined, model: s.model ?? undefined, content: s.content, quote: s.quote_json ? JSON.parse(s.quote_json) : undefined },
          groupId,
          s.created_at
        );
      }
    });
  }
}

export function saveFigures(messageId: string, figures?: import('../../../shared/bridge.ts').Figure[]) {
  if (!figures?.length) return;
  db.run(sql`INSERT OR REPLACE INTO message_figures VALUES (${crypto.randomUUID()},${messageId},${JSON.stringify(figures)})`);
}

export function addSide(threadId: string, turn: Omit<SideChatTurn, 'id'> & { id?: string }, at = Date.now()) {
  db.run(sql`INSERT INTO side_chat_messages(id,thread_id,role,provider,model,content,quote_json,created_at)
    VALUES (${turn.id ?? crypto.randomUUID()},${threadId},${turn.role},${turn.provider ?? null},${turn.model ?? null},${turn.content},${JSON.stringify(turn.quote) ?? null},${at})`);
}

export function createCourse(title: string, subtitle = '') {
  const id = crypto.randomUUID();
  db.run(sql`INSERT INTO courses (id,title,subtitle,sort_order,created_at)
    VALUES (${id},${title},${subtitle},(SELECT coalesce(max(sort_order),-1)+1 FROM courses),${Date.now()})`);
  return id;
}

export function threadLocation(parentId: string | null) {
  if (!parentId) return { courseId: null, chapterId: null, sectionId: null };
  const row = db.get<{ courseId: string; chapterId: string | null; sectionId: string | null }>(sql`
    SELECT c.course_id courseId, NULL chapterId, s.id sectionId
      FROM sections s JOIN chapters c ON s.chapter_id=c.id WHERE s.id=${parentId}
    UNION ALL SELECT course_id, id, NULL FROM chapters WHERE id=${parentId}
    UNION ALL SELECT id, NULL, NULL FROM courses WHERE id=${parentId}`);
  if (!row) throw Error('目标目录不存在');
  return row;
}

export function createThread(parentId: string | null, title: string, id: string = crypto.randomUUID(), at = Date.now(), pinned = false) {
  const { courseId, chapterId, sectionId } = threadLocation(parentId);
  db.run(sql`INSERT INTO threads(id,course_id,chapter_id,section_id,title,pinned,created_at,updated_at)
    VALUES (${id},${courseId},${chapterId},${sectionId},${title},${+pinned},${at},${at})`);
  return id;
}

const clock = (at: number) => new Date(at).toTimeString().slice(0, 5);

export function messages(threadId?: string, onlyInContext = false) {
  return db
    .all<MessageNode & { threadId: string; at: number; widget: string | null; notes: string | null; files: string | null }>(sql`
      SELECT m.id,mf.id figureSetId,m.thread_id threadId,m.role,m.provider,m.model,
        m.raw_content rawContent,m.edited_content editedContent,m.attachment_names files,m.included_in_context includedInContext,
        m.from_side_chat fromSideChat,m.side_group_id sideGroupId,m.visual_widget_json widget,m.annotations_json notes,m.created_at at
      FROM messages m LEFT JOIN message_figures mf ON mf.message_id=m.id
      WHERE ${threadId ? sql`m.thread_id=${threadId}` : sql`1`} ${onlyInContext ? sql`AND m.included_in_context=1` : sql``}
      ORDER BY m.thread_id,m.sort_order`)
    .map(({ widget, notes, files, at, ...m }) => ({
      ...m,
      attachmentNames: files ? JSON.parse(files) : undefined,
      provider: m.provider ?? undefined,
      model: m.model ?? undefined,
      includedInContext: !!m.includedInContext,
      fromSideChat: !!m.fromSideChat,
      sideGroupId: m.sideGroupId ?? undefined,
      timestamp: clock(at),
      visualWidget: widget ? JSON.parse(widget) : undefined,
      annotations: notes ? JSON.parse(notes) : undefined,
    }) as MessageNode & { threadId: string });
}

export function sideTurns(threadId?: string) {
  return db
    .all<SideChatTurn & { threadId: string; at: number; quoteJson: string | null }>(sql`
      SELECT id,thread_id threadId,role,provider,model,content,quote_json quoteJson,created_at at
      FROM side_chat_messages ${threadId ? sql`WHERE thread_id=${threadId}` : sql``} ORDER BY created_at,rowid`)
    .map(({ at, quoteJson, ...m }) => ({
      ...m,
      provider: m.provider ?? undefined,
      model: m.model ?? undefined,
      timestamp: clock(at),
      quote: quoteJson ? JSON.parse(quoteJson) : undefined,
    }));
}

export function state() {
  const sections = db.all<SectionNode & { chapterId: string }>(sql`SELECT id,chapter_id chapterId,code,title,description,pinned FROM sections ORDER BY sort_order,rowid`);
  const chapters = db.all<ChapterNode & { courseId: string }>(sql`SELECT id,course_id courseId,code,title FROM chapters ORDER BY sort_order,rowid`);
  const courses = db.all<CourseNode>(sql`SELECT id,title,subtitle FROM courses ORDER BY sort_order,rowid`);
  for (const s of sections) s.pinned = !!s.pinned;
  for (const ch of chapters) ch.sections = sections.filter((s) => s.chapterId === ch.id);
  for (const c of courses) c.chapters = chapters.filter((ch) => ch.courseId === c.id);
  const today = new Date();
  const midnight = today.setHours(0, 0, 0, 0);
  const yesterday = today.setDate(today.getDate() - 1);
  const all = Map.groupBy(messages(), (m) => m.threadId);
  const side = Map.groupBy(sideTurns(), (m) => m.threadId);
  const threads = db
    .all<ConversationThread & { at: number; gpt: string | null; gemini: string | null; claude: string | null; deepseek: string | null; doubao: string | null; qianwen: string | null }>(sql`
      SELECT id,title,pinned,course_id courseId,section_id sectionId,coalesce(section_id,chapter_id,course_id) parentId,
        chatgpt_conv_id gpt,gemini_conv_id gemini,claude_conv_id claude,
        deepseek_conv_id deepseek,doubao_conv_id doubao,qianwen_conv_id qianwen,sync_strategy syncStrategy,updated_at at
      FROM threads ORDER BY updated_at DESC,rowid DESC`)
    .map(({ at, gpt, gemini, claude, deepseek, doubao, qianwen, ...t }): ConversationThread => {
      const bindings: Record<Provider, string | null> = {
        'chatgpt-web': gpt, 'gemini-web': gemini, 'claude-web': claude,
        'deepseek-web': deepseek, 'doubao-web': doubao, 'qianwen-web': qianwen,
      };
      const originals = (Object.keys(bindings) as Provider[]).flatMap((provider) => {
        const id = bindings[provider];
        return id && /^[\w-]{1,160}$/.test(id) ? [{ provider, url: conversationPrefix[provider] + id }] : [];
      });
      return {
        ...t,
        pinned: !!t.pinned,
        originals,
        hasChatGPTSession: originals.some((link) => link.provider === 'chatgpt-web'),
        messages: all.get(t.id) ?? [],
        sideChatMessages: side.get(t.id) ?? [],
        timeBucket: at >= midnight ? '今天' : at >= yesterday ? '昨天' : '本周早些时候',
        updatedAt: at >= midnight ? clock(at) : new Date(at).toLocaleDateString('zh-CN'),
      };
    });
  return { courses, threads };
}

export function search(query: string, limit = 50) {
  const match =
    [...query].length >= 3
      ? sql`messages_fts MATCH ${'"' + query.replaceAll('"', '""') + '"'}`
      : sql`instr(lower(title),lower(${query})) OR instr(lower(content),lower(${query}))`;
  return db.all(sql`
    SELECT thread_id threadId,message_id messageId,title,substr(content,max(1,instr(lower(content),lower(${query}))-35),140) excerpt
    FROM messages_fts WHERE ${match}
    UNION ALL SELECT id,NULL,title,'' FROM threads t WHERE instr(lower(title),lower(${query}))
      AND NOT EXISTS(SELECT 1 FROM messages WHERE thread_id=t.id) LIMIT ${limit}`);
}
