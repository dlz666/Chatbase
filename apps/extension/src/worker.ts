import type { Dispatch, Provider } from '../../../shared/bridge';

const routes: Record<Provider, [string, string]> = {
  'chatgpt-web': ['https://chatgpt.com/', 'https://chatgpt.com/c/'],
  'gemini-web': ['https://gemini.google.com/app', 'https://gemini.google.com/app/'],
  'claude-web': ['https://claude.ai/new', 'https://claude.ai/chat/'],
};

let socket: WebSocket;
let backoff = 1000;
const jobs = new Map<string, { tabId: number; port?: chrome.runtime.Port }>();

const send = (event: object) => {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(event));
  }
};

function releaseJob(id: string) {
  const entry = jobs.get(id);
  if (entry?.port) {
    try {
      entry.port.disconnect();
    } catch {
      // ignore
    }
  }
  jobs.delete(id);
}

function fail(id: string, error: string) {
  releaseJob(id);
  send({ type: 'ERROR', id, error });
}

type Job = Dispatch & { id: string; type: 'DISPATCH' };

async function ensureScriptsInjected(tabId: number) {
  await chrome.scripting
    .executeScript({
      target: { tabId },
      files: ['main-world.js'],
      world: 'MAIN',
    })
    .catch(() => null);
  await chrome.scripting
    .executeScript({
      target: { tabId },
      files: ['content.js'],
    })
    .catch(() => null);
}

async function probe(tabId: number, job: Job) {
  const message = { type: 'READY', provider: job.provider, text: job.text };
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => null);
}

function isTabBusy(tabId: number): boolean {
  for (const entry of jobs.values()) {
    if (entry.tabId === tabId) return true;
  }
  return false;
}

function buildProviderUrl(
  provider: Provider,
  remoteId: string | undefined,
  temporary: boolean | undefined,
  openTabs: chrome.tabs.Tab[]
): string {
  const [home, prefix] = routes[provider];
  if (provider === 'chatgpt-web' && temporary && !remoteId) {
    return 'https://chatgpt.com/?temporary-chat=true';
  }
  if (provider === 'gemini-web') {
    const acctTab = openTabs.find((t) => t.url && /\/u\/\d+\/app/.test(t.url));
    const acctPrefix = acctTab?.url?.match(/(\/u\/\d+)\/app/)?.[1] ?? '';
    if (acctPrefix) {
      return remoteId
        ? `https://gemini.google.com${acctPrefix}/app/${encodeURIComponent(remoteId)}`
        : `https://gemini.google.com${acctPrefix}/app`;
    }
  }
  return remoteId ? prefix + encodeURIComponent(remoteId) : home;
}

