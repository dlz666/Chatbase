import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Dispatch } from '../../../shared/bridge.ts';

process.env.CHATBASE_DB = ':memory:';
process.env.CHATBASE_PORT = '0';
const { server } = await import('../src/index.ts');
const { migration } = await import('../src/syncEngine.ts');
if (!server.listening) await once(server, 'listening');
const host = '127.0.0.1:' + (server.address() as AddressInfo).port;
async function api(name: string, input: object = {}) {
  const r = await fetch('http://' + host + '/api/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
const ui = new WebSocket('ws://' + host + '/ws/ui', { origin: 'http://localhost:5173' });
const events: Record<string, unknown>[] = [];
ui.on('message', (data) => events.push(JSON.parse(data.toString())));
await once(ui, 'open');

const manifest = JSON.parse(
  readFileSync(new URL('../../extension/public/manifest.json', import.meta.url), 'utf8')
);
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (n) => String.fromCharCode(97 + parseInt(n, 16)));
const bridge = new WebSocket('ws://' + host + '/ws/bridge', {
  origin: 'chrome-extension://' + extensionId,
});
await once(bridge, 'open');
bridge.send(JSON.stringify({ type: 'HELLO', version: manifest.version }));
after(() => {
  bridge.close();
  ui.close();
  server.close();
});
const jobs: Dispatch[] = [];
bridge.on('message', (data) => {
  const job = JSON.parse(data.toString());
  jobs.push(job);
  const id = job.id;
  if (job.type === 'LIST_MODELS') {
    bridge.send(
      JSON.stringify({
        type: 'MODELS',
        id,
        provider: job.provider,
        current: job.provider === 'gemini-web' ? 'Neon 高' : 'Thinking',
        currentThinkingLevel: job.provider === 'gemini-web' ? '高' : undefined,
        models:
          job.provider === 'gemini-web'
            ? [
                { id: '自动', label: '自动', description: '根据需求调整回答' },
                { id: '日常帮助', label: '日常帮助', description: 'Helium' },
                { id: '更深入的分析', label: '更深入的分析', description: 'Neon' },
              ]
            : [
                { id: 'Auto', label: 'Auto', description: '自动决定' },
                { id: 'Thinking', label: 'Thinking', description: '深度思考' },
              ],
        thinkingLevels:
          job.provider === 'gemini-web'
            ? [
                { id: '低', label: '低', description: '快速、高效' },
                { id: '中', label: '中', description: '深度适中' },
                { id: '高', label: '高', description: '超级详尽' },
              ]
            : undefined,
      })
    );
    return;
  }
  if (job.type === 'DISPATCH' && job.text === 'slider test') {
    const content = '图示\n\n<details><summary>查看解析</summary>\n\n单位圆\n\n</details>';
    const frames = Array.from({ length: 361 }, (_, value) => ({
      value,
      cells: [String(value), '', String(360 - value)],
    }));
    bridge.send(
      JSON.stringify({
        type: 'COMPLETE',
        id,
        remoteId: 'slider-1',
        content,
        figures: [
          {
            anchor: content,
            initial: 60,
            rows: ['svg', 'slider', 'detail-svg'],
            prefixes: ['data:image/svg+xml,main-', '', 'data:image/svg+xml,detail-'],
            frames,
          },
        ],
      })
    );
    return;
  }
  if (job.type === 'CAPTURE') {
    const content = 'old result\n\n<details><summary>查看解析</summary>\n\n参考答案\n\n</details>';
    bridge.send(
      JSON.stringify({
        id,
        type: 'COMPLETE',
        remoteId: job.remoteId,
        content,
        figures: [
          {
            anchor: 'old result',
            initial: 0,
            rows: ['slider', 'svg'],
            frames: [
              { value: 0, cells: ['', 'data:image/svg+xml,one'] },
              {
                value: 1,
                cells: [
                  '',
                  job.text === 'stale' ? 'data:image/svg+xml,one' : 'data:image/svg+xml,two',
                ],
              },
            ],
          },
        ],
      })
    );
    return;
  }
  if (job.text.endsWith('fail')) {
    bridge.send(JSON.stringify({ id, type: 'ERROR', error: 'CAPTCHA_REQUIRED' }));
    return;
  }
  bridge.send(JSON.stringify({ type: 'SUBMITTED', id }));
  bridge.send(JSON.stringify({ type: 'DELTA', id, content: 'partial' }));
  bridge.send(
    JSON.stringify({
      type: 'COMPLETE',
      id,
      content: 'old result',
      model: [job.model, job.thinkingLevel].filter(Boolean).join(' ') || undefined,
      remoteId: job.remoteId ?? 'url-' + jobs.length,
      widget: {
        id: 'test-' + id,
        kind: 'svg',
        source: '<svg/>',
        heading: '图形',
        caption: '图注',
        sourceLabel: 'test',
      },
    })
  );
});

test('seed, hierarchy integrity, search triggers and invalidation', async () => {
  assert.equal((await api('state')).threads.length, 7);
  assert.ok((await api('search_knowledge_base', { query: '磁矩' })).length);
  assert.ok((await api('search_knowledge_base', { query: '\\vec' })).length);
  const folder = await api('create_folder', { level: 'course', title: 'test' });
  const threadId = 'th-quick-1';
  await api('move_node', { kind: 'thread', id: threadId, targetParentId: folder.sectionId });
  await api('rename', { threadId, title: 'new_title' });
  assert.equal((await api('search_knowledge_base', { query: 'new_title' }))[0].threadId, threadId);
  await api('delete', { kind: 'course', id: folder.courseId });
  const tree = await api('list_course_tree', { includeUnfiled: true });
  assert.ok(tree.unfiled.some((t: { id: string }) => t.id === threadId));
  assert.ok(events.some((e) => e.type === 'STATE_INVALIDATED' && e.id === folder.sectionId));
});

test('direct, patch, failed send, clean reseed, provider switch, side isolation and adoption', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: '新聊天' });
  const send = (content: string, extra = {}) =>
    api('send', { threadId, provider: 'chatgpt-web', content, ...extra });
  const turns = () => api('get_thread_messages', { threadId });
  const last = () => jobs.at(-1)!;
  await send('first');
  assert.equal(last().text, 'first');
  await send('direct');
  assert.equal(last().remoteId, 'url-1');
  assert.equal(last().text, 'direct');
  assert.deepEqual(
    events
      .filter((e) => e.type === 'STREAM' && e.prompt === 'first')
      .map((e) => [e.submitted, e.text]),
    [
      [false, ''],
      [true, ''],
      [true, 'partial'],
    ]
  );
  const messageId = (await turns()).at(-1).id;
  const edit = (editedContent: string | null) =>
    api('update_message_content', { threadId, messageId, editedContent });
  await edit('step one');
  await edit('final result');
  assert.equal(jobs.length, 2);
  await assert.rejects(send('fail'), /人机验证/);
  assert.equal((await turns()).length, 4);
  await send('next');
  assert.match(last().text, /old result.*final result/);
  assert.equal(last().remoteId, 'url-1');
  assert.equal((await turns()).at(-2).rawContent, 'next');
  await api('set_message_context_flag', {
    threadId,
    messageId: (await turns())[0].id,
    includedInContext: false,
  });
  await send('reseed');
  assert.ok(!last().remoteId);
  assert.match(last().text, /final result/);
  assert.match(last().text, /图形 — 图注/);
  assert.doesNotMatch(last().text, /first/);
  await send('switch', { provider: 'gemini-web' });
  assert.match(last().text, /conversation_context/);
  const mainRemote = 'url-' + jobs.length;
  await send('side one', { side: true });
  assert.equal(last().temporary, false);
  assert.match(last().text, /switch/);
  const sideRemote = 'url-' + jobs.length;
  // Side chat turns are archived as folded non-context rows in main messages without polluting active context
  const archivedAfterOne = (await turns()).filter(
    (m: { fromSideChat?: boolean; includedInContext: boolean }) =>
      m.fromSideChat && !m.includedInContext
  );
  assert.equal(archivedAfterOne.length, 2);
  assert.doesNotMatch(
    JSON.stringify(await api('get_thread_messages', { threadId, onlyInContext: true })),
    /side one/
  );
  // Main chat continues seamlessly in its own bound remote session
  await send('later', { provider: 'gemini-web' });
  assert.equal(last().remoteId, mainRemote);
  // Side chat Turn 2 reuses the SAME remote Side chat conversation (no new chat per turn!)
  await send('side two', { side: true });
  assert.equal(last().remoteId, sideRemote);
  assert.equal(last().text, 'side two');
  // Switching provider inside Side chat hot-migrates snapshot + side history without main's 'later'
  await send('side gem', { side: true, provider: 'gemini-web' });
  assert.ok(!last().remoteId);
  assert.match(last().text, /side one/);
  assert.match(last().text, /side two/);
  assert.doesNotMatch(last().text, /later/);
  // clear_side resets right drawer while keeping folded Side chat archives in main thread
  await api('clear_side', { threadId });
  assert.match(JSON.stringify(await turns()), /side one/);
  // Batch set_message_context_flag atomically promotes multiple archived turns into context
  const archivedIds = (await turns())
    .filter((m: { fromSideChat?: boolean; includedInContext: boolean }) => m.fromSideChat && !m.includedInContext)
    .slice(0, 2)
    .map((m: { id: string }) => m.id);
  await api('set_message_context_flag', { threadId, messageIds: archivedIds, includedInContext: true });
  assert.match(
    JSON.stringify(await api('get_thread_messages', { threadId, onlyInContext: true })),
    /side one/
  );
  // promote_side creates standalone thread and removes its folded duplicate from original thread
  await send('side promo', { side: true });
  const promoted = await api('promote_side', { threadId });
  assert.equal((await api('get_thread_messages', { threadId: promoted.id })).length, 2);
  assert.doesNotMatch(JSON.stringify(await turns()), /side promo/);
  await api('adopt', {
    threadId,
    prompt: 'dual',
    chosenContent: 'merged reply',
    provider: 'merged',
  });
  await send('after merge', { temporary: true });
  assert.match(last().text, /merged reply/);
  assert.equal(last().temporary, true);
  await edit('older edit');
  await send('old');
  assert.match(last().text, /older edit/);
  assert.ok(events.some((e) => e.type === 'STREAM' && e.text === 'partial'));
});

