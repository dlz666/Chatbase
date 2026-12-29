import { conversationId } from './conversations';
import { conversationPrefix, type Dispatch, type Provider, type HistoryItem, type HistoryCatalog } from '../../../shared/bridge';

const homes: Record<Provider, string> = {
  'chatgpt-web': 'https://chatgpt.com/',
  'gemini-web': 'https://gemini.google.com/app',
  'claude-web': 'https://claude.ai/new',
  'deepseek-web': 'https://chat.deepseek.com/',
  'doubao-web': 'https://www.doubao.com/chat/',
  'qianwen-web': 'https://www.qianwen.com/',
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

async function probeTab(tabId: number, provider: Provider, text = '', allowInject = false, historySwitch = false) {
  const msg = { type: 'READY', provider, text, historySwitch };
  let status = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => null);
  if (!status && allowInject) {
    await ensureScriptsInjected(tabId);
    status = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => null);
  }
  return status;
}

function buildProviderUrl(provider: Provider, remoteId: string | undefined, temporary: boolean | undefined, openTabs: chrome.tabs.Tab[]): string {
  const home = homes[provider], prefix = conversationPrefix[provider];
  if (provider === 'chatgpt-web' && temporary && !remoteId) return 'https://chatgpt.com/?temporary-chat=true';
  if (provider === 'gemini-web') {
    const acct = openTabs.find((t) => t.url && /\/u\/\d+\/app/.test(t.url))?.url?.match(/(\/u\/\d+)\/app/)?.[1] ?? '';
    if (acct) return remoteId ? `https://gemini.google.com${acct}/app/${encodeURIComponent(remoteId)}` : `https://gemini.google.com${acct}/app`;
  }
  return remoteId ? prefix + encodeURIComponent(remoteId) : home;
}

async function queryIdleTabs(provider: Provider) {
  const origin = new URL(homes[provider]).origin;
  return (await chrome.tabs.query({ url: `${origin}/*` })).filter((t) => t.id && t.url && !t.discarded && !isTabBusy(t.id));
}

type Job = Dispatch & { id: string; type: 'DISPATCH' };
type ModelsJob = { id: string; provider: Provider; type: 'LIST_MODELS' };
type ReadJob = { id: string; provider: Provider; type: 'HISTORY_READ' | 'CAPTURE'; remoteId: string; openOnly?: boolean; progress?: boolean };
type OpenJob = { id: string; provider: 'chatgpt-web'; type: 'OPEN_CHATGPT'; remoteId: string; fromHistory?: boolean };
type ChatGPTJob = Job | ModelsJob | ReadJob | OpenJob;
const chatId = (url?: string) => url && new URL(url).pathname.match(/\/c\/([\w-]{1,160})\/?$/)?.[1];
type ChatTab = chrome.tabs.Tab & { id: number };
let historyTab: { id: number; remoteId: string } | undefined;
const manualHistory = (job: ChatGPTJob) =>
  (job.type === 'HISTORY_READ' && !job.openOnly) || (job.type === 'OPEN_CHATGPT' && !!job.fromHistory);
type TabSelection = { tabId: number; created?: boolean; alternatives?: number[]; restore?: () => Promise<void> };

