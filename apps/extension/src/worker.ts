import type { Dispatch, Provider } from '../../../shared/bridge';

const routes: Record<Provider, [string, string]> = {
  'chatgpt-web': ['https://chatgpt.com/', 'https://chatgpt.com/c/'],
  'gemini-web': ['https://gemini.google.com/app', 'https://gemini.google.com/app/'],
  'claude-web': ['https://claude.ai/new', 'https://claude.ai/chat/'],
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sortByActive = (tabs: chrome.tabs.Tab[], activeFirst: boolean) =>
  [...tabs].sort((a, b) => (activeFirst ? Number(b.active) - Number(a.active) : Number(a.active) - Number(b.active)));

let socket: WebSocket;
let backoff = 1000;
const jobs = new Map<string, { tabId: number; port?: chrome.runtime.Port }>();

const send = (event: object) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
};
const releaseJob = (id: string) => {
  try { jobs.get(id)?.port?.disconnect(); } catch { /* ignore */ }
  jobs.delete(id);
};
const fail = (id: string, error: string) => {
  releaseJob(id);
  send({ type: 'ERROR', id, error });
};
const isTabBusy = (tabId: number) => [...jobs.values()].some((e) => e.tabId === tabId);

async function ensureScriptsInjected(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['main-world.js'], world: 'MAIN' }).catch(() => null);
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }).catch(() => null);
}

async function probeTab(tabId: number, provider: Provider, text = '', allowInject = false) {
  const msg = { type: 'READY', provider, text };
  let status = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => null);
  if (!status && allowInject) {
    await ensureScriptsInjected(tabId);
    status = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => null);
  }
  return status;
}

function buildProviderUrl(provider: Provider, remoteId: string | undefined, temporary: boolean | undefined, openTabs: chrome.tabs.Tab[]): string {
  const [home, prefix] = routes[provider];
  if (provider === 'chatgpt-web' && temporary && !remoteId) return 'https://chatgpt.com/?temporary-chat=true';
  if (provider === 'gemini-web') {
    const acct = openTabs.find((t) => t.url && /\/u\/\d+\/app/.test(t.url))?.url?.match(/(\/u\/\d+)\/app/)?.[1] ?? '';
    if (acct) return remoteId ? `https://gemini.google.com${acct}/app/${encodeURIComponent(remoteId)}` : `https://gemini.google.com${acct}/app`;
  }
  return remoteId ? prefix + encodeURIComponent(remoteId) : home;
}

async function queryIdleTabs(provider: Provider) {
  const origin = new URL(routes[provider][0]).origin;
  return (await chrome.tabs.query({ url: `${origin}/*` })).filter((t) => t.id && t.url && !t.discarded && !isTabBusy(t.id));
}

type Job = Dispatch & { id: string; type: 'DISPATCH' };

async function findTab(job: Job): Promise<number> {
  const tabs = await queryIdleTabs(job.provider);
  const finalUrl = buildProviderUrl(job.provider, job.remoteId, job.temporary, tabs);
  if (!job.temporary) {
    let draftConflict = false;
    for (const tab of sortByActive(tabs, true)) {
      const status = await probeTab(tab.id!, job.provider, job.text, tab.status === 'complete');
      if (!status || status.temporary || status.state !== 'IDLE') continue;
      if (job.remoteId) {
        if (status.remoteId !== job.remoteId) continue;
        if (status.draft === 'different' && job.provider !== 'gemini-web') {
          draftConflict = true;
          continue;
        }
        return tab.id!;
      }
      if (!status.remoteId && !status.hasAnswers && (job.provider === 'gemini-web' || status.draft !== 'different')) return tab.id!;
    }
    if (!job.remoteId || tabs.length >= 2) {
      for (const tab of sortByActive(tabs, false)) {
        const status = await probeTab(tab.id!, job.provider, job.text);
        if (!status || status.temporary || status.state !== 'IDLE' || (job.provider !== 'gemini-web' && status.draft !== 'empty')) continue;
        if (!job.remoteId) {
          const spa = await chrome.tabs.sendMessage(tab.id!, { type: 'TRY_SPA_NEW_CHAT', provider: job.provider }, { frameId: 0 }).catch(() => null);
          if (!spa?.ok) {
            await chrome.tabs.update(tab.id!, { url: finalUrl });
            await sleep(600);
          }
        } else {
          await chrome.tabs.update(tab.id!, { url: finalUrl });
          await sleep(600);
        }
        return tab.id!;
      }
    }
    if (draftConflict) throw Error('网页有其他草稿，已保留。请先处理该草稿或打开空白新对话');
  }
  return (await chrome.tabs.create({ url: finalUrl, active: false })).id!;
}

