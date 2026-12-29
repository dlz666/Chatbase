import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Dispatch } from '../../../shared/bridge.ts';

process.env.CHATBASE_DB = ':memory:';
process.env.CHATBASE_PORT = '0';
const { server } = await import('../src/index.ts');
const { migration, reconcileFigures } = await import('../src/syncEngine.ts');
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
const cacheIntro = 'Cache 保存近期访问的数据。一次读取可能命中缓存，也可能需要访问下一级存储。下面用两个计算器演示地址划分和平均访存时间的计算方法。';
const source = {
  remoteId: 'history-1', title: '原始标题', open: true,
  keys: ['q1:a1'], turns: [{ question: '导入前的问题', answer: { content: '答案 $x^2$' } }],
};
bridge.on('message', (data) => {
  const job = JSON.parse(data.toString());
  jobs.push(job);
  const id = job.id;
  if (job.type === 'OPEN_CHATGPT') {
    bridge.send(JSON.stringify({ type: job.type, id }));
    return;
  }
  if (job.type === 'HISTORY_LIST' || job.type === 'HISTORY_READ') {
    if (job.type === 'HISTORY_READ' && job.progress)
      bridge.send(JSON.stringify({ type: 'HISTORY_PROGRESS', id, text: '正在读取图片…' }));
    const result = job.type === 'HISTORY_READ' ? { ...source, turns: source.turns.slice(job.offset), ...(job.provider === 'chatgpt-web' && job.expectedKeys?.length && !job.openOnly && job.expectedKeys[0] !== source.keys[0] ? { full: true, turns: source.turns } : {}) }
      : job.grouped ? {
        items: [{ ...source, pinned: true, projectId: 'g-p-stats' }],
        projects: [{ id: 'g-p-stats', title: '概率统计' }, { id: 'g-p-empty', title: '网络', empty: true }],
      } : [source];
    bridge.send(JSON.stringify({ type: job.type, id, result }));
    return;
  }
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
  if (job.type === 'DISPATCH' && job.text === 'generic static snapshot') {
    const anchor = 'Status panel';
    bridge.send(JSON.stringify({
      type: 'COMPLETE', id, content: anchor,
      figures: [{
        anchor, staticControls: true,
        layout: { kind: 'card', children: [
          { kind: 'image', text: 'Panel image', media: 'data:image/svg+xml,' + 'x'.repeat(1200) },
          { kind: 'slider', label: 'Level', value: '7', range: [0, 7, 10] },
          { kind: 'options', options: [{ label: 'Quiet' }, { label: 'Active', selected: true }] },
        ] },
      }],
    }));
    return;
  }
  if (job.type === 'DISPATCH' && job.text === 'static HTML snapshot') {
    const content = '概览\n\n电压 12.4 V\n\n结束';
    bridge.send(JSON.stringify({
      type: 'COMPLETE', id, content, remoteId: 'static-html-id', staticCards: 1,
      figures: [{
        anchor: '电压 12.4 V', offset: content.indexOf('电压'),
        html: '<div><button disabled aria-disabled="true">当前选项</button><input type="range" value="7" disabled></div>',
        width: 640, height: 320, staticControls: true,
      }],
    }));
    return;
  }
  if (job.text === '讲讲cache') {
    const body = job.type === 'CAPTURE' ? cacheIntro + '\n\n地址划分计算器\n\n平均访存时间' : '#### ChatGPT said:ChatGPT\n\n' + cacheIntro;
    bridge.send(JSON.stringify({ id, type: 'COMPLETE', content: body, remoteId: 'cache-id', staticCards: 2 }));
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
        figures: job.text === 'static fallback' ? [] : [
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
  if (job.text.endsWith('fail') || job.model === 'simulate-captcha') {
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

test('empty startup, hierarchy integrity, search triggers and invalidation', async () => {
  assert.deepEqual(await api('state'), { courses: [], threads: [], materials: [] });
  const { id: threadId } = await api('create_thread', { sectionId: null, title: '检索测试' });
  const { addMessage } = await import('../src/db.ts');
  addMessage(threadId, { role: 'user', rawContent: '向量 $\\vec{x}$' });
  assert.ok((await api('search_knowledge_base', { query: '向量' })).length);
  assert.ok((await api('search_knowledge_base', { query: '\\vec' })).length);
  const folder = await api('create_folder', { level: 'course', title: 'test' });
  await api('move_node', { kind: 'thread', id: threadId, targetParentId: folder.sectionId });
  await api('rename', { threadId, title: 'new_title' });
  assert.equal((await api('search_knowledge_base', { query: 'new_title' }))[0].threadId, threadId);
  await api('delete', { kind: 'course', id: folder.courseId });
  const tree = await api('list_course_tree', { includeUnfiled: true });
  assert.deepEqual(tree.courses, []);
  assert.ok(tree.unfiled.some((t: { id: string }) => t.id === threadId));
  assert.ok(events.some((e) => e.type === 'STATE_INVALIDATED' && e.id === folder.sectionId));
});

test('direct chats follow their course or chapter until moved to another folder', async () => {
  const { courseId, sectionId } = await api('create_folder', { level: 'course', title: '目录测试' });
  const { id: destination } = await api('create_or_update_hierarchy', { level: 'course', title: '目标课程' });
  const { id: chapterId } = await api('create_or_update_hierarchy', { level: 'chapter', parentId: courseId, title: '空章节' });
  const courseChat = await api('create_thread', { parentId: courseId, title: '课程对话' });
  const chapterChat = await api('create_thread', { parentId: chapterId, title: '章节对话' });
  const tree = await api('list_course_tree', { includeUnfiled: true });
  const course = tree.courses.find((c: { id: string }) => c.id === courseId);
  assert.equal(course.threads[0].id, courseChat.id);
  assert.equal(course.chapters.find((ch: { id: string }) => ch.id === chapterId).threads[0].id, chapterChat.id);
  assert.ok(!tree.unfiled.some((t: { id: string }) => [courseChat.id, chapterChat.id].includes(t.id)));

  const location = async (id: string) => {
    const t = (await api('state')).threads.find((row: { id: string }) => row.id === id);
    return [t.parentId, t.courseId, t.sectionId];
  };
  await api('move_node', { kind: 'chapter', id: chapterId, targetParentId: destination });
  assert.deepEqual(await location(chapterChat.id), [chapterId, destination, null]);
  await api('move_node', { kind: 'thread', id: courseChat.id, targetParentId: chapterId });
  assert.deepEqual(await location(courseChat.id), [chapterId, destination, null]);
  await api('move_node', { kind: 'thread', id: chapterChat.id, targetParentId: sectionId });
  await api('delete', { kind: 'chapter', id: chapterId });
  assert.deepEqual(await location(courseChat.id), [null, null, null]);
  assert.deepEqual(await location(chapterChat.id), [sectionId, courseId, sectionId]);
  await api('move_node', { kind: 'thread', id: chapterChat.id, targetParentId: courseId });
  await api('delete', { kind: 'course', id: courseId });
  assert.deepEqual(await location(chapterChat.id), [null, null, null]);
  for (const chat of [courseChat, chapterChat]) await api('delete', { kind: 'thread', id: chat.id });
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

test('opening the original uses the saved ChatGPT binding without dispatching a message', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: '打开原对话' });
  const before = jobs.length;
  await assert.rejects(api('open_chatgpt', { threadId, remoteId: 'forged' }), /未关联/);
  assert.equal(jobs.length, before);
  await api('send', { threadId, provider: 'chatgpt-web', content: '绑定对话' });
  const savedId = 'url-' + jobs.length;
  assert.deepEqual(await api('open_chatgpt', { threadId, remoteId: 'forged' }), { opened: true });
  assert.equal(jobs.length, before + 2);
  const job = jobs.at(-1) as Dispatch & { type: string };
  assert.equal(job.type, 'OPEN_CHATGPT');
  assert.equal(job.provider, 'chatgpt-web');
  assert.equal(job.remoteId, savedId);
  assert.equal(job.text, undefined);
  assert.equal((await api('get_thread_messages', { threadId })).length, 2);
});

test('opening a history item validates the remote ID and requests same-tab navigation', async () => {
  const before = jobs.length;
  await assert.rejects(api('open_history_chatgpt', { remoteId: '../other' }));
  assert.equal(jobs.length, before);
  assert.deepEqual(await api('open_history_chatgpt', { remoteId: 'ads-1' }), { opened: true });
  assert.equal(jobs.length, before + 1);
  const job = jobs.at(-1) as Dispatch & { type: string; fromHistory: boolean };
  assert.equal(job.type, 'OPEN_CHATGPT');
  assert.equal(job.remoteId, 'ads-1');
  assert.equal(job.fromHistory, true);
});

test('a legacy truncated answer can be completed with static multi-slider cards', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: '讲讲cache' });
  const links = async () => (await api('state')).threads.find((t: { id: string }) => t.id === threadId).originals;
  assert.deepEqual(await links(), []);
  await api('send', { threadId, provider: 'chatgpt-web', content: '讲讲cache' });
  assert.deepEqual(await links(), [{ provider: 'chatgpt-web', url: 'https://chatgpt.com/c/cache-id' }]);
  const messageId = (await api('get_thread_messages', { threadId }))[1].id;
  const result = await api('recapture', { threadId, messageId });
  assert.equal(result.staticCards, 2);
  const turns = await api('get_thread_messages', { threadId });
  assert.equal(turns.length, 2);
  assert.equal(turns[1].id, messageId);
  assert.ok(turns[1].rawContent.startsWith(cacheIntro));
  assert.match(turns[1].rawContent, /平均访存时间/);
  await api('send', { threadId, provider: 'gemini-web', content: '第二个平台' });
  await api('send', { threadId, provider: 'claude-web', content: '第三个平台' });
  assert.match((await links())[1].url, /^https:\/\/gemini\.google\.com\/app\/url-/);
  assert.match((await links())[2].url, /^https:\/\/claude\.ai\/chat\/url-/);
});

test('static fallback preserves any previously saved figure at the same anchor', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: '保留交互图' });
  await api('send', { threadId, provider: 'chatgpt-web', content: 'static fallback' });
  const turns = () => api('get_thread_messages', { threadId });
  const messageId = (await turns())[1].id;
  const { saveFigures } = await import('../src/db.ts');
  const fig = { anchor: 'old result', initial: 0, rows: ['slider', 'svg'], frames: [0, 1].map(value => ({value, cells: ['', 'data:image/svg+xml,' + value]})) };
  saveFigures(messageId, [fig]);
  await api('recapture', { threadId, messageId });
  const updated = (await turns())[1];
  assert.match(updated.rawContent, /参考答案/);
  assert.deepEqual(await api('figures', { id: updated.figureSetId }), [fig]);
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