async function focusTab(tabId: number) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  if (!tab) throw Error('ChatGPT 标签页已关闭');
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function selectChatGPTTab(job: ChatGPTJob, attempt = 0): Promise<TabSelection> {
  const remoteId = job.type === 'LIST_MODELS' ? undefined : job.remoteId;
  const temporary = job.type === 'DISPATCH' && !!job.temporary;
  const needsId = job.type !== 'DISPATCH' && job.type !== 'LIST_MODELS';
  if (job.provider !== 'chatgpt-web' || ((needsId || remoteId !== undefined) && !/^[\w-]{1,160}$/.test(remoteId ?? '')))
    throw Error('缺少原网页地址');
  const url = buildProviderUrl('chatgpt-web', remoteId, temporary, []);
  const foreground = job.type === 'OPEN_CHATGPT';
  const importing = manualHistory(job);
  const openOnly = 'openOnly' in job && job.openOnly;
  // A just-created tab can still have an empty committed URL on the next click.
  const candidates = sortByActive(await chrome.tabs.query({}), true).filter((tab): tab is ChatTab =>
    tab.id !== undefined && !!(tab.pendingUrl || tab.url)?.startsWith(homes['chatgpt-web']));
  // Stick to the same tab for the import list, even if focus changes.
  // Release it if the user closed it or navigated elsewhere.
  const previous = importing && historyTab;
  const pinned = previous && candidates.find(t => t.id === previous.id && chatId(t.pendingUrl || t.url) === previous.remoteId);
  const tabs = pinned ? [pinned] : candidates;
  const matching = tabs.filter(t => remoteId && chatId(t.pendingUrl || t.url) === remoteId);
  if (matching.length) {
    if (foreground) return { tabId: matching[0].id };
    const available = matching.filter(t => !isTabBusy(t.id) && !(openOnly && t.discarded));
    let tab = available.find(t => !t.discarded) ?? available[0];
    if (!tab) throw Error('原网页正在处理消息或已休眠');
    if (job.type === 'DISPATCH' && available.length > 1) {
      for (const candidate of available) {
        if (candidate.discarded || candidate.pendingUrl || candidate.status === 'loading') continue;
        const status = await probeTab(candidate.id, 'chatgpt-web', job.text, true);
        if (status?.state === 'IDLE' && status.remoteId === remoteId && !status.temporary && status.draft !== 'different') {
          tab = candidate;
          break;
        }
      }
    }
    if (tab.discarded) await chrome.tabs.reload(tab.id);
    return { tabId: tab.id, alternatives: available.filter(t => t !== tab && !t.discarded).map(t => t.id) };
  }
  if (openOnly) throw Error('原网页已关闭');
  if (!tabs.length) {
    if (importing) throw Error('请先打开一个已登录的 ChatGPT 标签页，导入会复用该页');
    const tab = await chrome.tabs.create({ url, active: foreground });
    if (tab.id === undefined) throw Error('无法打开 ChatGPT 网页');
    return { tabId: tab.id, created: true };
  }

  let idle: ChatTab | undefined;
  let loading: ChatTab | undefined;
  let auth: ChatTab | undefined;
  let reason = 'ChatGPT 网页正在处理消息，请稍后重试';
  for (const tab of tabs) {
    if (isTabBusy(tab.id)) continue;
    if (tab.discarded || tab.pendingUrl || tab.status === 'loading') {
      loading ??= tab;
      reason = 'ChatGPT 网页正在加载或已休眠，请打开该标签页后重试';
      continue;
    }
    const status = await probeTab(tab.id, 'chatgpt-web', job.type === 'DISPATCH' ? job.text : '', true, importing);
    if (!status || status.state === 'LOADING') {
      loading ??= tab;
      reason = 'ChatGPT 网页未就绪，请检查标签页后重试';
      continue;
    }
    if (status.state === 'STREAMING') continue;
    if (status.state === 'LOGIN_REQUIRED' || status.state === 'CAPTCHA_REQUIRED') {
      auth = tab;
      reason = status.state;
      continue;
    }
    if (status.state !== 'IDLE') continue;
    if (job.type === 'LIST_MODELS') return { tabId: tab.id };
    if (!remoteId && !status.remoteId && !status.hasAnswers && status.temporary === temporary && status.draft !== 'different')
      return { tabId: tab.id };
    if (!importing && status.draft !== 'empty') {
      reason = 'ChatGPT 网页有草稿或附件，已保留。请先处理后重试';
      continue;
    }
    if (status.temporary && (importing || status.hasAnswers)) {
      reason = '请先结束 ChatGPT 网页上的临时对话，再重试';
      continue;
    }
    if (!idle || (idle.active && !tab.active)) idle = tab;
    if (importing && !idle.active) break;
  }
  if (!idle) {
    if (loading && attempt < 10) {
      if (loading.discarded && !attempt) await chrome.tabs.reload(loading.id);
      await sleep(400);
      return selectChatGPTTab(job, attempt + 1);
    }
    if (auth) await focusTab(auth.id);
    throw Error(reason);
  }
  // Recheck after probing the other tabs, before leaving the current conversation.
  const current = await chrome.tabs.get(idle.id);
  const status = await probeTab(idle.id, 'chatgpt-web', '', false, importing);
  if (isTabBusy(idle.id) || current.pendingUrl || current.url !== idle.url || status?.state !== 'IDLE' ||
      (!importing && status.draft !== 'empty') || (status.temporary && (importing || status.hasAnswers))) throw Error('ChatGPT 网页已变化，请检查后重试');
  if (!remoteId && !temporary && !status.temporary) {
    const spa = await chrome.tabs.sendMessage(idle.id, { type: 'TRY_SPA_NEW_CHAT', provider: 'chatgpt-web' }, { frameId: 0 }).catch(() => null);
    if (spa?.ok) return { tabId: idle.id };
  }
  if (importing && remoteId && current.url) {
    // Select before clicking so Chrome can run the timeline's layout callbacks.
    const restore = foreground ? undefined : await wakeHistoryTab(idle.id, remoteId, current.url).catch(() => undefined);
    try {
      await switchHistoryTab(idle.id, current.url, remoteId, url);
      return { tabId: idle.id, restore };
    } catch (e) {
      await restore?.().catch(() => {});
      throw e;
    }
  }
  await chrome.tabs.update(idle.id, { url });
  return { tabId: idle.id };
}

