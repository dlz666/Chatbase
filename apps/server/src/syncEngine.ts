import { webProviders } from '../../../shared/bridge.ts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { id, thread } from '../../../shared/tools.ts';
import type { Dispatch, Figure, Provider } from '../../../shared/bridge.ts';
import { oldDivider, plainSnapshot } from '../../../shared/snapshot.ts';
import type { MessageNode, SyncStrategy } from '../../web/src/types/study.ts';
import { db, messages, sideTurns, addMessage, addSide, saveFigures } from './db.ts';
import { dispatch, openChatGPT } from './bridge.ts';
import { loadAttachments, materialIds } from './materials.ts';

export const columns = {
  'chatgpt-web': sql`chatgpt_conv_id`,
  'gemini-web': sql`gemini_conv_id`,
  'claude-web': sql`claude_conv_id`,
  'deepseek-web': sql`deepseek_conv_id`,
  'doubao-web': sql`doubao_conv_id`,
  'qianwen-web': sql`qianwen_conv_id`,
};
const modelStr = z.string().trim().min(1).max(120).optional();
const levelStr = z.string().trim().min(1).max(60).optional();
const joinModel = (m?: string, l?: string) => [m, l].filter(Boolean).join(' ') || undefined;
const quoted = (text: string, ref?: { text: string } | null) => (ref ? `「${ref.text}」\n${text}` : text);
const speakerLine = (role: 'user' | 'assistant', body: string) => `${role === 'user' ? '提问' : '笔记回复'}：${body}`;

type Binding = { strategy: SyncStrategy; diff: string | null; remoteId: string | null };
function binding(threadId: string, provider: Provider) {
  const row = db.get<Binding>(
    sql`SELECT sync_strategy strategy,last_edit_diff_json diff,${columns[provider]} remoteId FROM threads WHERE id=${threadId}`
  );
  if (!row) throw Error('对话不存在');
  return row;
}

export function openOriginal(data: unknown) {
  const { threadId } = z.object(thread).parse(data);
  const { remoteId } = binding(threadId, 'chatgpt-web');
  if (!remoteId || !/^[\w-]{1,160}$/.test(remoteId)) throw Error('此对话未关联 ChatGPT 网页');
  return openChatGPT(remoteId);
}

export function reseed(threadId: string) {
  db.run(sql`UPDATE threads SET sync_strategy='clean_reseed',last_edit_diff_json=NULL,updated_at=${Date.now()} WHERE id=${threadId}`);
}

export function markEdit(threadId: string, m: MessageNode, latest: boolean, after: string) {
  if (!m.includedInContext) return;
  const { strategy } = binding(threadId, m.provider && m.provider !== 'merged' ? m.provider : 'chatgpt-web');
  if (strategy === 'clean_reseed' || !latest || m.role !== 'assistant') return reseed(threadId);
  const before = m.rawContent;
  let left = 0, right = 0;
  while (left < before.length && before[left] === after[left]) left++;
  while (right < Math.min(before.length, after.length) - left && before.at(-1 - right) === after.at(-1 - right)) right++;
  if (Math.max(before.length, after.length) - left - right > 180 || !after.trim()) return reseed(threadId);
  const snippet = (s: string) => s.slice(Math.max(0, left - 36), s.length - right + 36);
  const patch = before === after ? null : JSON.stringify({ beforeSnippet: snippet(before), afterSnippet: snippet(after) });
  db.run(sql`UPDATE threads SET sync_strategy=${patch ? 'implicit_patch' : 'clean'},last_edit_diff_json=${patch},updated_at=${Date.now()} WHERE id=${threadId}`);
}

function context(threadId: string) {
  return messages(threadId, true)
    .map((m) => {
      const body = (m.editedContent ?? m.rawContent).replace(/!\[([^\]]*)\]\(data:image\/[^\n]+\)/g, '[图：$1]');
      const w = m.visualWidget ? `\n[附交互示意图：${m.visualWidget.heading} — ${m.visualWidget.caption}]` : '';
      return speakerLine(m.role, body) + w;
    })
    .join('\n\n');
}

export function migration(history: string, question: string) {
  if (!history) return { text: question };
  const record = `<conversation_context>\n${history}\n</conversation_context>`;
  const intro = '以下是前文学习讨论记录供参考，请结合该背景继续回答最后的问题：\n\n';
  return record.length < 6000
    ? { text: `${intro}${record}\n\n${question}` }
    : { text: intro + question, markdownAttachment: record };
}