test('refresh matches the last bound answer, keeps notes and never resends', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'refresh' });
  await api('send', { threadId, provider: 'chatgpt-web', content: 'question' });
  const turns = () => api('get_thread_messages', { threadId });
  const messageId = (await turns()).at(-1).id;
  const input = { threadId, messageId };
  await api('upsert_inline_annotation', { ...input, anchorText: 'result', note: 'keep' });
  const prev = jobs.length;
  await api('recapture', input);
  assert.equal(jobs.length, prev + 1);
  assert.equal((jobs.at(-1) as Dispatch & { type: string }).type, 'CAPTURE');
  assert.equal(jobs.at(-1)?.text, 'question');
  const updated = await turns();
  assert.equal(updated.length, 2);
  assert.equal(updated[1].annotations[0].note, 'keep');
  assert.match(updated[1].rawContent, /参考答案/);
  assert.equal((await api('figures', { id: updated[1].figureSetId }))[0].frames.length, 2);
  assert.equal((await api('search_knowledge_base', { query: '参考答案' }))[0].messageId, messageId);
  await api('update_message_content', { ...input, editedContent: 'edited' });
  await assert.rejects(api('recapture', input), /未修订/);
  assert.equal(jobs.length, prev + 1);
});

test('a stale slider capture does not overwrite a saved answer', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'stale' });
  await api('send', { threadId, provider: 'chatgpt-web', content: 'stale' });
  const previous = await api('get_thread_messages', { threadId });
  await assert.rejects(api('recapture', { threadId, messageId: previous.at(-1).id }), /格式错误/);
  assert.deepEqual(await api('get_thread_messages', { threadId }), previous);
});