async function switchHistoryTab(id: number, fromUrl: string, remoteId: string, url: string) {
  const route = await chrome.tabs.sendMessage(id,
    { type: 'OPEN_HISTORY_LINK', provider: 'chatgpt-web', remoteId, fromUrl }, { frameId: 0 }).catch(() => null);
  if (route?.error) throw Error(route.error);
  if (route?.ok) return;
  const after = await chrome.tabs.get(id);
  if (conversationId('chatgpt-web', after.pendingUrl || after.url) === remoteId) {
    // Force a fresh document if the previous rows outlived the SPA timeout.
    if (route && !after.pendingUrl && after.status === 'complete') await chrome.tabs.reload(id);
    return;
  }
  if (after.pendingUrl || after.url !== fromUrl) throw Error('网页已切换到其他对话，请重试');
  // Missing link or ignored click. No second draft check during page updates.
  await chrome.tabs.update(id, { url });
}

// Serialize only selection and reservation. Replies can stream independently.
let selecting = Promise.resolve();
function acquireChatGPTTab(job: ChatGPTJob) {
  const result = selecting.then(async () => {
    const selection = await selectChatGPTTab(job);
    const { tabId } = selection;
    if (manualHistory(job) && 'remoteId' in job && job.remoteId) historyTab = { id: tabId, remoteId: job.remoteId };
    if (job.type === 'OPEN_CHATGPT') await focusTab(tabId);
    else jobs.set(job.id, { tabId });
    return selection;
  });
  selecting = result.then(() => {}, () => {});
  return result;
}

