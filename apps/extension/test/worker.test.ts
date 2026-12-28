import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import type { HistoryCatalog, HistoryItem } from '../../../shared/bridge.ts';
import { historyGroups, projectPlan, toggleHistoryIds } from '../../web/src/historyGroups.ts';

const worker = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/worker.ts', import.meta.url))],
  bundle: true, write: false, format: 'iife',
}).outputFiles[0].text;
const home = 'https://chatgpt.com/';
const target = home + 'c/target';
type Tab = {
  id: number; url: string; windowId?: number; active?: boolean; discarded?: boolean;
  draft?: string; state?: string; pendingUrl?: string; status?: string;
  catalog?: HistoryCatalog; spa?: boolean;
};
type Reply = { id: string; type: string; error?: string; tabId?: number; result?: HistoryCatalog | HistoryItem[] };

// Drive the actual worker through its WebSocket entry point, without contacting a website.
function browser(tabs: Tab[], renderDelay = 0) {
  let now = 0, counter = 0;
  const scans: number[] = [], expanded: number[] = [];
  const created: number[] = [], removed: number[] = [], focused: number[] = [], navigated: number[] = [];
  const pending = new Map<string, (result: Reply) => void>();
  let deliver: (message: { data: string }) => void;
  class Socket {
    static OPEN = 1;
    readyState = 1;
    set onmessage(handler: typeof deliver) { deliver = handler; }
    send(data: string) {
      const reply: Reply = JSON.parse(data);
      pending.get(reply.id)?.(reply);
    }
  }
  const get = (id: number) => {
    const tab = tabs.find(t => t.id === id);
    if (!tab) throw Error('Missing tab');
    return tab;
  };
  const listener = { addListener() {} };
  const chrome = {
    alarms: { create() {}, onAlarm: listener },
    runtime: { onMessage: listener },
    windows: { async update(id: number) { focused.push(id); } },
    tabs: {
      onRemoved: listener,
      connect: () => ({ disconnect() {} }),
      query: async () => tabs.map(t => ({ ...t })),
      get: async (id: number) => ({ ...get(id) }),
      async reload(id: number) { get(id).discarded = false; },
      async create(options: Tab) {
        const tab = { ...options, id: tabs.length + 100, windowId: 1, status: 'complete' };
        created.push(tab.id);
        tabs.push(tab);
        return tab;
      },
      async update(id: number, options: Partial<Tab>) {
        if (options.url) navigated.push(id);
        return Object.assign(get(id), options);
      },
      async remove(id: number) { removed.push(id); },
      async sendMessage(id: number, msg: { type: string; id: string; expand?: boolean }) {
        const tab = get(id);
        const remoteId = new URL(tab.url).pathname.match(/\/(?:c|app|chat|chat\/s)\/([\w-]+)$/)?.[1];
        switch (msg.type) {
          case 'READY':
            return { remoteId, state: tab.state ?? 'IDLE', draft: tab.draft ?? 'empty',
              temporary: tab.url.includes('temporary-chat=true'), hasAnswers: !!remoteId };
          case 'OPEN_HISTORY_LINK':
            if (!tab.spa) return { ok: false };
            tab.url = target;
            return { ok: true };
          case 'TRY_SPA_NEW_CHAT':
            tab.url = home;
            return { ok: true };
          case 'DISPATCH':
            pending.get(msg.id)?.({ ...msg, tabId: id });
            return { accepted: true };
          case 'CAPTURE':
            return now < renderDelay ? { pending: '等待渲染' } : { content: '回复' };
          case 'HISTORY_LIST':
            scans.push(id);
            if (msg.expand) expanded.push(id);
            return tab.catalog;
          case 'HISTORY_READ':
            return now < renderDelay ? { pending: '网页尚未显示完整的问答记录' } : { remoteId, turns: [] };
          case 'LIST_MODELS':
            return { models: [] };
        }
      },
    },
  };
  runInNewContext(worker, {
    chrome, WebSocket: Socket, URL, Blob, Date: { now: () => now }, setInterval() {},
    setTimeout(fn: () => void, ms: number) { now += ms; queueMicrotask(fn); },
  });
  function request(type: string, options: object = { remoteId: 'target' }) {
    const id = String(++counter);
    return new Promise<Reply>((resolve) => {
      pending.set(id, resolve);
      deliver({ data: JSON.stringify({ id, type, provider: 'chatgpt-web', ...options }) });
    });
  }
  return { request, tabs, created, navigated, removed, focused, scans, expanded, elapsed: () => now };
}