async function findTab(job: Job): Promise<number> {
  const origin = new URL(routes[job.provider][0]).origin;
  const tabs = (await chrome.tabs.query({ url: origin + '/*' })).filter(
    (t) => t.id && t.url && !t.discarded && !isTabBusy(t.id)
  );
  const finalUrl = buildProviderUrl(job.provider, job.remoteId, job.temporary, tabs);

  if (!job.temporary) {
    const sorted = [...tabs].sort((a, b) => Number(b.active) - Number(a.active));
    let draftConflict = false;

    // Pass 1: Look for an open tab already matching the exact conversation (or already on a blank new chat)
    for (const tab of sorted) {
      const tabId = tab.id!;
      let status = await probe(tabId, job);
      if (!status && tab.status === 'complete') {
        await ensureScriptsInjected(tabId);
        status = await probe(tabId, job);
      }
      if (!status || status.temporary) continue;

      if (job.remoteId) {
        if (status.remoteId !== job.remoteId) continue;
        if (status.state === 'IDLE' && status.draft === 'different') {
          if (job.provider === 'gemini-web') return tabId;
          draftConflict = true;
          continue;
        }
        if (status.state === 'IDLE') return tabId;
      } else {
        const draftOk = job.provider === 'gemini-web' || status.draft !== 'different';
        if (!status.remoteId && !status.hasAnswers && status.state === 'IDLE' && draftOk) {
          return tabId;
        }
      }
    }

    // Pass 2: Reuse an existing idle tab when appropriate:
    // - For a new chat (!job.remoteId): try fast SPA New-Chat click first, else navigate to home.
    // - For an existing chat (job.remoteId) when >= 2 provider tabs are already open: reuse an idle
    //   background tab to navigate to `finalUrl` so Main + Side can stay warm in 2 tabs without tab sprawl.
    if (!job.remoteId || tabs.length >= 2) {
      // Prefer reusing a background tab first so we don't disturb an active foreground tab
      const reusable = [...tabs].sort((a, b) => Number(a.active) - Number(b.active));
      for (const tab of reusable) {
        const tabId = tab.id!;
        const status = await probe(tabId, job);
        const draftOk = job.provider === 'gemini-web' || status?.draft === 'empty';
        if (status && !status.temporary && status.state === 'IDLE' && draftOk) {
          if (!job.remoteId) {
            const spa = await chrome.tabs
              .sendMessage(
                tabId,
                { type: 'TRY_SPA_NEW_CHAT', provider: job.provider },
                { frameId: 0 }
              )
              .catch(() => null);
            if (!spa?.ok) {
              await chrome.tabs.update(tabId, { url: finalUrl });
              await new Promise((r) => setTimeout(r, 600));
            }
          } else {
            await chrome.tabs.update(tabId, { url: finalUrl });
            await new Promise((r) => setTimeout(r, 600));
          }
          return tabId;
        }
      }
    }

    if (draftConflict) {
      throw Error('网页有其他草稿，已保留。请先处理该草稿或打开空白新对话');
    }
  }

  const created = await chrome.tabs.create({ url: finalUrl, active: false });
  return created.id!;
}

async function dispatch(job: Job) {
  const { remoteId, id } = job;
  const tabId = await findTab(job);
  if (isTabBusy(tabId)) throw Error('该网页正在处理另一条消息');

  if (!(await probe(tabId, job))) {
    await ensureScriptsInjected(tabId);
  }
  let port: chrome.runtime.Port | undefined;
  try {
    port = chrome.tabs.connect(tabId, { name: 'chatbase-keepalive' });
  } catch {
    // ignore
  }
  jobs.set(id, { tabId, port });

  for (let i = 0; i < 70 && jobs.has(id); i++) {
    if (i) await new Promise((r) => setTimeout(r, 450));
    port?.postMessage({ type: 'PING' });
    let status = await probe(tabId, job);
    if (!status) {
      await ensureScriptsInjected(tabId);
      status = await probe(tabId, job);
    }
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
      // Allow time if a reused tab was just navigated to `remoteId` via chrome.tabs.update()
      if (i < 25) continue;
      throw Error('网页会话已变化，请检查对应标签页');
    }
    // Wait if chrome.tabs.update() to blank new chat is still mid-navigation
    if (!remoteId && (status.remoteId || status.hasAnswers) && i < 20) {
      continue;
    }
    const result = await chrome.tabs.sendMessage(tabId, job, { frameId: 0 });
    if (!result?.accepted) throw Error('网页没有接收请求');
    return;
  }
  throw Error('网页未就绪，请检查登录、验证码或扩展权限');
}

chrome.runtime.onMessage.addListener((event, sender) => {
  const tabId = sender.tab?.id;
  const entry = jobs.get(event?.id);
  if (tabId === undefined || sender.frameId !== 0 || entry?.tabId !== tabId) return;
  if (event.type === 'COMPLETE' || event.type === 'ERROR') {
    releaseJob(event.id);
    if (event.error === 'CAPTCHA_REQUIRED') {
      chrome.tabs.update(tabId, { active: true });
    }
  }
  send(event);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  for (const [id, entry] of jobs) {
    if (entry.tabId === tabId) fail(id, '网页标签已关闭');
  }
});