test('history bridge accepts bounded inline media and static control snapshots', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'generic snapshot' });
  await api('send', { threadId, provider: 'chatgpt-web', content: 'generic static snapshot' });
  const turn = (await api('get_thread_messages', { threadId })).at(-1);
  const [figure] = await api('figures', { id: turn.figureSetId });
  assert.ok(figure.layout.children[0].media.endsWith('x'.repeat(1200)));
  assert.equal(figure.layout.children[1].range[1], 7);
  assert.equal(figure.layout.children[2].options[1].selected, true);
});

test('history bridge persists inert full-component HTML snapshots at stable positions', async () => {
  const { id: threadId } = await api('create_thread', { sectionId: null, title: 'static HTML' });
  await api('send', { threadId, provider: 'chatgpt-web', content: 'static HTML snapshot' });
  const turn = (await api('get_thread_messages', { threadId })).at(-1);
  const [figure] = await api('figures', { id: turn.figureSetId });
  assert.equal(figure.offset, turn.rawContent.indexOf(figure.anchor));
  assert.match(figure.html, /aria-disabled="true"/);
  assert.match(figure.html, /value="7"/);
  assert.equal(figure.staticControls, true);
});

test('recapture coalesces fragments, retains repeated colors in order and rejects stale offsets', () => {
  const block = (anchor: string, offset: number, color: string) => ({
    anchor, offset, html: '<div style="background-color:' + color + '">' + anchor + '</div>',
    width: 120, height: 36, staticControls: false,
  });
  const previous = 'A\nB\n重复\n重复';
  const old = [block('A', 0, 'red'), block('B', 2, 'blue'), block('重复', 4, 'red'), block('重复', 7, 'blue')];
  const merged = block('A\n选择\nB', 0, 'green');
  const content = merged.anchor + '\n重复\n重复';
  const last = block('重复', content.lastIndexOf('重复'), 'yellow');
  assert.deepEqual(reconcileFigures(previous, old, content, [last, merged]),
    [merged, block('重复', content.indexOf('重复'), 'red'), last]);
  assert.throws(() => reconcileFigures(previous, old, content, [block('重复', 0, 'yellow')]), /不完整/);
  assert.throws(() => reconcileFigures(previous, old, 'A\nB', []), /未能匹配/);
});