async function openChatGPT(job: OpenJob) {
  await acquireChatGPTTab(job);
  send({ type: job.type, id: job.id });
}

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
  const tabId = job.provider === 'chatgpt-web' ? (await acquireChatGPTTab(job)).tabId : await findTab(job);
  if (job.provider !== 'chatgpt-web') {
    if (isTabBusy(tabId)) throw Error('该网页正在处理另一条消息');
    jobs.set(id, { tabId });
  }

  for (let i = 0; i < 70 && jobs.has(id); i++) {
    if (i) await sleep(450);
    if (job.provider === 'chatgpt-web') {
      const page = await chrome.tabs.get(tabId);
      if (page.pendingUrl || page.status === 'loading') continue;
    }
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
    if (!remoteId && (status.remoteId || status.hasAnswers)) {
      if (i < 20) continue;
      if (job.provider === 'chatgpt-web') throw Error('未能切换到空白对话，已停止发送');
    }
    if (job.provider === 'chatgpt-web') {
      if (status.draft === 'different') throw Error('ChatGPT 网页有其他草稿或附件，已保留。请先处理后重试');
      if (status.temporary && !job.temporary) throw Error('网页已切换为临时对话，已停止发送');
    }
    const entry = jobs.get(id);
    if (!entry) return;
    try { entry.port = chrome.tabs.connect(tabId, { name: 'chatbase-keepalive' }); } catch { /* ignore */ }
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

async function findModelTab(job: ModelsJob) {
  if (job.provider === 'chatgpt-web') return acquireChatGPTTab(job);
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
  return { tabId, created: openedNew };
}

async function listModels(job: ModelsJob) {
  const { tabId, created } = await findModelTab(job);
  try {
    for (let i = 0; i < (created ? 40 : 12) && jobs.has(job.id); i++) {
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

async function historyList(job: { id: string; type: 'HISTORY_LIST'; provider: Provider; watch?: string[]; grouped?: boolean }) {
  const { provider } = job;
  const origin = new URL(homes[provider]).origin + '/';
  const tabs = sortByActive(await chrome.tabs.query({ url: origin + '*' }), true).filter(tab => tab.url?.startsWith(origin));
  const items = new Map<string, HistoryItem>();
  const projects = new Map<string, HistoryCatalog['projects'][number]>();
  const watch = job.watch && new Set(job.watch);
  if (!watch && job.grouped && provider === 'chatgpt-web') historyTab = undefined;
  let incomplete = false;
  if (!watch) {
    // Snapshot all eligible sidebars, but expand folders on at most one page.
    const candidates = tabs.filter((tab): tab is ChatTab => !!tab.id && !tab.discarded && tab.status === 'complete' &&
      !isTabBusy(tab.id) && !tab.pendingUrl && !!tab.url?.startsWith(origin) &&
      !new URL(tab.url).pathname.startsWith('/settings'));
    const read = async (tab: ChatTab, expand: boolean) => {
      const result: HistoryCatalog | HistoryItem[] | undefined =
        await chrome.tabs.sendMessage(tab.id, { ...job, expand }, { frameId: 0 }).catch(() => undefined);
      if (Array.isArray(result)) return { items: result, projects: [] } as HistoryCatalog;
      if (Array.isArray(result?.items) && Array.isArray(result.projects)) return result;
    };
    const sources = await Promise.all(candidates.map(async (tab) => {
      const status = await probeTab(tab.id, provider, '', true).catch(() => null);
      if (!status || ['LOGIN_REQUIRED', 'CAPTCHA_REQUIRED'].includes(status.state)) return;
      const catalog = await read(tab, false);
      if (catalog) return { tab, catalog, idle: status.state === 'IDLE' };
    }));
    const preferred = sources.find((s) => s?.idle && s.catalog.projects.length) ??
      sources.find((s) => s?.idle && s.catalog.items.length) ?? sources.find((s) => s?.idle);
    if (provider === 'chatgpt-web' && job.grouped && preferred && !isTabBusy(preferred.tab.id)) {
      const expanded = await read(preferred.tab, true);
      if (expanded) preferred.catalog = expanded;
      incomplete = !expanded || !!expanded.incomplete;
    } else if (provider === 'chatgpt-web' && job.grouped && candidates.length) incomplete = true;
    for (const source of sources) {
      if (!source) continue;
      for (const project of source.catalog.projects) {
        if (!projects.has(project.id) || project.empty) projects.set(project.id, project);
      }
      for (const item of source.catalog.items) {
        const entry = items.get(item.remoteId) ?? { ...item, open: false };
        if (item.pinned) entry.pinned = true;
        entry.projectId ??= item.projectId;
        items.set(item.remoteId, entry);
      }
    }
  }
  for (const tab of tabs) {
    if (!tab.url) continue;
    const remoteId = conversationId(provider, tab.url);
    if (!remoteId || (watch && (!watch.has(remoteId) || tab.discarded))) continue;
    const entry = items.get(remoteId) ?? { remoteId, title: watch ? '' : (tab.title || remoteId).slice(0, 512), open: true };
    entry.open = true;
    items.set(remoteId, entry);
    if (provider !== 'chatgpt-web') continue;
    const path = new URL(tab.url).pathname;
    const projectId = path.match(/^\/g\/(g-p-[\w-]+)\/c\//)?.[1];
    if (projectId) entry.projectId ??= projectId.match(/^g-p-[a-f0-9]{32}(?=-|$)/i)?.[0] ?? projectId;
  }
  const result: HistoryCatalog = {
    items: [...items.values()], projects: [...projects.values()], incomplete,
  };
  send({ id: job.id, type: job.type, result: job.grouped && !watch ? result : result.items });
}

// ChatGPT manual imports reuse one tab. Other providers use an isolated read tab.
async function acquireHistoryTab(job: ReadJob): Promise<TabSelection> {
  if (job.provider === 'chatgpt-web') return acquireChatGPTTab(job);
  if (job.type !== 'HISTORY_READ' || !/^[\w-]{1,160}$/.test(job.remoteId)) throw Error('原网页地址无效');
  const origin = new URL(homes[job.provider]).origin;
  const tabs = await chrome.tabs.query({ url: origin + '/*' });
  const matching = tabs.filter(t => t.id && conversationId(job.provider, t.pendingUrl || t.url) === job.remoteId);
  const available = matching.filter(t => !isTabBusy(t.id!) && !t.discarded);
  const tab = available[0];
  let tabId = tab?.id;
  if (!tabId) {
    if (job.openOnly) throw Error('原网页已关闭或正在使用');
    if (matching.some(t => isTabBusy(t.id!))) throw Error('原网页正在处理消息，请稍后重试');
    const url = buildProviderUrl(job.provider, job.remoteId, false, tabs);
    tabId = (await chrome.tabs.create({ url, active: false })).id;
  }
  if (!tabId || isTabBusy(tabId)) throw Error('网页正在使用或无法打开');
  jobs.set(job.id, { tabId });
  return { tabId, created: !tab, alternatives: available.slice(1).map(t => t.id!) };
}

// Only manual imports select a tab. Leave the window's focus alone, and
// restore the prior selection unless the user moved elsewhere during the read.
async function wakeHistoryTab(id: number, remoteId: string, fromUrl?: string) {
  const page = await chrome.tabs.get(id);
  if (page.active || page.pendingUrl ||
      (fromUrl ? page.url !== fromUrl : conversationId('chatgpt-web', page.url) !== remoteId)) return;
  const { windowId } = page;
  const previous = (await chrome.tabs.query({ windowId, active: true })).find(t => t.active && t.windowId === windowId);
  if (!previous?.id || previous.id === id || isTabBusy(previous.id)) return;
  await chrome.tabs.update(id, { active: true });
  return async () => {
    const current = await chrome.tabs.get(id);
    if (!current.active || current.windowId !== windowId || current.pendingUrl ||
        (current.url !== fromUrl && conversationId('chatgpt-web', current.url) !== remoteId)) return;
    if ((await chrome.tabs.get(previous.id!)).windowId === windowId)
      await chrome.tabs.update(previous.id!, { active: true });
  };
}

async function readConversation(job: ReadJob) {
  let last = '';
  const report = (text: string) => {
    if (job.progress && last !== text) send({ type: 'HISTORY_PROGRESS', id: job.id, text: last = text });
  };
  report('正在定位网页…');
  const { tabId, created, alternatives = [], restore } = await acquireHistoryTab(job);
  const candidates = [tabId, ...alternatives];
  const history = job.type === 'HISTORY_READ';
  const deadline = Date.now() + (history ? 60000 : 25000);
  let pending = '原网页尚未加载完成';
  let attempts = 0;
  let restoreTab = restore;
  let retried = !!restore;
  let empty: { id: number; turn: number; since: number } | undefined;
  report('正在加载原对话…');
  try {
    do {
      for (const id of candidates) {
        const current = jobs.get(job.id);
        if (!current) return;
        if (!id || (current.tabId !== id && isTabBusy(id))) continue;
        current.tabId = id;
        const page = await chrome.tabs.get(id).catch(() => null);
        if (!page) { if (candidates.length === 1) throw Error('网页标签已关闭'); continue; }
        if (!page.pendingUrl && page.url?.startsWith('https://chatgpt.com/auth/')) throw Error('LOGIN_REQUIRED');
        if (page.pendingUrl) continue;
        if (conversationId(job.provider, page.url) !== job.remoteId) {
          if (page.status === 'complete' && page.url && page.url !== 'about:blank' && job.provider !== 'chatgpt-web') {
            const redirected = await probeTab(id, job.provider);
            if (redirected?.state === 'CAPTCHA_REQUIRED') throw Error(redirected.state);
            if (redirected?.state === 'LOGIN_REQUIRED' || new URL(page.url).origin !== new URL(homes[job.provider]).origin)
              throw Error('LOGIN_REQUIRED');
            if (attempts >= 2) throw Error('未能定位原对话，请在对应网页打开后重试');
          }
          continue;
        }
        if (page.status !== 'complete' && !history) continue;
        const status = await probeTab(id, job.provider, '', page.status === 'complete');
        if (!status) continue;
        if (['CAPTCHA_REQUIRED', 'LOGIN_REQUIRED'].includes(status.state)) throw Error(status.state);
        if (history && job.provider === 'chatgpt-web' && status.remoteId !== job.remoteId &&
            !job.openOnly && attempts < 2) {
          pending = '正在等待会话切换';
          continue;
        }
        if (status.remoteId !== job.remoteId || status.temporary) throw Error('无法读取所选会话，请打开原对话后重试');
        if (status.state === 'STREAMING') {
          if (!history) throw Error('网页正在生成回复');
          pending = '网页仍在生成回复';
          continue;
        }
        if (!status.hasAnswers) {
          if (history && status.state === 'IDLE') pending = '尚未识别到网页中的回答';
          continue;
        }
        if (status.state !== 'IDLE' && !(history && status.state === 'LOADING')) continue;
        const result = await chrome.tabs.sendMessage(id, retried ? { ...job, retryVisible: true } : job, { frameId: 0 }).catch(() => null);
        if (!result && history) { pending = '正在等待网页桥接就绪'; continue; }
        if (result?.pending) {
          pending = result.pending;
          if (history && job.provider === 'chatgpt-web' && !job.openOnly) {
            if (result.emptyTurn) {
              if (empty?.id !== id || empty.turn !== result.emptyTurn)
                empty = { id, turn: result.emptyTurn, since: Date.now() };
              const elapsed = Date.now() - empty.since;
              if (elapsed > 8000) throw Error(pending + '。请切到原对话重试，已保留本地记录');
              if (elapsed < 1000) continue;
            }
            if (result.needsRender && !retried) {
              retried = true;
              restoreTab = await wakeHistoryTab(id, job.remoteId).catch(() => undefined);
              if (restoreTab) report('正在加载后台标签页中的回答…');
            }
          }
          continue;
        }
        if (!result || result.error) throw Error(result?.error || '未能读取网页对话，请重新加载扩展');
        if (new Blob([JSON.stringify(result)]).size > 31_900_000) throw Error('本次读取内容过大，已保留本地记录');
        if (restoreTab) {
          await restoreTab().catch(() => {});
          restoreTab = undefined;
        }
        report('正在保存到本地…');
        send(job.type === 'CAPTURE' ? { ...result, id: job.id, type: 'COMPLETE' } : { id: job.id, type: job.type, result });
        return;
      }
      if (job.openOnly || !jobs.has(job.id)) break;
      report(pending);
      await sleep(history && attempts < 2 ? [150, 350][attempts++] : 500);
    } while (Date.now() < deadline);
    throw Error(history ? pending + '。请在原网页加载完整对话后重试' : pending + '，已保留本地记录');
  } finally {
    if (restoreTab) await restoreTab().catch(() => {});
    releaseJob(job.id);
    if (created) {
      const page = await chrome.tabs.get(tabId).catch(() => null);
      if (page && !page.active && !page.pendingUrl && conversationId(job.provider, page.url) === job.remoteId && !isTabBusy(tabId)) {
        const status = await probeTab(tabId, job.provider);
        if (status?.draft === 'empty' && status.state === 'IDLE') await chrome.tabs.remove(tabId).catch(() => {});
      }
    }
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
    const handler = job.type === 'OPEN_CHATGPT' ? openChatGPT :
      job.type === 'HISTORY_LIST' ? historyList : job.type === 'HISTORY_READ' || job.type === 'CAPTURE' ? readConversation :
      job.type === 'LIST_MODELS' ? listModels : job.type === 'DISPATCH' ? dispatch : null;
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