async function dispatch(job: Job) {
  const { remoteId, id } = job;
  const tabId = await findTab(job);
  if (isTabBusy(tabId)) throw Error('该网页正在处理另一条消息');
  await probeTab(tabId, job.provider, job.text, true);
  let port: chrome.runtime.Port | undefined;
  try { port = chrome.tabs.connect(tabId, { name: 'chatbase-keepalive' }); } catch { /* ignore */ }
  jobs.set(id, { tabId, port });

  for (let i = 0; i < 70 && jobs.has(id); i++) {
    if (i) await sleep(450);
    port?.postMessage({ type: 'PING' });
    const status = await probeTab(tabId, job.provider, job.text, true);
    if (!jobs.has(id)) return;
    if (!status || status.state === 'LOADING') continue;
    if (status.state === 'CAPTCHA_REQUIRED' || status.state === 'LOGIN_REQUIRED') {
      await chrome.tabs.update(tabId, { active: true });
      return fail(id, status.state);
    }
    if (status.state !== 'IDLE') {
      if (i < 12) continue;
      throw Error('网页正在生成回复');
    }
    if (remoteId && status.remoteId !== remoteId) {
      if (i < 25) continue;
      throw Error('网页会话已变化，请检查对应标签页');
    }
    if (!remoteId && (status.remoteId || status.hasAnswers) && i < 20) continue;
    const result = await chrome.tabs.sendMessage(tabId, job, { frameId: 0 });
    if (!result?.accepted) throw Error('网页没有接收请求');
    return;
  }
  throw Error('网页未就绪，请检查登录、验证码或扩展权限');
}

chrome.runtime.onMessage.addListener((event, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined || sender.frameId !== 0 || jobs.get(event?.id)?.tabId !== tabId) return;
  if (event.type === 'COMPLETE' || event.type === 'ERROR') {
    releaseJob(event.id);
    if (event.error === 'CAPTCHA_REQUIRED') chrome.tabs.update(tabId, { active: true });
  }
  send(event);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  for (const [id, entry] of jobs) if (entry.tabId === tabId) fail(id, '网页标签已关闭');
});

async function capture(job: Dispatch & { id: string; type: 'CAPTURE' }) {
  if (job.provider !== 'chatgpt-web' || !job.remoteId) throw Error('缺少原网页地址');
  const tabs = await chrome.tabs.query({ url: 'https://chatgpt.com/*' });
  const tab = tabs.find((t) => t.url && !t.discarded && new URL(t.url).pathname.endsWith('/c/' + job.remoteId));
  if (!tab?.id) throw Error('请先打开对应的 ChatGPT 对话');
  if (isTabBusy(tab.id)) throw Error('原网页正在处理消息');
  jobs.set(job.id, { tabId: tab.id });
  try {
    await ensureScriptsInjected(tab.id);
    const result = await chrome.tabs.sendMessage(tab.id, job, { frameId: 0 });
    if (!result?.content || result.error) throw Error(result?.error || '未读取到回复');
    send({ ...result, id: job.id, type: 'COMPLETE' });
  } finally {
    releaseJob(job.id);
  }
}

async function listModels(job: { id: string; provider: Provider; type: 'LIST_MODELS' }) {
  const tabs = await queryIdleTabs(job.provider);
  let tabId: number | undefined, openedNew = false;
  for (const tab of sortByActive(tabs, true)) {
    const status = await probeTab(tab.id!, job.provider, '', tab.status === 'complete');
    if (status && status.state !== 'STREAMING') {
      tabId = tab.id!;
      break;
    }
  }
  if (tabId === undefined) {
    tabId = (await chrome.tabs.create({ url: buildProviderUrl(job.provider, undefined, false, tabs), active: false })).id!;
    openedNew = true;
  }
  jobs.set(job.id, { tabId });
  try {
    for (let i = 0; i < (openedNew ? 40 : 12) && jobs.has(job.id); i++) {
      if (i) await sleep(450);
      const status = await probeTab(tabId, job.provider, '', true);
      if (!status || status.state === 'LOADING') continue;
      if (status.state === 'CAPTCHA_REQUIRED' || status.state === 'LOGIN_REQUIRED') {
        await chrome.tabs.update(tabId, { active: true });
        throw Error(status.state);
      }
      if (status.state === 'STREAMING') throw Error('网页正在生成回复，请稍后再同步模型列表');
      const res = await chrome.tabs.sendMessage(tabId, { type: 'LIST_MODELS', provider: job.provider, id: job.id }, { frameId: 0 });
      if (res?.error) throw Error(res.error);
      send({
        type: 'MODELS',
        id: job.id,
        provider: job.provider,
        current: res?.current,
        currentThinkingLevel: res?.currentThinkingLevel,
        models: Array.isArray(res?.models) ? res.models : [],
        thinkingLevels: Array.isArray(res?.thinkingLevels) ? res.thinkingLevels : undefined,
      });
      return;
    }
    throw Error('网页未就绪，请先打开或登录对应网页标签后重试');
  } finally {
    releaseJob(job.id);
  }
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  socket = new WebSocket('ws://127.0.0.1:4318/ws/bridge');
  socket.onopen = () => {
    backoff = 1000;
    send({ type: 'HELLO', version: chrome.runtime.getManifest().version });
  };
  socket.onmessage = ({ data }) => {
    const job = JSON.parse(data);
    const handler = job.type === 'CAPTURE' ? capture : job.type === 'LIST_MODELS' ? listModels : job.type === 'DISPATCH' ? dispatch : null;
    handler?.(job).catch((e: Error) => fail(job.id, e.message));
  };
  socket.onclose = () => {
    for (const id of [...jobs.keys()]) releaseJob(id);
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 30000);
  };
}

setInterval(() => {
  send({ type: 'PING' });
  for (const e of jobs.values()) { try { e.port?.postMessage({ type: 'PING' }); } catch { /* ignore */ } }
}, 15000);

chrome.alarms.create('reconnect', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(connect);
connect();