test('grouped history merges pin, project and open status and expands just one idle page', async () => {
  const item = { remoteId: 'target', title: '假设检验', open: false };
  const projects = [{ id: 'g-p-stats', title: '概率统计' }, { id: 'g-p-empty', title: '网络', empty: true }];
  const b = browser([
    { id: 1, url: target, status: 'complete', state: 'STREAMING', catalog: { items: [{ ...item, pinned: true }], projects: [] } },
    { id: 2, url: home, status: 'complete', catalog: { items: [{ ...item, projectId: 'g-p-stats' }], projects } },
    { id: 3, url: home, status: 'complete', discarded: true },
  ]);
  const { result } = await b.request('HISTORY_LIST', { grouped: true });
  assert.ok(result && !Array.isArray(result));
  assert.deepEqual(result.items, [{ ...item, open: true, pinned: true, projectId: 'g-p-stats' }]);
  assert.deepEqual(result.projects, projects);
  assert.deepEqual(b.expanded, [2]);
  assert.deepEqual(b.navigated, []);
  const previous = b.scans.length;
  const watch = await b.request('HISTORY_LIST', { watch: ['target'] });
  assert.deepEqual(watch.result, [{ ...item, open: true, title: '' }]);
  assert.equal(b.scans.length, previous);
});

test('project course choices match only unique titles, prefer saved IDs and flag missing courses', () => {
  const project = { id: 'p', title: '概率统计' };
  const match = { id: 'a', title: project.title, subtitle: '' };
  const other = { id: 'b', title: '数理统计', subtitle: '' };
  assert.equal(projectPlan(project, []).canCreate, true);
  assert.equal(projectPlan(project, [other]).courseId, undefined);
  assert.equal(projectPlan(project, [match, other]).courseId, 'a');
  assert.equal(projectPlan(project, [match, other], 'b').courseId, 'b');
  assert.equal(projectPlan(project, [match], null).courseId, null);
  assert.equal(projectPlan(project, [match], 'deleted').courseId, '');
  assert.equal(projectPlan(project, [match, { ...match, id: 'c' }]).courseId, '');
});

test('group search and selection deduplicate pinned project chats and preserve hidden selections', () => {
  const catalog = {
    projects: [{ id: 'stats', title: '概率统计' }, { id: 'network', title: '网络', empty: true }],
    items: [
      { remoteId: '1', title: '假设检验', pinned: true, projectId: 'stats', open: true },
      { remoteId: '2', title: '概率题', projectId: 'stats', open: false },
      { remoteId: '3', title: 'HTTP', open: false },
      { remoteId: '4', title: '已导入', localOnly: true, open: false },
    ],
  };
  const all = historyGroups(catalog, '');
  assert.deepEqual(all.groups.map((g) => g.kind), ['pinned', 'project', 'project', 'recent', 'local']);
  assert.equal(all.groups[2].empty, true);
  assert.deepEqual(all.ids, ['1', '2', '3', '4']);
  const stats = historyGroups(catalog, '概率统计');
  assert.deepEqual(stats.ids, ['1', '2']);
  assert.deepEqual(historyGroups(catalog, '检验').ids, ['1']);
  const selected = toggleHistoryIds(['3', '1'], stats.ids);
  assert.deepEqual(selected, ['3', '1', '2']);
  assert.deepEqual(toggleHistoryIds(selected, stats.ids), ['3']);
});

test('open focuses the exact conversation across windows, even with a draft or active reply', async () => {
  const b = browser([{ id: 1, url: home, active: true }, {
    id: 2, url: home + 'g/project/c/target?model=x#turn', draft: 'different', state: 'STREAMING', windowId: 8,
  }]);
  assert.equal((await b.request('OPEN_CHATGPT')).type, 'OPEN_CHATGPT');
  assert.equal(b.tabs[1].active, true);
  assert.deepEqual(b.focused, [8]);
  assert.deepEqual(b.navigated, []);
  assert.deepEqual(b.created, []);
});