test('project imports reuse courses, remember choices and only file existing chats on request', async (t) => {
  const original = source.remoteId;
  const project = { id: 'g-p-stats', title: '概率统计' };
  const imported: string[] = [];
  const created: string[] = [];
  t.after(async () => {
    source.remoteId = original;
    for (const id of imported) await api('delete', { kind: 'thread', id });
    for (const id of created) await api('delete', { kind: 'course', id });
  });
  const read = async (remoteId: string, courseId?: string | null, fileUnfiled = false) => {
    source.remoteId = remoteId;
    const result = await api('import_chatgpt', { remoteId, project: { ...project, courseId }, fileUnfiled });
    if (result.created) imported.push(result.id);
    return result;
  };
  const mappings = async () => (await api('chatgpt_history', { grouped: true })).projectCourses;
  const location = async (id: string) => (await api('state')).threads.find((row: { id: string }) => row.id === id).parentId;
  const sameName = async () => (await api('state')).courses.filter((c: { title: string }) => c.title === project.title);
  await assert.rejects(api('import_chatgpt', { remoteId: 'wrong-id', project }), /网页分支/);
  assert.equal((await sameName()).length, 0);
  assert.deepEqual(await mappings(), {});

  const first = await read('project-first');
  created.push(first.courseId);
  const second = await read('project-second');
  assert.equal((await sameName()).length, 1);
  assert.equal(await location(first.id), first.courseId);
  assert.equal(await location(second.id), first.courseId);
  assert.deepEqual(await mappings(), { [project.id]: first.courseId });
  const { courseId, sectionId } = await api('create_folder', { level: 'course', title: project.title });
  created.push(courseId);
  await assert.rejects(read('project-duplicate'), /同名课程/);
  await assert.rejects(read('project-wrong', sectionId), /课程已不存在/);
  assert.deepEqual(await mappings(), { [project.id]: first.courseId });

  const chosen = await read('project-existing', courseId);
  assert.equal(await location(chosen.id), courseId);
  await api('create_or_update_hierarchy', { level: 'course', id: courseId, title: '重命名后的课程' });
  assert.deepEqual(await mappings(), { [project.id]: courseId });
  await api('move_node', { kind: 'thread', id: chosen.id, targetParentId: sectionId });
  await read('project-existing', first.courseId, true);
  assert.equal(await location(chosen.id), sectionId);
  assert.deepEqual(await mappings(), { [project.id]: courseId });

  const unfiled = await read('project-unfiled', null);
  assert.deepEqual(await mappings(), { [project.id]: null });
  await read('project-unfiled', courseId);
  assert.equal(await location(unfiled.id), null);
  const moved = await read('project-unfiled', courseId, true);
  assert.equal(moved.id, unfiled.id);
  assert.equal(moved.filed, true);
  assert.equal(moved.added, 0);
  assert.equal(await location(unfiled.id), courseId);
  assert.deepEqual(await mappings(), { [project.id]: courseId });
  await api('delete', { kind: 'course', id: courseId });
  assert.deepEqual(await mappings(), {});
  assert.equal(await location(unfiled.id), null);
  await assert.rejects(read('project-deleted', courseId), /课程已不存在/);
});

