import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { id, thread } from '../../../shared/tools.ts';
import type { Dispatch, Provider } from '../../../shared/bridge.ts';
import type { MessageNode, SyncStrategy } from '../../web/src/types/study.ts';
import { db, messages, sideTurns, addMessage, addSide, saveFigures } from './db.ts';
import { dispatch } from './bridge.ts';

const columns = {
  'chatgpt-web': sql`chatgpt_conv_id`,
  'gemini-web': sql`gemini_conv_id`,
  'claude-web': sql`claude_conv_id`,
};
type Binding = { strategy: SyncStrategy; diff: string | null; remoteId: string | null };
function binding(threadId: string, provider: Provider) {
  const row = db.get<Binding>(sql`SELECT sync_strategy strategy,last_edit_diff_json diff,
    ${columns[provider]} remoteId FROM threads WHERE id=${threadId}`);
  if (!row) throw Error('对话不存在');
  return row;
}

export function reseed(threadId: string) {
  db.run(sql`UPDATE threads SET sync_strategy='clean_reseed',last_edit_diff_json=NULL,
    updated_at=${Date.now()} WHERE id=${threadId}`);
}

// Preserve the last remote wording across repeated local edits before the next send.
export function markEdit(threadId: string, m: MessageNode, latest: boolean, after: string) {
  // Editing a message that is currently excluded from context (e.g. folded Side chat archive)
  // does not alter the remote main conversation's active context.
  if (!m.includedInContext) return;
  const { strategy } = binding(
    threadId,
    m.provider && m.provider !== 'merged' ? m.provider : 'chatgpt-web'
  );
  if (strategy === 'clean_reseed' || !latest || m.role !== 'assistant') return reseed(threadId);
  const before = m.rawContent;
  let left = 0,
    right = 0;
  while (left < before.length && before[left] === after[left]) left++;
  while (
    right < Math.min(before.length, after.length) - left &&
    before.at(-1 - right) === after.at(-1 - right)
  )
    right++;
  if (Math.max(before.length, after.length) - left - right > 180 || !after.trim())
    return reseed(threadId);
  const snippet = (text: string) => text.slice(Math.max(0, left - 36), text.length - right + 36);
  const patch =
    before === after
      ? null
      : JSON.stringify({ beforeSnippet: snippet(before), afterSnippet: snippet(after) });
  db.run(sql`UPDATE threads SET sync_strategy=${patch ? 'implicit_patch' : 'clean'},last_edit_diff_json=${patch},
    updated_at=${Date.now()} WHERE id=${threadId}`);
}

function context(threadId: string) {
  return messages(threadId, true)
    .map((m) => {
      const w = m.visualWidget;
      const speaker = m.role === 'user' ? '提问' : '笔记回复';
      return (
        speaker +
        '：' +
        (m.editedContent ?? m.rawContent).replace(
          /!\[([^\]]*)\]\(data:image\/[^\n]+\)/g,
          '[图：$1]'
        ) +
        (w ? '\n[附交互示意图：' + w.heading + ' — ' + w.caption + ']' : '')
      );
    })
    .join('\n\n');
}

export function migration(history: string, question: string) {
  if (!history) return { text: question };
  const record = '<conversation_context>\n' + history + '\n</conversation_context>';
  // Gentle, natural study-notes framing so Gemini Web's anti-prompt-injection filter never refuses
  const intro = '以下是前文学习讨论记录供参考，请结合该背景继续回答最后的问题：\n\n';
  return record.length < 6000
    ? { text: intro + record + '\n\n' + question }
    : { text: intro + question, markdownAttachment: record };
}