const request = z.object({
  ...thread,
  provider: z.enum(webProviders),
  model: modelStr,
  thinkingLevel: levelStr,
  content: id,
  materialIds,
  temporary: z.boolean().optional(),
  side: z.boolean().optional(),
  quote: z.object({ messageId: id, text: id }).nullish(),
});
type Request = z.infer<typeof request>;

export function plan(input: Request): Dispatch {
  const { threadId, provider, model, thinkingLevel, content } = input;
  const { strategy, diff, remoteId } = binding(threadId, provider);
  const last = db.get<{ provider: string }>(
    sql`SELECT provider FROM messages WHERE thread_id=${threadId} AND role='assistant' AND included_in_context=1 ORDER BY sort_order DESC LIMIT 1`
  );
  if (last?.provider === provider && remoteId && strategy !== 'clean_reseed') {
    if (strategy === 'clean') return { provider, model, thinkingLevel, remoteId, text: content };
    if (diff) {
      const { beforeSnippet, afterSnippet } = JSON.parse(diff);
      return {
        provider,
        model,
        thinkingLevel,
        remoteId,
        text: `补充说明：关于上一轮回复中的“${beforeSnippet}”，我已将笔记修订为“${afterSnippet}”，接下来请以此为准继续讨论。\n\n${content}`,
      };
    }
  }
  return {
    provider,
    model,
    thinkingLevel,
    temporary: provider === 'chatgpt-web' && !!input.temporary,
    ...migration(context(threadId), content),
  };
}

const pending = new Set<string>();
export const isBusy = (threadId: string, side: boolean) => pending.has(threadId + (side ? '/side' : '/main'));

function positionFigures(content: string, figures: Figure[]) {
  let cursor = 0;
  return figures.map(figure => {
    const start = 'html' in figure && figure.offset !== undefined ? figure.offset : content.indexOf(figure.anchor, cursor);
    if (start < 0 || !content.startsWith(figure.anchor, start))
      throw Error('网页交互内容不完整，已保留原记录');
    cursor = start + figure.anchor.length;
    return { start, end: cursor, figure };
  }).sort((a,b) => a.start - b.start);
}

// Re-capturing may group several old fragments, or add missing button
// labels to a previous card. Match the content in order, not the count.
function includesCard(next: string, original: string) {
  const normalize = (s: string) => s.replace(/\\\\(?=[%a-zA-Z])/g, '\\').replace(/\s/g, '');
  const source = normalize(next);
  let cursor = 0;
  for (const part of original.split(/\n+/).map(normalize).filter(Boolean)) {
    const index = source.indexOf(part, cursor);
    if (index < 0) return false;
    cursor = index + part.length;
  }
  return true;
}

export function reconcileFigures(before: string, old: Figure[], content: string, incoming: Figure[]) {
  const positioned = positionFigures(content, incoming);
  let cursor = 0;
  for (const { figure, start } of positionFigures(before, old)) {
    if ('html' in figure && (oldDivider(figure) || plainSnapshot(figure, before, start))) continue;
    const offset = before === content ? start : content.indexOf(figure.anchor, cursor);
    const match = positioned.find(p => p.end > cursor && (offset >= 0
      ? p.start <= offset && p.end >= offset + figure.anchor.length
      : 'html' in figure && includesCard(p.figure.anchor, figure.anchor)));
    if (match) {
      if ('frames' in figure && !('frames' in match.figure) && match.figure.anchor === figure.anchor) match.figure = figure;
      cursor = offset < 0 ? match.end : offset + figure.anchor.length;
      continue;
    }
    if (offset < 0) throw Error('未能匹配已保存的交互图，已保留原记录');
    cursor = offset + figure.anchor.length;
    positioned.push({ start: offset, end: cursor, figure: 'html' in figure ? { ...figure, offset } : figure });
  }
  positioned.sort((a,b) => a.start - b.start);
  if (positioned.some((p, i) => i > 0 && positioned[i - 1].end > p.start))
    throw Error('网页交互内容位置重叠，已保留原记录');
  return positioned.map(p => p.figure);
}