// Read an already open, matching conversation. Never navigate or use the send path.
async function capture(job: Dispatch & { id: string; type: 'CAPTURE' }) {
  if (job.provider !== 'chatgpt-web' || !job.remoteId) throw Error('缺少原网页地址');
  const tabs = await chrome.tabs.query({ url: 'https://chatgpt.com/*' });
  const tab = tabs.find(
    (t) => t.url && !t.discarded && new URL(t.url).pathname.endsWith('/c/' + job.remoteId)
  );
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

// Inspect available models from an existing (or background-opened) tab for the provider.
async function listModels(job: { id: string; provider: Provider; type: 'LIST_MODELS' }) {
  const origin = new URL(routes[job.provider][0]).origin;
  const tabs = (await chrome.tabs.query({ url: origin + '/*' })).filter(
    (t) => t.id && t.url && !t.discarded && !isTabBusy(t.id)
  );
  const sorted = [...tabs].sort((a, b) => Number(b.active) - Number(a.active));
  let tabId: number | undefined;
  let openedNew = false;

  for (const tab of sorted) {
    const id = tab.id!;
    let status = await chrome.tabs
      .sendMessage(id, { type: 'READY', provider: job.provider, text: '' }, { frameId: 0 })
      .catch(() => null);
    if (!status && tab.status === 'complete') {
      await ensureScriptsInjected(id);
      status = await chrome.tabs
        .sendMessage(id, { type: 'READY', provider: job.provider, text: '' }, { frameId: 0 })
        .catch(() => null);
    }
    if (status && status.state !== 'STREAMING') {
      tabId = id;
      break;
    }
  }

  if (tabId === undefined) {
    const finalUrl = buildProviderUrl(job.provider, undefined, false, tabs);
    const created = await chrome.tabs.create({ url: finalUrl, active: false });
    tabId = created.id!;
    openedNew = true;
  }

  jobs.set(job.id, { tabId });
  try {
    const maxAttempts = openedNew ? 40 : 12;
    for (let i = 0; i < maxAttempts && jobs.has(job.id); i++) {
      if (i) await new Promise((r) => setTimeout(r, 450));
      let status = await chrome.tabs
        .sendMessage(tabId, { type: 'READY', provider: job.provider, text: '' }, { frameId: 0 })
        .catch(() => null);
      if (!status) {
        await ensureScriptsInjected(tabId);
        status = await chrome.tabs
          .sendMessage(tabId, { type: 'READY', provider: job.provider, text: '' }, { frameId: 0 })
          .catch(() => null);
      }
      if (!status || status.state === 'LOADING') continue;
      if (status.state === 'CAPTCHA_REQUIRED' || status.state === 'LOGIN_REQUIRED') {
        await chrome.tabs.update(tabId, { active: true });
        throw Error(status.state);
      }
      if (status.state === 'STREAMING') {
        throw Error('网页正在生成回复，请稍后再同步模型列表');
      }
      const result = await chrome.tabs.sendMessage(
        tabId,
        { type: 'LIST_MODELS', provider: job.provider, id: job.id },
        { frameId: 0 }
      );
      if (result?.error) throw Error(result.error);
      send({
        type: 'MODELS',
        id: job.id,
        provider: job.provider,
        current: result?.current,
        currentThinkingLevel: result?.currentThinkingLevel,
        models: Array.isArray(result?.models) ? result.models : [],
        thinkingLevels: Array.isArray(result?.thinkingLevels) ? result.thinkingLevels : undefined,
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
    if (job.type === 'CAPTURE') capture(job).catch((e) => fail(job.id, e.message));
    if (job.type === 'LIST_MODELS') listModels(job).catch((e) => fail(job.id, e.message));
    if (job.type === 'DISPATCH') {
      dispatch(job).catch((e) => fail(job.id, e.message));
    }
  };
  socket.onclose = () => {
    for (const id of [...jobs.keys()]) releaseJob(id);
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 30000);
  };
}

setInterval(() => {
  send({ type: 'PING' });
  for (const entry of jobs.values()) {
    try {
      entry.port?.postMessage({ type: 'PING' });
    } catch {
      // ignore
    }
  }
}, 15000);

chrome.alarms.create('reconnect', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(connect);
connect();