test('history import, continuation, incremental sync, local edits, conflicts and opt-out', async () => {
  const { syncOpenHistory } = await import('../src/history.ts');
  const { remoteId } = source;
  const sync = () => api('import_chatgpt', { remoteId });
  const start = jobs.length;
  assert.equal((await api('chatgpt_history'))[0].threadId, undefined);
  await assert.rejects(api('import_chatgpt', { remoteId: 'wrong-id' }), /网页分支/);
  const { id: threadId, created, added } = await sync();
  assert.ok(created && added === 1);
  assert.ok(events.some(event => event.type === 'HISTORY_PROGRESS' && event.remoteId === remoteId && event.text === '正在读取图片…'));
  assert.equal((await sync()).added, 0);
  assert.equal((await api('chatgpt_history'))[0].threadId, threadId);
  const catalog = await api('chatgpt_history', { grouped: true });
  assert.deepEqual(catalog.projects, [{ id: 'g-p-stats', title: '概率统计' }, { id: 'g-p-empty', title: '网络', empty: true }]);
  assert.deepEqual(catalog.items, [{ remoteId, title: source.title, open: true, pinned: true, projectId: 'g-p-stats', threadId, autoSync: true }]);
  assert.ok(jobs.slice(start).every((j) => (j as Dispatch & { type: string }).type.startsWith('HISTORY_')));
  const records = () => api('get_thread_messages', { threadId });
  const first = await records();
  assert.equal(first.length, 2);
  assert.equal(first[1].rawContent, '答案 $x^2$');
  assert.equal((await api('search_knowledge_base', { query: '导入前的问题' }))[0].threadId, threadId);
  const { sectionId } = await api('create_folder', { level: 'course', title: '历史导入' });
  await api('move_node', { kind: 'thread', id: threadId, targetParentId: sectionId });
  await api('rename', { threadId, title: '本地标题' });
  await api('send', { threadId, provider: 'chatgpt-web', content: '本地续问' });
  assert.equal(jobs.at(-1)?.remoteId, remoteId);
  assert.equal(jobs.at(-1)?.text, '本地续问');
  source.keys.push('q2:a2');
  source.turns.push({ question: '本地续问', answer: { content: 'old result' } });
  assert.equal((await sync()).added, 0);
  await api('update_message_content', { threadId, messageId: first[1].id, editedContent: '我的注解' });
  source.keys.push('q3:a3');
  source.turns.push({ question: '网页追问', answer: { content: '网页新增' } });
  const changed: string[] = [];
  const check = () => syncOpenHistory((id) => changed.push(id));
  await api('set_history_sync', { threadId, enabled: false });
  await check();
  assert.equal((await records()).length, 4);
  await api('set_history_sync', { threadId, enabled: true });
  source.open = false;
  await check();
  assert.equal((await records()).length, 4);
  source.open = true;
  await check();
  await check();
  assert.deepEqual(changed, [threadId]);
  const row = (await api('state')).threads.find((t: { id: string }) => t.id === threadId);
  assert.equal(row.messages.length, 6);
  assert.equal(row.messages[1].editedContent, '我的注解');
  assert.equal(row.messages[5].rawContent, '网页新增');
  assert.equal(row.sectionId, sectionId);
  assert.equal(row.title, '本地标题');
  assert.equal(row.syncStrategy, 'clean_reseed');
  source.keys[1] = 'q2:other';
  await assert.rejects(sync(), /网页分支/);
  assert.equal((await records()).length, 6);
  await api('send', { threadId, provider: 'chatgpt-web', content: '编辑后重新建立会话' });
  assert.equal(jobs.at(-1)?.remoteId, undefined);
  const newRemoteId = 'url-' + jobs.length;
  const beforeChecks = jobs.length;
  await assert.rejects(sync(), /切换网页会话/);
  await assert.rejects(api('import_chatgpt', { remoteId: newRemoteId }), /切换网页会话/);
  await check();
  assert.equal(jobs.length, beforeChecks);
  assert.equal((await records()).length, 8);
  await api('delete', { kind: 'thread', id: threadId });
  await check();
  assert.equal((await api('chatgpt_history'))[0].threadId, undefined);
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

test('course folders provide live, scoped attachments without importing copies into SQLite', async (t) => {
  const { prepareAgentJob } = await import('../src/piRunner.ts');
  const base = mkdtempSync(join(tmpdir(), 'chatbase-course-'));
  const root = join(base, 'notes');
  const ads = join(root, 'Course', 'ADS');
  const sub = join(ads, '讲义');
  const other = join(base, 'other');
  mkdirSync(sub, { recursive: true });
  mkdirSync(other);
  const path = join(sub, '第一讲.md');
  writeFileSync(path, '树的旋转');
  writeFileSync(join(root, '不可见.md'), 'unrelated');
  writeFileSync(join(ads, '第二讲.md'), '摘要');
  symlinkSync(other, join(ads, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  const { courseId, sectionId } = await api('create_folder', { level: 'course', title: 'ADS' });
  const { id: threadId } = await api('create_thread', { sectionId, title: '测试' });
  const { id: unfiled } = await api('create_thread', { title: '未归档' });
  const set = (directory: string | null) => api('set_course_folder', { courseId, directory });
  const settings = (directory: string | null) => api('set_library_settings', { directory, enabled: false });
  t.after(async () => {
    await settings(null);
    for (const id of [threadId, unfiled]) await api('delete', { kind: 'thread', id });
    await api('delete', { kind: 'course', id: courseId });
    rmSync(base, { recursive: true, force: true });
  });
  await settings(root);
  await assert.rejects(api('list_library_files'), /关闭/);
  const { folder } = await set(ads);
  assert.deepEqual((await set('Course/ADS')).folder, folder);
  const selectedFolder = async () => (await api('state')).courses.find((c: { id: string }) => c.id === courseId)?.folder;
  assert.deepEqual(await selectedFolder(), { id: folder.id, path: 'Course/ADS' });
  await assert.rejects(set(other), /相对路径/);
  await assert.rejects(set(path), /文件夹/);
  await assert.rejects(set('Course/ADS/link'), /相对路径/);
  const list = (params = {}) => api('list_course_files', { courseId, folderId: folder.id, ...params });
  const first = await list({ limit: 1 });
  assert.deepEqual(first.entries, [{ type: 'directory', path: '讲义' }]);
  assert.equal(first.nextOffset, 1);
  assert.equal((await list({ offset: 1 })).entries[0].file.name, '第二讲.md');
  await assert.rejects(list({ path: '..' }), /相对路径/);
  assert.equal((await list({ query: '不可见' })).entries.length, 0);
  const { file } = (await list({ query: '第一讲' })).entries[0];
  assert.equal(file.path, '讲义/第一讲.md');
  assert.equal(file.size, Buffer.byteLength('树的旋转'));
  assert.equal((await list({ path: '讲义' })).entries[0].file.id, file.id);
  assert.equal((await api('list_materials', { courseId })).length, 0);
  const request = { threadId, provider: 'chatgpt-web', content: '阅读资料', materialIds: [file.id] };
  const start = jobs.length;
  await assert.rejects(api('send', { ...request, threadId: unfiled }), /不属于当前课程/);
  await api('move_node', { kind: 'thread', id: threadId, targetParentId: null });
  await assert.rejects(api('send', request), /不属于当前课程/);
  await api('move_node', { kind: 'thread', id: threadId, targetParentId: courseId });
  await assert.rejects(api('send', { ...request, materialIds: [file.id.replace(file.path, '../不可见.md')] }), /相对路径/);
  await assert.rejects(api('send', { ...request, materialIds: [file.id, file.id] }), /同名/);
  await assert.rejects(api('send', { ...request, side: true }), /旁路/);
  assert.equal(jobs.length, start);
  const agent = await prepareAgentJob({ ...request, mode: 'ask', instruction: '解释', model: 'test' });
  assert.match(agent.message, /树的旋转/);
  const expected = { name: '第一讲.md', type: 'text/markdown', base64: Buffer.from('树的旋转').toString('base64') };
  await api('send', request);
  assert.deepEqual(jobs.at(-1)?.attachments, [expected]);
  const saved = await api('save_text_material', { courseId, name: '笔记.md', content: '笔记' });
  await api('compare', { ...request, materialIds: [file.id, saved.id] });
  for (const job of jobs.slice(-2)) {
    assert.deepEqual(job.attachments?.[0], expected);
    assert.equal(job.attachments?.[1].name, '笔记.md');
  }
  await api('delete_material', { id: saved.id });
  writeFileSync(path, '文件已更新！');
  await assert.rejects(api('send', request), /已更新/);
  const fresh = (await list({ query: '第一讲' })).entries[0].file;
  assert.notEqual(fresh.id, file.id);
  writeFileSync(join(ads, '大文件.pdf'), '');
  truncateSync(join(ads, '大文件.pdf'), 21 * 1024 * 1024);
  const big = (await list({ query: '大文件' })).entries[0].file;
  await assert.rejects(api('send', { ...request, materialIds: [big.id] }), /20 MB/);
  await settings(other);
  assert.equal(await selectedFolder(), undefined);
  await assert.rejects(list(), /已变更/);
  await assert.rejects(api('send', request), /已变更/);
  await settings(root);
  assert.equal((await selectedFolder()).id, folder.id);
  await set('Course/ADS/讲义');
  await assert.rejects(api('send', { ...request, materialIds: [fresh.id] }), /已变更/);
  await set(null);
  assert.equal(await selectedFolder(), undefined);
  assert.equal(readFileSync(path, 'utf8'), '文件已更新！');
});

test('course files remain local until explicitly attached and cannot cross courses', async () => {
  const { courseId, sectionId } = await api('create_folder', { level: 'course', title: '材料测试' });
  const file = { courseId, name: '讲义.pdf', type: 'application/pdf', base64: Buffer.from([255, 0, 1, 128]).toString('base64') };
  const start = jobs.length;
  const { id } = await api('save_material', file);
  const { id: threadId } = await api('create_thread', { sectionId, title: '材料' });
  const materialIds = [id];
  const message = { threadId, content: '阅读附件', provider: 'claude-web', materialIds };
  const state = await api('state');
  assert.deepEqual(state.materials[0], { id, courseId, name: file.name, size: 4 });
  await assert.rejects(api('save_material', { ...file, base64: 'invalid' }));
  const other = await api('create_folder', { level: 'course', title: '其他课程' });
  const otherThread = await api('create_thread', { sectionId: other.sectionId, title: '其他对话' });
  await assert.rejects(api('send', { ...message, threadId: otherThread.id }), /不属于当前课程/);
  await assert.rejects(api('send', { ...message, side: true }), /旁路/);
  await assert.rejects(api('send', { ...message, materialIds: [id, id] }), /同名/);
  assert.equal(jobs.length, start);
  const expected = [{ name: file.name, type: file.type, base64: file.base64 }];
  await api('send', message);
  assert.equal(jobs.at(-1)?.provider, 'claude-web');
  assert.deepEqual(jobs.at(-1)?.attachments, expected);
  await api('send', { ...message, materialIds: [], provider: 'gemini-web' });
  assert.equal(jobs.at(-1)?.attachments, undefined);
  assert.ok(!jobs.at(-1)?.text.includes(file.name));
  const result = await api('compare', { threadId, content: '双端测试', materialIds });
  assert.deepEqual(jobs.slice(-2).map((job) => job.attachments), [expected, expected]);
  assert.deepEqual(result.attachmentNames, [file.name]);
  await api('adopt', { threadId, ...result, chosenContent: result.geminiReply, provider: 'gemini-web' });
  await api('delete_material', { id });
  const turns = await api('get_thread_messages', { threadId });
  assert.deepEqual(turns[0].attachmentNames, [file.name]);
  assert.deepEqual(turns.at(-2).attachmentNames, [file.name]);
  await assert.rejects(api('send', message), /已移除/);
});

test('each new web provider retains its own conversation within the same thread', async () => {
  const { id: threadId } = await api('create_thread', { title: '网页续聊' });
  const urls = {
    'deepseek-web': 'https://chat.deepseek.com/a/chat/s/',
    'doubao-web': 'https://www.doubao.com/chat/',
    'qianwen-web': 'https://www.qianwen.com/chat/',
  };
  const sessions = [];
  for (const [provider, prefix] of Object.entries(urls)) {
    await api('send', { threadId, provider, content: '问题' });
    assert.equal(jobs.at(-1)?.provider, provider);
    assert.equal(jobs.at(-1)?.remoteId, undefined);
    const id = 'url-' + jobs.length;
    sessions.push({ provider, url: prefix + id });
    await api('send', { threadId, provider, content: '继续' });
    assert.equal(jobs.at(-1)?.remoteId, id);
  }
  const { originals } = (await api('state')).threads.find((t: { id: string }) => t.id === threadId);
  assert.deepEqual(originals, sessions);
  // Switching back after other providers have contributed must migrate the newer context.
  await api('send', { threadId, provider: 'deepseek-web', content: '综合回答' });
  assert.equal(jobs.at(-1)?.remoteId, undefined);
  assert.match(jobs.at(-1)!.text, /继续/);
});

test('same remote ID in all six histories is isolated across import, course assignment, sync and continuation', async (t) => {
  const { webProviders, conversationPrefix } = await import('../../../shared/bridge.ts');
  const { syncOpenHistory } = await import('../src/history.ts');
  const saved = { ...source };
  Object.assign(source, { remoteId: 'shared-id', keys: ['turn1'], turns: [{ question: '一个问题', answer: { content: '答案' } }] });
  t.after(() => { Object.assign(source, saved); });
  const { courseId } = await api('create_folder', { level: 'course', title: '导入课程' });
  const ids = new Map();
  for (const provider of webProviders) {
    const input = { provider, remoteId: source.remoteId, courseId };
    assert.equal((await api('web_history', { provider }))[0].threadId, undefined);
    assert.equal(jobs.at(-1)?.provider, provider);
    const result = await api('import_history', input);
    assert.equal(jobs.at(-1)?.provider, provider);
    assert.ok(result.created && result.added === 1);
    assert.equal(result.courseId, courseId);
    ids.set(provider, result.id);
    assert.equal((await api('import_history', input)).added, 0);
    const row = (await api('state')).threads.find((x: { id: string }) => x.id === result.id);
    assert.equal(row.messages[1].provider, provider);
    assert.equal(row.originals[0].url, conversationPrefix[provider] + source.remoteId);
    assert.equal((await api('web_history', { provider, grouped: true })).items[0].threadId, result.id);
    if (provider !== 'deepseek-web') await api('set_history_sync', { provider, threadId: result.id, enabled: false });
  }
  assert.equal(new Set(ids.values()).size, 6);
  source.keys.push('turn2');
  source.turns.push({ question: '追加', answer: { content: '追加答案' } });
  const changes: string[] = [];
  await syncOpenHistory(id => changes.push(id));
  assert.deepEqual(changes, [ids.get('deepseek-web')]);
  for (const [provider, threadId] of ids) {
    await api('send', { provider, threadId, content: '接着问' });
    assert.equal(jobs.at(-1)?.remoteId, source.remoteId);
    await api('delete', { kind: 'thread', id: threadId });
  }
  await assert.rejects(api('web_history', { provider: 'bad' }));
  await assert.rejects(api('import_history', { provider: 'doubao-web', remoteId: 'shared-id', project: { id: 'x', title: '课程' } }), /项目映射/);
});

test('compare preserves platform order, models, privacy and successful replies when the other side fails', async () => {
  const { id: threadId } = await api('create_thread', { title: '对比' });
  const compare = (sides: object[]) => api('compare', { threadId, content: '并排回答', sides, temporary: true });
  const start = jobs.length;
  await assert.rejects(compare([{ provider: 'claude-web' }, { provider: 'claude-web' }]), /不同的平台/);
  await assert.rejects(compare([{ provider: 'bad' }, { provider: 'qianwen-web' }]));
  await assert.rejects(compare([{ provider: 'gemini-web' }]));
  assert.equal(jobs.length, start);
  const sides = [{ provider: 'claude-web', model: 'Opus' }, { provider: 'chatgpt-web', model: 'Thinking', thinkingLevel: '高' }];
  const first = await compare(sides);
  assert.deepEqual(first.sides.map((side: { model: string }) => side.model), ['Opus', 'Thinking 高']);
  assert.deepEqual(jobs.slice(-2).map(j => [j.provider, j.temporary]), [['claude-web', undefined], ['chatgpt-web', true]]);
  assert.deepEqual(await api('get_thread_messages', { threadId }), []);
  const second = await compare([{ provider: 'gemini-web', model: 'simulate-captcha' }, { provider: 'doubao-web' }]);
  assert.match(second.sides[0].error, /人机验证/);
  assert.equal(second.sides[1].reply, 'old result');
  const both = await compare([{ provider: 'qianwen-web' }, { provider: 'deepseek-web' }]);
  assert.deepEqual(both.sides.map((s: { provider: string }) => s.provider), ['qianwen-web', 'deepseek-web']);
  for (const side of [first.sides[0], second.sides[1], ...both.sides]) {
    await api('adopt', { threadId, prompt: first.prompt, chosenContent: side.reply, provider: side.provider, model: side.model });
    assert.equal((await api('get_thread_messages', { threadId })).at(-1).provider, side.provider);
  }
});

test('manual ChatGPT import repairs only a uniquely matched partial window and preserves edits', async (t) => {
  const saved = { ...source };
  t.after(() => { Object.assign(source, saved); });
  const remoteId = 'ads-virtual';
  const full = ['first','short','third','fourth','last'];
  function show(keys: string[]) {
    Object.assign(source, { remoteId, keys, turns: keys.map(k => ({ question: 'prompt '+k, answer: { content: 'answer '+k } })) });
  }
  show(full.slice(2,4));
  const sync = () => api('import_history', { provider: 'chatgpt-web', remoteId });
  const { id: threadId } = await sync();
  const messages = () => api('get_thread_messages', { threadId });
  const original = (await messages())[1];
  await api('update_message_content', { threadId, messageId: original.id, editedContent: 'retain me' });
  show(['first','third','fourth','third','fourth']);
  await assert.rejects(sync(), /网页分支/);
  show(['first','third','unrelated','fourth']);
  await assert.rejects(sync(), /网页分支/);
  assert.equal((await messages()).length, 4);
  show(full);
  const update = await sync();
  assert.equal(update.added, 3);
  const all = await messages();
  assert.deepEqual(all.map((m: {rawContent:string})=>m.rawContent), full.flatMap(k=>['prompt '+k,'answer '+k]));
  assert.equal(all[5].id, original.id);
  assert.equal(all[5].editedContent, 'retain me');
  assert.equal((await sync()).added, 0);
  await api('delete', { kind:'thread', id:threadId });
});