test('new conversation persists both linked SVGs without manual recapture', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'new diagram' });
  const count = jobs.length;
  await api('send', { threadId, provider: 'chatgpt-web', content: 'slider test' });
  assert.equal(jobs.length, count + 1);
  assert.equal(jobs.at(-1)?.remoteId, undefined);
  const turn = (await api('get_thread_messages', { threadId })).at(-1);
  assert.match(turn.rawContent, /<summary>查看解析<\/summary>/);
  const [fig] = await api('figures', { id: turn.figureSetId });
  assert.equal(fig.frames.length, 361);
  assert.equal(fig.prefixes[0] + fig.frames[270].cells[0], 'data:image/svg+xml,main-270');
  assert.equal(fig.prefixes[2] + fig.frames[270].cells[2], 'data:image/svg+xml,detail-90');
  assert.equal(fig.anchor, turn.rawContent);
  await api('delete', { kind: 'thread', id: threadId });
  assert.deepEqual(await api('figures', { id: turn.figureSetId }), []);
});

test('context.md threshold includes wrapper', () => {
  const length = 6000 - '<conversation_context>\n\n</conversation_context>'.length;
  assert.equal(migration('x'.repeat(length - 1), 'q').markdownAttachment, undefined);
  const result = migration('x'.repeat(length), 'q');
  assert.equal(result.markdownAttachment?.length, 6000);
  assert.ok(!result.text.includes('xxx'));
});