export async function recapture(data: unknown) {
  const { threadId, messageId } = z.object({ ...thread, messageId: id }).parse(data);
  const key = threadId + '/main';
  const provider = 'chatgpt-web';
  const { remoteId } = binding(threadId, provider);
  const turns = messages(threadId).filter((m) => !m.fromSideChat);
  const last = turns.at(-1), question = turns.at(-2);
  if (isBusy(threadId, false)) throw Error('当前对话正在同步');
  if (!remoteId || last?.id !== messageId || last.provider !== provider || last.role !== 'assistant' || question?.role !== 'user' || last.editedContent !== null)
    throw Error('只能同步已关联网页且未修订的最新回复');
  pending.add(key);
  try {
    const result = await dispatch({ type: 'CAPTURE', provider, remoteId, text: question.rawContent });
    const prose = (s: string) => s
      .replace(/^#{1,6}\s*ChatGPT\s*(?:said|说)\s*[:：]\s*(?:ChatGPT)?\s*/i, '')
      .replace(/!\[.*?\]\(.*\)|<details>[\s\S]*?<\/details>/g, '').replace(/\s/g, '');
    const before = prose(last.rawContent), after = prose(result.content);
    // Earlier captures sometimes stopped after the first paragraph, before cards mounted.
    const continuation = before.length >= 64 && after.startsWith(before);
    const matching = after.startsWith(before.slice(0, 64)) && after.endsWith(before.slice(-64)) && after.length >= before.length * 0.9;
    if (result.remoteId !== remoteId || !before || !(matching || continuation))
      throw Error('原网页回复与本地内容不符，已保留原记录');
    const count = (s: string, pattern: RegExp) => s.match(pattern)?.length ?? 0;
    if (count(result.content, /<details>/g) < count(last.rawContent, /<details>/g) ||
        count(result.content, /!\[[^\]\n]*\]\(/g) < count(last.rawContent, /!\[[^\]\n]*\]\(/g))
      throw Error('原网页缺少已保存的图片或解析，已保留原记录');
    const saved = last.figureSetId && db.get<{ figures: string }>(sql`SELECT figures FROM message_figures WHERE id=${last.figureSetId}`);
    const old: Figure[] = saved ? JSON.parse(saved.figures) : [];
    const figures = reconcileFigures(last.rawContent, old, result.content, result.figures ?? []);
    const staticCards = figures.length ? figures.filter(f => 'staticControls' in f && f.staticControls).length : result.staticCards ?? 0;
    db.transaction(() => {
      const updated = db.run(sql`UPDATE messages SET raw_content=${result.content} WHERE id=${messageId} AND edited_content IS NULL AND raw_content=${last.rawContent}`);
      if (!updated.changes) throw Error('本地记录已变更');
      if (figures.length) saveFigures(messageId, figures);
      else if (last.figureSetId) db.run(sql`DELETE FROM message_figures WHERE id=${last.figureSetId}`);
    });
    return { id: threadId, figures: figures.length, staticCards, details: count(result.content, /<details>/g) };
  } finally {
    pending.delete(key);
  }
}

export async function send(data: unknown, notify: (event: object) => void) {
  const input = request.parse(data);
  const { threadId, provider, model, thinkingLevel, content, quote, side = false } = input;
  if (side && input.materialIds?.length) throw Error('旁路对话暂不支持课程资料');
  const fallbackModel = joinModel(model, thinkingLevel);
  const key = threadId + (side ? '/side' : '/main');
  if (pending.has(key)) throw Error('正在等待上一条回复');
  pending.add(key);
  const stream = (text: string, submitted = true) => notify({ type: 'STREAM', threadId, side, prompt: content, text, submitted });
  try {
    stream('', false);
    if (side) {
      binding(threadId, provider);
      const saved = db.get<{ snapshot: string; provider: string | null; remoteId: string | null; sideGroupId: string | null }>(
        sql`SELECT snapshot,provider,remote_id remoteId,side_group_id sideGroupId FROM side_context WHERE thread_id=${threadId}`
      );
      const snapshot = saved?.snapshot ?? context(threadId);
      const sideGroupId = saved?.sideGroupId ?? crypto.randomUUID();
      const useTemp = provider === 'chatgpt-web' && !!input.temporary;
      const canContinue = !useTemp && !!saved?.remoteId && saved.provider === provider;
      const payload: Dispatch = canContinue
        ? { provider, model, thinkingLevel, remoteId: saved!.remoteId!, text: quoted(content, quote) }
        : {
            provider,
            model,
            thinkingLevel,
            temporary: useTemp,
            ...migration([snapshot, ...sideTurns(threadId).map((t) => speakerLine(t.role, quoted(t.content, t.quote)))].filter(Boolean).join('\n\n'), quoted(content, quote)),
          };
      const reply = await dispatch(payload, stream);
      const nextRemoteId = useTemp ? null : (reply.remoteId ?? (canContinue ? saved!.remoteId : null) ?? null);
      const replyText = reply.content || reply.widget!.heading;
      const resolvedModel = reply.model ?? fallbackModel;
      db.transaction(() => {
        db.run(sql`INSERT INTO side_context(thread_id,snapshot,provider,remote_id,side_group_id) VALUES (${threadId},${snapshot},${provider},${nextRemoteId},${sideGroupId})
          ON CONFLICT(thread_id) DO UPDATE SET provider=excluded.provider,remote_id=excluded.remote_id,side_group_id=excluded.side_group_id`);
        addSide(threadId, { role: 'user', content, quote: quote ?? undefined });
        addSide(threadId, { role: 'assistant', provider, model: resolvedModel, content: replyText });
        addMessage(threadId, { role: 'user', rawContent: quote ? `> 「${quote.text}」\n\n${content}` : content, includedInContext: false, fromSideChat: true, sideGroupId });
        const archivedId = addMessage(threadId, { role: 'assistant', provider, model: resolvedModel, rawContent: replyText, includedInContext: false, fromSideChat: true, sideGroupId, visualWidget: reply.widget });
        saveFigures(archivedId, reply.figures);
      });
    } else {
      const attachments = await loadAttachments(threadId, input.materialIds);
      const payload = plan(input);
      payload.attachments = attachments;
      const reply = await dispatch(payload, stream);
      db.transaction(() => {
        addMessage(threadId, { role: 'user', rawContent: content, attachmentNames: payload.attachments?.map((f) => f.name) });
        const messageId = addMessage(threadId, { role: 'assistant', provider, model: reply.model ?? fallbackModel, rawContent: reply.content, visualWidget: reply.widget });
        saveFigures(messageId, reply.figures);
        const remoteId = payload.temporary ? null : (reply.remoteId ?? payload.remoteId ?? null);
        db.run(sql`UPDATE threads SET ${columns[provider]}=${remoteId},sync_strategy='clean',last_edit_diff_json=NULL,updated_at=${Date.now()} WHERE id=${threadId}`);
        db.run(sql`UPDATE threads SET title=${content.slice(0, 24)} WHERE id=${threadId} AND title='新聊天'`);
      });
    }
    return { id: threadId };
  } finally {
    pending.delete(key);
    notify({ type: 'STREAM', threadId, side, done: true });
  }
}

const compareSide = request.pick({ provider: true, model: true, thinkingLevel: true });
const compareRequest = request.pick({ threadId: true, content: true, temporary: true, materialIds: true }).extend({
  sides: z.tuple([compareSide, compareSide]).optional(),
  // Keep the previous API shape for clients using the original default pair.
  chatgptModel: modelStr, geminiModel: modelStr, chatgptThinkingLevel: levelStr, geminiThinkingLevel: levelStr,
});

export async function compare(data: unknown) {
  const input = compareRequest.parse(data);
  const { threadId, content, temporary, materialIds: ids } = input;
  const sides: z.infer<typeof compareSide>[] = input.sides ?? [
    { provider: 'chatgpt-web', model: input.chatgptModel, thinkingLevel: input.chatgptThinkingLevel },
    { provider: 'gemini-web', model: input.geminiModel, thinkingLevel: input.geminiThinkingLevel },
  ];
  if (sides[0].provider === sides[1].provider) throw Error('双端并排需要选择两个不同的平台');
  binding(threadId, sides[0].provider);
  const attachments = await loadAttachments(threadId, ids);
  const payload = { ...migration(context(threadId), content), attachments };
  const results = await Promise.all(sides.map(async ({ provider, model, thinkingLevel }) => {
    try {
      const answer = await dispatch({ provider, model, thinkingLevel,
        temporary: provider === 'chatgpt-web' ? temporary : undefined, ...payload });
      return { provider, reply: answer.content || answer.widget!.heading, model: answer.model ?? joinModel(model, thinkingLevel) };
    } catch (err) {
      return { provider, error: err instanceof Error ? err.message : '网页回复失败' };
    }
  }));
  const [a, b] = results;
  const meta = { prompt: content, attachmentNames: attachments?.map((f) => f.name) };
  if (input.sides) {
    if (a.error && b.error) throw Error('两端均未收到回复。' + [...new Set([a.error, b.error])].join('。'));
    return { ...meta, sides: results };
  }
  if (a.error || b.error) throw Error(a.error || b.error);
  return { ...meta, chatgptReply: a.reply, geminiReply: b.reply, chatgptModel: a.model, geminiModel: b.model };
}
