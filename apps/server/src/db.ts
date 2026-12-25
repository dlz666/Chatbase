import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { sql } from 'drizzle-orm';
import { INITIAL_COURSES, INITIAL_THREADS } from '../../web/src/data/mockStudyData.ts';
import type {
  ConversationThread,
  CourseNode,
  ChapterNode,
  SectionNode,
  MessageNode,
  SideChatTurn,
} from '../../web/src/types/study.ts';

const path =
  process.env.CHATBASE_DB ?? fileURLToPath(new URL('../../../data/chatbase.db', import.meta.url));
mkdirSync(dirname(path), { recursive: true });
const sqlite = new Database(path);
sqlite.pragma('foreign_keys=ON');
sqlite.pragma('journal_mode=WAL');
export const db = drizzle(sqlite);
sqlite.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));

// Safe additive migrations for existing SQLite databases
for (const tbl of ['messages', 'side_chat_messages'] as const) {
  const cols = sqlite.prepare(`PRAGMA table_info(${tbl})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === 'model')) {
    sqlite.exec(`ALTER TABLE ${tbl} ADD COLUMN model TEXT`);
  }
}

const msgCols = sqlite.prepare('PRAGMA table_info(messages)').all() as { name: string }[];
const addedFromSideCol = !msgCols.some((c) => c.name === 'from_side_chat');
if (addedFromSideCol) {
  sqlite.exec('ALTER TABLE messages ADD COLUMN from_side_chat INTEGER NOT NULL DEFAULT 0');
}
if (!msgCols.some((c) => c.name === 'side_group_id')) {
  sqlite.exec('ALTER TABLE messages ADD COLUMN side_group_id TEXT');
}

const sideCtxCols = sqlite.prepare('PRAGMA table_info(side_context)').all() as { name: string }[];
if (!sideCtxCols.some((c) => c.name === 'provider')) {
  sqlite.exec('ALTER TABLE side_context ADD COLUMN provider TEXT');
}
if (!sideCtxCols.some((c) => c.name === 'remote_id')) {
  sqlite.exec('ALTER TABLE side_context ADD COLUMN remote_id TEXT');
}
if (!sideCtxCols.some((c) => c.name === 'side_group_id')) {
  sqlite.exec('ALTER TABLE side_context ADD COLUMN side_group_id TEXT');
}

export function addMessage(
  threadId: string,
  m: Pick<MessageNode, 'role' | 'rawContent'> & Partial<MessageNode>,
  at = Date.now()
) {
  const id = m.id ?? crypto.randomUUID();
  db.run(sql`INSERT INTO messages(
    id,thread_id,role,provider,model,raw_content,edited_content,
    included_in_context,from_side_chat,side_group_id,visual_widget_json,annotations_json,sort_order,created_at
  ) VALUES (${id},${threadId},${m.role},${m.provider ?? null},${m.model ?? null},
    ${m.rawContent},${m.editedContent ?? null},${Number(m.includedInContext ?? true)},
    ${Number(!!m.fromSideChat)},${m.sideGroupId ?? null},
    ${JSON.stringify(m.visualWidget) ?? null},${JSON.stringify(m.annotations) ?? null},
    (SELECT coalesce(max(sort_order),-1)+1 FROM messages WHERE thread_id=${threadId}),${at})`);
  return id;
}

// One-time backfill: archive any existing side_chat_messages into folded main-thread messages so nothing is lost
if (addedFromSideCol) {
  const existingSide = sqlite
    .prepare(
      'SELECT id, thread_id, role, provider, model, content, quote_json, created_at FROM side_chat_messages ORDER BY thread_id, created_at, rowid'
    )
    .all() as {
    id: string;
    thread_id: string;
    role: 'user' | 'assistant';
    provider: MessageNode['provider'] | null;
    model: string | null;
    content: string;
    quote_json: string | null;
    created_at: number;
  }[];
  if (existingSide.length) {
    const groups = new Map<string, string>();
    db.transaction(() => {
      for (const s of existingSide) {
        let groupId = groups.get(s.thread_id);
        if (!groupId) {
          groupId = crypto.randomUUID();
          groups.set(s.thread_id, groupId);
          db.run(
            sql`UPDATE side_context SET side_group_id=${groupId} WHERE thread_id=${s.thread_id} AND side_group_id IS NULL`
          );
        }
        const quote = s.quote_json ? (JSON.parse(s.quote_json) as { text: string }) : null;
        const rawContent = quote ? `> 「${quote.text}」\n\n${s.content}` : s.content;
        addMessage(
          s.thread_id,
          {
            role: s.role,
            provider: s.provider ?? undefined,
            model: s.model ?? undefined,
            rawContent,
            includedInContext: false,
            fromSideChat: true,
            sideGroupId: groupId,
          },
          s.created_at
        );
      }
    });
  }
}

export function saveFigures(
  messageId: string,
  figures?: import('../../../shared/bridge.ts').Figure[]
) {
  if (!figures?.length) return;
  db.run(
    sql`INSERT OR REPLACE INTO message_figures VALUES (${crypto.randomUUID()},${messageId},${JSON.stringify(figures)})`
  );
}

export function addSide(
  threadId: string,
  turn: Omit<SideChatTurn, 'id'> & { id?: string },
  at = Date.now()
) {
  db.run(sql`INSERT INTO side_chat_messages(
    id,thread_id,role,provider,model,content,quote_json,created_at
  ) VALUES (${turn.id ?? crypto.randomUUID()},${threadId},
    ${turn.role},${turn.provider ?? null},${turn.model ?? null},${turn.content},${JSON.stringify(turn.quote) ?? null},${at})`);
}

export function courseFor(sectionId: string | null) {
  if (!sectionId) return null;
  const row = db.get<{ course_id: string }>(sql`SELECT course_id FROM chapters c JOIN sections s
    ON s.chapter_id=c.id WHERE s.id=${sectionId}`);
  if (!row) throw Error('小节不存在');
  return row.course_id;
}

export function createThread(
  sectionId: string | null,
  title: string,
  id: string = crypto.randomUUID(),
  at = Date.now(),
  pinned = false
) {
  db.run(sql`INSERT INTO threads(id,course_id,section_id,title,pinned,created_at,updated_at)
    VALUES (${id},${courseFor(sectionId)},${sectionId},${title},${+pinned},${at},${at})`);
  return id;
}

if (!sqlite.pragma('user_version', { simple: true }))
  db.transaction(() => {
    if (!db.get(sql`SELECT id FROM courses UNION ALL SELECT id FROM threads LIMIT 1`)) {
      INITIAL_COURSES.forEach((c, i) => {
        db.run(
          sql`INSERT INTO courses VALUES (${c.id},${c.title},${c.subtitle},${i},${Date.now()})`
        );
        c.chapters.forEach((ch, j) => {
          db.run(sql`INSERT INTO chapters VALUES (${ch.id},${c.id},${ch.code},${ch.title},${j})`);
          ch.sections.forEach((s, k) =>
            db.run(sql`INSERT INTO sections VALUES
          (${s.id},${ch.id},${s.code},${s.title},${s.description},${Number(!!s.pinned)},${k})`)
          );
        });
      });
      for (const t of INITIAL_THREADS) {
        const day = new Date();
        day.setDate(day.getDate() - ['今天', '昨天', '本周早些时候'].indexOf(t.timeBucket));
        function time(stamp = '00:00') {
          const [h, m] = stamp.split(':').map(Number);
          return new Date(day).setHours(h, m, 0, 0);
        }
        createThread(t.sectionId, t.title, t.id, time(t.messages.at(-1)?.timestamp), t.pinned);
        for (const m of t.messages) addMessage(t.id, m, time(m.timestamp));
        if (t.sideChatMessages?.length) {
          const seedGroup = crypto.randomUUID();
          for (const turn of t.sideChatMessages) {
            const at = time(turn.timestamp);
            addSide(t.id, turn, at);
            addMessage(
              t.id,
              {
                role: turn.role,
                provider: turn.provider,
                model: turn.model,
                rawContent: turn.quote ? `> 「${turn.quote.text}」\n\n${turn.content}` : turn.content,
                includedInContext: false,
                fromSideChat: true,
                sideGroupId: seedGroup,
              },
              at
            );
          }
        }
        // Example remote URLs are placeholders. Never navigate to them.
        if (t.messages.some((m) => !m.includedInContext || m.editedContent !== null))
          db.run(sql`UPDATE threads SET sync_strategy='clean_reseed' WHERE id=${t.id}`);
      }
    }
    sqlite.pragma('user_version=1');
  });

const clock = (at: number) => new Date(at).toTimeString().slice(0, 5);
export function messages(threadId?: string, onlyInContext = false) {
  return db
    .all<
      MessageNode & { threadId: string; at: number; widget: string | null; notes: string | null }
    >(
      sql`
    SELECT id,(SELECT id FROM message_figures WHERE message_id=messages.id) figureSetId,
      thread_id threadId,role,provider,model,raw_content rawContent,edited_content editedContent,
      included_in_context includedInContext,from_side_chat fromSideChat,side_group_id sideGroupId,
      visual_widget_json widget,annotations_json notes,created_at at
    FROM messages WHERE ${threadId ? sql`thread_id=${threadId}` : sql`1`}
    ${onlyInContext ? sql`AND included_in_context=1` : sql``} ORDER BY thread_id,sort_order`
    )
    .map(
      ({ widget, notes, at, ...m }) =>
        ({
          ...m,
          provider: m.provider ?? undefined,
          model: m.model ?? undefined,
          includedInContext: !!m.includedInContext,
          fromSideChat: !!m.fromSideChat,
          sideGroupId: m.sideGroupId ?? undefined,
          timestamp: clock(at),
          visualWidget: widget ? JSON.parse(widget) : undefined,
          annotations: notes ? JSON.parse(notes) : undefined,
        }) as MessageNode & { threadId: string }
    );
}

export function sideTurns(threadId?: string) {
  return db
    .all<SideChatTurn & { threadId: string; at: number; quoteJson: string | null }>(
      sql`
    SELECT id,thread_id threadId,role,provider,model,content,quote_json quoteJson,created_at at
    FROM side_chat_messages ${threadId ? sql`WHERE thread_id=${threadId}` : sql``} ORDER BY created_at,rowid`
    )
    .map(({ at, quoteJson, ...m }) => ({
      ...m,
      provider: m.provider ?? undefined,
      model: m.model ?? undefined,
      timestamp: clock(at),
      quote: quoteJson ? JSON.parse(quoteJson) : undefined,
    }));
}

export function state() {
  const sections = db.all<SectionNode & { chapterId: string }>(sql`
    SELECT id,chapter_id chapterId,code,title,description,pinned FROM sections ORDER BY sort_order,rowid`);
  const chapters = db.all<ChapterNode & { courseId: string }>(sql`
    SELECT id,course_id courseId,code,title FROM chapters ORDER BY sort_order,rowid`);
  const courses = db.all<CourseNode>(
    sql`SELECT id,title,subtitle FROM courses ORDER BY sort_order,rowid`
  );
  for (const s of sections) s.pinned = !!s.pinned;
  for (const ch of chapters) ch.sections = sections.filter((s) => s.chapterId === ch.id);
  for (const c of courses) c.chapters = chapters.filter((ch) => ch.courseId === c.id);
  const today = new Date();
  const midnight = today.setHours(0, 0, 0, 0);
  const yesterday = today.setDate(today.getDate() - 1);
  const all = Map.groupBy(messages(), (m) => m.threadId);
  const side = Map.groupBy(sideTurns(), (m) => m.threadId);
  const threads = db
    .all<ConversationThread & { at: number }>(
      sql`
    SELECT id,title,pinned,course_id courseId,section_id sectionId,chatgpt_conv_id IS NOT NULL hasChatGPTSession,sync_strategy syncStrategy,updated_at at
    FROM threads ORDER BY updated_at DESC,rowid DESC`
    )
    .map(
      ({ at, ...t }): ConversationThread => ({
        ...t,
        pinned: !!t.pinned,
        hasChatGPTSession: !!t.hasChatGPTSession,
        messages: all.get(t.id) ?? [],
        sideChatMessages: side.get(t.id) ?? [],
        timeBucket: at >= midnight ? '今天' : at >= yesterday ? '昨天' : '本周早些时候',
        updatedAt: at >= midnight ? clock(at) : new Date(at).toLocaleDateString('zh-CN'),
      })
    );
  return { courses, threads };
}

export function search(query: string, limit = 50) {
  const match =
    [...query].length >= 3
      ? sql`messages_fts MATCH ${'"' + query.replaceAll('"', '""') + '"'}`
      : sql`instr(lower(title),lower(${query})) OR instr(lower(content),lower(${query}))`;
  return db.all(sql`
    SELECT thread_id threadId,message_id messageId,title,
      substr(content,max(1,instr(lower(content),lower(${query}))-35),140) excerpt
    FROM messages_fts WHERE ${match}
    UNION ALL SELECT id,NULL,title,'' FROM threads t WHERE instr(lower(title),lower(${query}))
      AND NOT EXISTS(SELECT 1 FROM messages WHERE thread_id=t.id) LIMIT ${limit}`);
}