test('model discovery, selection, side-chat persistence and compare models', async () => {
  const listed = await api('models', { provider: 'gemini-web' });
  assert.equal(listed.provider, 'gemini-web');
  assert.equal(listed.current, 'Neon 高');
  assert.equal(listed.currentThinkingLevel, '高');
  assert.equal(listed.models.length, 3);
  assert.equal(listed.thinkingLevels.length, 3);

  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'model test' });
  await api('send', {
    threadId,
    provider: 'chatgpt-web',
    model: 'Thinking',
    thinkingLevel: '高',
    content: 'first model turn',
  });
  const firstJob = jobs.at(-1)!;
  assert.equal(firstJob.model, 'Thinking');
  assert.equal(firstJob.thinkingLevel, '高');
  const boundRemote = 'url-' + jobs.length;

  await api('send', {
    threadId,
    provider: 'chatgpt-web',
    model: 'Pro',
    content: 'second model turn',
  });
  const secondJob = jobs.at(-1)!;
  assert.equal(secondJob.model, 'Pro');
  assert.equal(secondJob.remoteId, boundRemote);

  const msgs = await api('get_thread_messages', { threadId });
  assert.equal(msgs[1].model, 'Thinking 高');
  assert.equal(msgs[3].model, 'Pro');

  await api('send', {
    threadId,
    provider: 'gemini-web',
    model: '更深入的分析',
    thinkingLevel: '高',
    content: 'side model turn',
    side: true,
  });
  const promoted = await api('promote_side', { threadId });
  const promotedMsgs = await api('get_thread_messages', { threadId: promoted.id });
  assert.equal(promotedMsgs.at(-1).model, '更深入的分析 高');

  const compared = await api('compare', {
    threadId,
    content: 'dual model test',
    chatgptModel: 'Thinking',
    geminiModel: '更深入的分析',
    geminiThinkingLevel: '高',
  });
  assert.equal(compared.chatgptModel, 'Thinking');
  assert.equal(compared.geminiModel, '更深入的分析 高');
});