test('only a missing ChatGPT tab is created, including double click and pending navigation', async () => {
  const b = browser([{ id: 1, url: 'https://chatgpt.com.example.org/c/target' }]);
  await Promise.all([b.request('OPEN_CHATGPT'), b.request('OPEN_CHATGPT')]);
  assert.equal(b.created.length, 1);
  assert.equal(b.tabs[1].url, target);
  const loading = browser([{ id: 5, url: '', pendingUrl: target, status: 'loading', windowId: 2 }]);
  await loading.request('OPEN_CHATGPT');
  assert.deepEqual(loading.focused, [2]);
  assert.deepEqual(loading.created, []);
  assert.deepEqual(loading.navigated, []);
});

test('open, follow-up, manual history and capture reuse one idle tab without closing it', async () => {
  for (const type of ['OPEN_CHATGPT', 'DISPATCH', 'HISTORY_READ', 'CAPTURE']) {
    const b = browser([{ id: 4, url: home + 'c/old', status: 'complete', active: false }], 7500);
    const result = await b.request(type);
    assert.equal(result.type, type === 'CAPTURE' ? 'COMPLETE' : type);
    assert.deepEqual(b.navigated, [4]);
    assert.equal(b.tabs[0].url, target);
    assert.equal(b.tabs[0].active, type === 'OPEN_CHATGPT');
    assert.deepEqual(b.created, []);
    assert.deepEqual(b.removed, []);
  }
});

test('auto-sync never navigates, and a manual read may clean up only its own new tab', async () => {
  const b = browser([{ id: 7, url: home }]);
  assert.equal((await b.request('HISTORY_READ', { remoteId: 'target', openOnly: true })).type, 'ERROR');
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.navigated, []);
  const empty = browser([]);
  assert.equal((await empty.request('HISTORY_READ')).type, 'HISTORY_READ');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(empty.created.length, 1);
  assert.deepEqual(empty.removed, empty.created);
});

test('manual import keeps waiting on the same page while prompt and answer pairs are incomplete', async () => {
  const b = browser([{ id: 5, url: target, status: 'complete' }], 33000);
  assert.equal((await b.request('HISTORY_READ')).type, 'HISTORY_READ');
  assert.equal(b.elapsed(), 33000);
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.navigated, []);
  assert.deepEqual(b.removed, []);
});

test('an incomplete import eventually fails without a partial result or an additional tab', async () => {
  const b = browser([{ id: 4, url: target, status: 'complete' }], Infinity);
  const result = await b.request('HISTORY_READ');
  assert.equal(result.type, 'ERROR');
  assert.match(result.error ?? '', /完整的问答/);
  assert.equal(b.elapsed(), 60000);
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.removed, []);
  const auth = browser([{ id: 4, url: target, status: 'complete', state: 'LOGIN_REQUIRED' }]);
  assert.equal((await auth.request('HISTORY_READ')).error, 'LOGIN_REQUIRED');
  assert.equal(auth.elapsed(), 0);
});

test('drafts, streaming replies and in-flight work never cause a new tab or a redirect', async () => {
  for (const props of [{ draft: 'different' }, { state: 'STREAMING' }]) {
    const b = browser([{ id: 1, url: home + 'c/old', ...props }]);
    for (const type of ['OPEN_CHATGPT', 'DISPATCH', 'HISTORY_READ', 'CAPTURE']) {
      assert.equal((await b.request(type)).type, 'ERROR');
    }
    assert.deepEqual(b.navigated, []);
    assert.deepEqual(b.created, []);
  }
  const b = browser([{ id: 9, url: target }]);
  assert.equal((await b.request('DISPATCH')).tabId, 9);
  assert.equal((await b.request('LIST_MODELS', {})).type, 'ERROR');
  assert.equal((await b.request('OPEN_CHATGPT', { remoteId: 'other' })).type, 'ERROR');
  assert.equal((await b.request('OPEN_CHATGPT')).type, 'OPEN_CHATGPT');
  assert.deepEqual(b.navigated, []);
  assert.deepEqual(b.created, []);
});

test('new chats, temporary mode and model listing reuse the current tab', async () => {
  for (const temporary of [true, false]) {
    const b = browser([{ id: 6, url: home + 'c/old' }]);
    assert.equal((await b.request('LIST_MODELS', {})).type, 'MODELS');
    assert.equal((await b.request('DISPATCH', { temporary, text: 'hello' })).tabId, 6);
    assert.equal(b.tabs[0].url, home + (temporary ? '?temporary-chat=true' : ''));
    assert.deepEqual(b.created, []);
  }
});

