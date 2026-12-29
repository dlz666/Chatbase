import { webCatalog } from './conversations';
import chatgpt from './adapters/chatgpt.adapter';
import gemini from './adapters/gemini.adapter';
import claude from './adapters/claude.adapter';
import { deepseek, doubao, qianwen } from './adapters/china';
import { readSidebar, sidebarCatalog } from './adapters/sidebar';
import { readPageHistory, openHistoryLink } from './adapters/history';
import type { Dispatch, Widget } from '../../../shared/bridge';

declare global {
  interface Window {
    __CHATBASE_CS_CLEANUP__?: () => void;
  }
}

try { window.__CHATBASE_CS_CLEANUP__?.(); } catch { /* ignore */ }

const sites = {
  'chatgpt.com': ['chatgpt-web', chatgpt],
  'gemini.google.com': ['gemini-web', gemini],
  'claude.ai': ['claude-web', claude],
  'chat.deepseek.com': ['deepseek-web', deepseek],
  'www.doubao.com': ['doubao-web', doubao],
  'www.qianwen.com': ['qianwen-web', qianwen],
} as const;
const [provider, site] = sites[location.hostname as keyof typeof sites];
const isGenericBrand = (s?: string) => !s || /^(chatgpt|gemini|claude)$/i.test(s.trim());
let busy = false;

const onConnect = (port: chrome.runtime.Port) => {
  if (port.name !== 'chatbase-keepalive') return;
  port.onMessage.addListener((msg) => {
    if (msg?.type === 'PING') port.postMessage({ type: 'PONG', busy });
  });
};

function runExclusive(task: () => Promise<unknown>, reply: (res?: unknown) => void, busyErr?: string) {
  if (busy) {
    if (busyErr) reply({ error: busyErr });
    return false;
  }
  busy = true;
  task().finally(() => { busy = false; }).then(reply, (e: Error) => reply({ error: e.message }));
  return true;
}

const onMessage = (job: Dispatch & { id: string; type: string; offset?: number; fromUrl?: string; historySwitch?: boolean; openOnly?: boolean; retryVisible?: boolean; expectedKeys?: string[]; expand?: boolean; progress?: boolean }, _: chrome.runtime.MessageSender, reply: (res?: unknown) => void) => {
  if (job.provider !== provider) return;

  if (job.type === 'READY') {
    return reply({ state: busy ? 'STREAMING' : site.checkReadyState(provider === 'chatgpt-web' && job.historySwitch), remoteId: site.remoteId(), hasAnswers: site.hasAnswers(), draft: site.draftState(job.text), temporary: site.temporary() });
  }
  if (job.type === 'HISTORY_LIST') {
    if (provider !== 'chatgpt-web') return reply(webCatalog(provider));
    if (!job.expand || busy) return reply(sidebarCatalog());
    return runExclusive(readSidebar, reply, '侧栏正在读取');
  }
  if (job.provider === 'chatgpt-web' && job.type === 'OPEN_HISTORY_LINK' && job.remoteId && job.fromUrl)
    return runExclusive(() => openHistoryLink(chatgpt, job.remoteId!, job.fromUrl!), reply, '网页正在处理消息');
  if (job.type === 'HISTORY_READ' && job.remoteId)
    return runExclusive(() => readPageHistory(site, job.remoteId!, job.offset ?? 0, job.progress
      ? (text) => { void chrome.runtime.sendMessage({ type: 'HISTORY_PROGRESS', id: job.id, text }).catch(() => {}); }
      : undefined, provider, { openOnly: job.openOnly, retryVisible: job.retryVisible, expectedKeys: job.expectedKeys }), reply, '网页正在处理消息');
  if (job.type === 'TRY_SPA_NEW_CHAT') {
    if (busy) return reply({ ok: false });
    site.trySpaNewChat(1600).then((ok) => reply({ ok }), () => reply({ ok: false }));
    return true;
  }
  if (job.type === 'LIST_MODELS') return runExclusive(() => site.listModels(), reply, '网页正在处理消息，请稍后再同步模型列表');
  if (job.type === 'CAPTURE' && job.remoteId) return runExclusive(() => site.recapture(job.remoteId!, job.text), reply, '网页正在处理消息');
  if (job.type !== 'DISPATCH' || busy) return;

  busy = true;
  const emit = (data: object) => chrome.runtime.sendMessage({ id: job.id, ...data }).catch(() => {});
  const fail = (error: string) => { busy = false; emit({ type: 'ERROR', error }); };

  (async () => {
    if (job.remoteId && site.remoteId() !== job.remoteId) throw Error('网页会话不匹配');
    if (!job.remoteId) await site.startNewChat(job);
    const resolvedModel = job.model || job.thinkingLevel ? await site.selectModel(job.model, job.thinkingLevel) : site.currentModel();
    let content = '', widget: Widget | undefined;
    await site.submitPrompt(job, () =>
      site.observeAssistantResponse(
        () => emit({ type: 'SUBMITTED' }),
        (text) => emit({ type: 'DELTA', content: (content = text) }),
        (w) => { widget = w; },
        (remoteId, figures) => {
          busy = false;
          const live = site.currentModel();
          const finalModel =
            (!isGenericBrand(live) ? live : undefined) ||
            (!isGenericBrand(resolvedModel) ? resolvedModel : undefined) ||
            ([job.model, job.thinkingLevel].filter(Boolean).join(' ') || undefined);
          emit({ type: 'COMPLETE', content, widget, figures, remoteId, model: finalModel });
        },
        fail
      )
    );
  })().catch((e: Error) => fail(e.message));
  reply({ accepted: true });
};

chrome.runtime.onConnect.addListener(onConnect);
chrome.runtime.onMessage.addListener(onMessage);
window.__CHATBASE_CS_CLEANUP__ = () => {
  chrome.runtime.onConnect.removeListener(onConnect);
  chrome.runtime.onMessage.removeListener(onMessage);
};