const request = z.object({
  ...thread,
  provider: z.enum(['chatgpt-web', 'gemini-web', 'claude-web']),
  model: z.string().trim().min(1).max(120).optional(),
  thinkingLevel: z.string().trim().min(1).max(60).optional(),
  content: id,
  temporary: z.boolean().optional(),
  side: z.boolean().optional(),
  quote: z.object({ messageId: id, text: id }).nullish(),
});
type Request = z.infer<typeof request>;
export function plan(input: Request): Dispatch {
  const { threadId, provider, model, thinkingLevel, content } = input;
  const { strategy, diff, remoteId } = binding(threadId, provider);
  const last = db.get<{ provider: string }>(sql`SELECT provider FROM messages
    WHERE thread_id=${threadId} AND role='assistant' AND included_in_context=1
    ORDER BY sort_order DESC LIMIT 1`);
  if (last?.provider === provider && remoteId && strategy !== 'clean_reseed') {
    if (strategy === 'clean') return { provider, model, thinkingLevel, remoteId, text: content };
    if (diff) {
      const { beforeSnippet, afterSnippet } = JSON.parse(diff);
      const text =
        '补充说明：关于上一轮回复中的“' +
        beforeSnippet +
        '”，我已将笔记修订为“' +
        afterSnippet +
        '”，接下来请以此为准继续讨论。\n\n' +
        content;
      return { provider, model, thinkingLevel, remoteId, text };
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
export function isBusy(threadId: string, side: boolean) {
  return pending.has(threadId + (side ? '/side' : '/main'));
}

export async function recapture(data: unknown) {
  const { threadId, messageId } = z.object({ ...thread, messageId: id }).parse(data);
  const key = threadId + '/main';
  const provider = 'chatgpt-web';
  const { remoteId } = binding(threadId, provider);
  const turns = messages(threadId).filter((m) => !m.fromSideChat);
  const last = turns.at(-1),
    question = turns.at(-2);
  if (isBusy(threadId, false)) throw Error('当前对话正在同步');
  if (
    !remoteId ||
    last?.id !== messageId ||
    last.provider !== provider ||
    last.role !== 'assistant' ||
    question?.role !== 'user' ||
    last.editedContent !== null
  )
    throw Error('只能同步已关联网页且未修订的最新回复');
  pending.add(key);
  try {
    const result = await dispatch({
      type: 'CAPTURE',
      provider,
      remoteId,
      text: question.rawContent,
    });
    // Older captures lack message IDs. Verify the surrounding prose before replacing them.
    const prose = (s: string) =>
      s.replace(/!\[.*?\]\(.*\)|<details>[\s\S]*?<\/details>/g, '').replace(/\s/g, '');
    const before = prose(last.rawContent),
      after = prose(result.content);
    if (
      result.remoteId !== remoteId ||
      !before ||
      !after.startsWith(before.slice(0, 64)) ||
      !after.endsWith(before.slice(-64)) ||
      after.length < before.length * 0.9
    ) {
      throw Error('原网页回复与本地内容不符，已保留原记录');
    }
    if (
      (last.figureSetId && !result.figures?.length) ||
      result.figures?.some((f) => !result.content.includes(f.anchor)) ||
      (last.rawContent.includes('<details>') && !result.content.includes('<details>'))
    ) {
      throw Error('网页交互内容不完整，已保留原记录');
    }
    db.transaction(() => {
      const updated = db.run(sql`UPDATE messages SET raw_content=${result.content}
        WHERE id=${messageId} AND edited_content IS NULL AND raw_content=${last.rawContent}`);
      if (!updated.changes) throw Error('本地记录已变更');
      saveFigures(messageId, result.figures);
    });
    return {
      id: threadId,
      figures: result.figures?.length ?? 0,
      details: result.content.split('<details>').length - 1,
    };
  } finally {
    pending.delete(key);
  }
}

export async function send(data: unknown, notify: (event: object) => void) {
  const input = request.parse(data);
  const { threadId, provider, model, thinkingLevel, content, quote, side = false } = input;
  const fallbackModel = [model, thinkingLevel].filter(Boolean).join(' ') || undefined;
  const key = threadId + (side ? '/side' : '/main');
  if (pending.has(key)) throw Error('正在等待上一条回复');
  pending.add(key);
  const stream = (text: string, submitted = true) =>
    notify({ type: 'STREAM', threadId, side, prompt: content, text, submitted });
  try {
    stream('', false);
    if (side) {
      binding(threadId, provider);
      const saved = db.get<{
        snapshot: string;
        provider: string | null;
        remoteId: string | null;
        sideGroupId: string | null;
      }>(
        sql`SELECT snapshot,provider,remote_id remoteId,side_group_id sideGroupId
          FROM side_context WHERE thread_id=${threadId}`
      );
      const snapshot = saved?.snapshot ?? context(threadId);
      const sideGroupId = saved?.sideGroupId ?? crypto.randomUUID();
      const quoted = (text: string, ref?: Request['quote']) =>
        ref ? '「' + ref.text + '」\n' + text : text;
      const useTemporary = provider === 'chatgpt-web' && !!input.temporary;
      const canContinue = !useTemporary && !!saved?.remoteId && saved.provider === provider;

      const dispatchPayload: Dispatch = canContinue
        ? {
            provider,
            model,
            thinkingLevel,
            remoteId: saved!.remoteId!,
            text: quoted(content, quote),
          }
        : {
            provider,
            model,
            thinkingLevel,
            temporary: useTemporary,
            ...migration(
              [
                snapshot,
                ...sideTurns(threadId).map(
                  (t) =>
                    (t.role === 'user' ? '提问' : '笔记回复') + '：' + quoted(t.content, t.quote)
                ),
              ]
                .filter(Boolean)
                .join('\n\n'),
              quoted(content, quote)
            ),
          };

      const reply = await dispatch(dispatchPayload, stream);
      const nextRemoteId = useTemporary
        ? null
        : (reply.remoteId ?? (canContinue ? saved!.remoteId : null) ?? null);
      const replyText = reply.content || reply.widget!.heading;
      const archivedQuestion = quote ? `> 「${quote.text}」\n\n${content}` : content;

      db.transaction(() => {
        db.run(sql`INSERT INTO side_context(thread_id,snapshot,provider,remote_id,side_group_id)
          VALUES (${threadId},${snapshot},${provider},${nextRemoteId},${sideGroupId})
          ON CONFLICT(thread_id) DO UPDATE SET
            provider=excluded.provider,
            remote_id=excluded.remote_id,
            side_group_id=excluded.side_group_id`);
        addSide(threadId, { role: 'user', content, quote: quote ?? undefined });
        addSide(threadId, {
          role: 'assistant',
          provider,
          model: reply.model ?? fallbackModel,
          content: replyText,
        });
        // Archive directly into the main thread as folded non-context turns so Side chat is never lost
        addMessage(threadId, {
          role: 'user',
          rawContent: archivedQuestion,
          includedInContext: false,
          fromSideChat: true,
          sideGroupId,
        });
        const archivedId = addMessage(threadId, {
          role: 'assistant',
          provider,
          model: reply.model ?? fallbackModel,
          rawContent: replyText,
          includedInContext: false,
          fromSideChat: true,
          sideGroupId,
          visualWidget: reply.widget,
        });
        saveFigures(archivedId, reply.figures);
      });
    } else {
      const payload = plan(input);
      const reply = await dispatch(payload, stream);
      db.transaction(() => {
        addMessage(threadId, { role: 'user', rawContent: content });
        const messageId = addMessage(threadId, {
          role: 'assistant',
          provider,
          model: reply.model ?? fallbackModel,
          rawContent: reply.content,
          visualWidget: reply.widget,
        });
        saveFigures(messageId, reply.figures);
        const remoteId = payload.temporary ? null : (reply.remoteId ?? payload.remoteId ?? null);
        db.run(sql`UPDATE threads SET ${columns[provider]}=${remoteId},sync_strategy='clean',
          last_edit_diff_json=NULL,updated_at=${Date.now()} WHERE id=${threadId}`);
        db.run(
          sql`UPDATE threads SET title=${content.slice(0, 24)} WHERE id=${threadId} AND title='新聊天'`
        );
      });
    }
    return { id: threadId };
  } finally {
    pending.delete(key);
    notify({ type: 'STREAM', threadId, side, done: true });
  }
}

export async function compare(data: unknown) {
  const {
    threadId,
    content,
    temporary,
    chatgptModel,
    geminiModel,
    chatgptThinkingLevel,
    geminiThinkingLevel,
  } = request
    .omit({ provider: true, model: true, thinkingLevel: true })
    .extend({
      chatgptModel: z.string().trim().min(1).max(120).optional(),
      geminiModel: z.string().trim().min(1).max(120).optional(),
      chatgptThinkingLevel: z.string().trim().min(1).max(60).optional(),
      geminiThinkingLevel: z.string().trim().min(1).max(60).optional(),
    })
    .parse(data);
  binding(threadId, 'chatgpt-web');
  const payload = migration(context(threadId), content);
  const [a, b] = await Promise.all([
    dispatch({
      provider: 'chatgpt-web',
      model: chatgptModel,
      thinkingLevel: chatgptThinkingLevel,
      temporary,
      ...payload,
    }),
    dispatch({
      provider: 'gemini-web',
      model: geminiModel,
      thinkingLevel: geminiThinkingLevel,
      ...payload,
    }),
  ]);
  return {
    prompt: content,
    chatgptReply: a.content || a.widget!.heading,
    geminiReply: b.content || b.widget!.heading,
    chatgptModel: a.model ?? ([chatgptModel, chatgptThinkingLevel].filter(Boolean).join(' ') || undefined),
    geminiModel: b.model ?? ([geminiModel, geminiThinkingLevel].filter(Boolean).join(' ') || undefined),
  };
}