test('discarded tabs resume in place, and duplicate conversations prefer a usable editor', async () => {
  for (const url of [home, target]) {
    const b = browser([{ id: 1, url, discarded: true }]);
    assert.equal((await b.request('DISPATCH')).tabId, 1);
    assert.equal(b.tabs[0].discarded, false);
    assert.equal(b.tabs[0].url, target);
    assert.deepEqual(b.created, []);
  }
  const b = browser([{ id: 2, url: target, draft: 'different', active: true }, { id: 3, url: target }]);
  assert.equal((await b.request('DISPATCH')).tabId, 3);
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.navigated, []);
});

test('a matching draft can be submitted only in the intended conversation', async () => {
  const b = browser([{ id: 7, url: target, draft: 'same' }]);
  assert.equal((await b.request('DISPATCH', { remoteId: 'other', text: 'question' })).type, 'ERROR');
  assert.equal((await b.request('DISPATCH', { remoteId: 'target', text: 'question' })).tabId, 7);
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.navigated, []);
});

test('invalid remote IDs and existing temporary conversations cannot trigger navigation', async () => {
  const empty = browser([]);
  for (const remoteId of ['', '../other', 'https://example.org/', undefined]) {
    assert.equal((await empty.request('OPEN_CHATGPT', { remoteId })).type, 'ERROR');
  }
  assert.deepEqual(empty.created, []);
  const b = browser([{ id: 1, url: home + 'c/old?temporary-chat=true' }]);
  assert.equal((await b.request('OPEN_CHATGPT')).type, 'ERROR');
  assert.deepEqual(b.created, []);
  assert.deepEqual(b.navigated, []);
});

test('history can read rendered answers before the page or composer is ready', async () => {
  const b = browser([{ id: 5, url: target, status: 'loading', state: 'LOADING' }]);
  const reply = await b.request('HISTORY_READ');
  assert.equal(reply.type, 'HISTORY_READ');
  assert.equal(b.elapsed(), 0);
  assert.deepEqual(b.navigated, []);
});

test('history prefers an existing sidebar link without a full page load', async () => {
  const b = browser([{ id: 5, url: home + 'c/previous', status: 'complete', spa: true }]);
  assert.equal((await b.request('HISTORY_READ')).type, 'HISTORY_READ');
  assert.deepEqual(b.navigated, []);
  assert.equal(b.tabs[0].url, target);
});

test('other history sources merge open tabs with sidebar links and never navigate an unrelated tab', async () => {
  for (const [provider, base] of Object.entries({
    'gemini-web': 'https://gemini.google.com/u/2/app/',
    'claude-web': 'https://claude.ai/chat/',
    'deepseek-web': 'https://chat.deepseek.com/a/chat/s/',
    'doubao-web': 'https://www.doubao.com/chat/',
    'qianwen-web': 'https://www.qianwen.com/chat/',
  })) {
    const item = { remoteId: 'target', title: '相同标题', open: false };
    const b = browser([
      { id: 1, url: target, status: 'complete' },
      { id: 2, url: base + 'other', status: 'complete', draft: 'different', catalog: { items: [item], projects: [] } },
    ]);
    const { result } = await b.request('HISTORY_LIST', { provider, grouped: true });
    assert.ok(result && !Array.isArray(result));
    assert.equal(result.items.length, 2);
    assert.deepEqual(result.items[0], item);
    assert.deepEqual(b.scans, [2]);
    assert.equal((await b.request('HISTORY_READ', { provider, remoteId: 'target', openOnly: true })).type, 'ERROR');
    assert.equal((await b.request('HISTORY_READ', { provider, remoteId: 'other' })).type, 'HISTORY_READ');
    assert.equal((await b.request('HISTORY_READ', { provider, remoteId: 'target' })).type, 'HISTORY_READ');
    assert.equal(b.tabs.at(-1)?.url, base + 'target');
    assert.deepEqual(b.navigated, []);
    assert.deepEqual(b.created, [102]);
    await new Promise<void>(resolve => setImmediate(resolve)); // cleanup follows the reply
    assert.deepEqual(b.removed, [102]);
  }
});
