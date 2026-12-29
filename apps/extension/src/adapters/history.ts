import type { Answer, HistorySnapshot, Provider } from '../../../../shared/bridge';

import { sidebarCatalog, conversationLink } from './sidebar';
import { webCatalog } from '../conversations';
import { timelineSelector, walkTimeline, type ReadOptions } from './virtual-history';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

export function historyLinks() {
  return sidebarCatalog().items;
}

type Selectors = { user: string; assistant: string; done?: string };
type Reader = {
  historySelectors?: Selectors;
  remoteId: () => string | undefined;
  temporary: () => boolean;
  checkReadyState: (historySwitch?: boolean) => string;
  prepareImages?: (node: HTMLElement) => Promise<void>;
  capture: (node: HTMLElement, widgetFrame?: HTMLIFrameElement, imagesReady?: boolean) => Promise<Answer>;
  userContent: (node: HTMLElement, imagesReady?: boolean) => Promise<string>;
};

// Image-only prompts have an accepted prompt container but no text bubble.
const user = '[data-accepted-prompt-id],[data-user-message-bubble],[data-message-author-role="user"],article[data-turn="user"]';
const assistant = '[data-chatgpt-assistant-response],[data-message-author-role="assistant"],article[data-turn="assistant"]';
const selector = user + ',' + assistant;
function nodes(selectors?: Selectors) {
  if (selectors) {
    const tags = selectors.user + ',' + selectors.assistant;
    return [...document.querySelectorAll<HTMLElement>(tags)].filter(row =>
      !row.closest('nav,aside,[role=navigation],[hidden],[aria-hidden=true],form,[contenteditable=true],.ds-think-content,[data-role=thinking]') &&
      !row.parentElement?.closest(tags));
  }
  const root = document.querySelector('main') ?? document;
  const rows = [...root.querySelectorAll<HTMLElement>(selector)].filter((node) =>
    !node.parentElement?.closest(selector) && !node.closest('[hidden],[aria-hidden=true]'));
  // Only discard intermediate output when the same turn has a visible final answer.
  const finished = new Set(rows.filter(row => row.matches(assistant) && row.hasAttribute('data-final-response'))
    .map(row => row.closest('[data-turn-key]')).filter(Boolean));
  return rows.filter(row => row.matches(user) || row.hasAttribute('data-final-response') || !finished.has(row.closest('[data-turn-key]')));
}

export function lastChatGPTTurn() {
  const rows = nodes();
  const answer = rows.at(-1);
  if (!answer?.matches(assistant)) return;
  const group = answer.closest('[data-turn-key]');
  // The current ChatGPT UI groups the prompt, intermediate output and final response together.
  const prompt = group && answer.hasAttribute('data-final-response')
    ? rows.reverse().find(row => row.matches(user) && row.closest('[data-turn-key]') === group)
    : rows.at(-2);
  if (prompt?.matches(user) && (!group || !group.querySelector(user) || group.contains(prompt)))
    return { prompt, answer };
}

// Let ChatGPT's router reuse the existing page and cache. Never read the previous
// turn under a new URL, even while React is replacing the conversation.
let departing: HTMLElement[] = [];
export async function openHistoryLink(site: Reader & { discardHistoryDraft: () => Promise<void> }, remoteId: string, fromUrl: string) {
  if (!/^[\w-]{1,160}$/.test(remoteId)) throw Error('原网页地址无效');
  if (site.remoteId() === remoteId) return { ok: true };
  if (location.href !== fromUrl || site.temporary()) throw Error('ChatGPT 网页已切换，请重试');
  const state = site.checkReadyState(true);
  if (state === 'STREAMING') throw Error('网页仍在生成回复，请稍后重试');
  if (state !== 'IDLE' && state !== 'LOADING') throw Error(state);
  await site.discardHistoryDraft();
  if (location.href !== fromUrl || site.temporary()) throw Error('ChatGPT 网页已切换，请重试');
  const link = conversationLink(remoteId);
  if (!link) return { ok: false };
  const previous = nodes();
  departing = previous;
  link.click();
  const detached = () => site.remoteId() === remoteId && previous.every((n) => !n.isConnected);
  if (!detached()) await new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => { if (detached()) finish(); });
    const timer = setTimeout(finish, 1700);
    function finish() { observer.disconnect(); clearTimeout(timer); resolve(); }
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
  const ok = detached();
  if (ok || location.href === fromUrl) departing = [];
  return { ok };
}

function fingerprint(node: HTMLElement) {
  // Preserve the keys of text prompts imported before we started reading the wrapper.
  if (node.hasAttribute('data-accepted-prompt-id')) {
    const bubble = node.querySelector<HTMLElement>('[data-user-message-bubble],[data-message-author-role="user"]');
    if (bubble) node = bubble;
    else if (node.dataset.acceptedPromptId) return node.dataset.acceptedPromptId;
  }
  const id = node.dataset.messageId || node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId;
  if (id) return id;
  const clone = node.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button, .sr-only, [data-testid*="thought"], [data-d-component=card]').forEach((n) => n.remove());
  const text = normalize(clone.textContent ?? '');
  let value = 0;
  for (let i = 0; i < text.length; i++) value = (Math.imul(value, 31) + text.charCodeAt(i)) | 0;
  return text.length + '-' + value;
}

function ready(site: Reader, id: string) {
  if (site.remoteId() !== id || site.temporary()) throw Error('会话已切换或为临时对话');
  const status = site.checkReadyState();
  if (status === 'CAPTCHA_REQUIRED' || status === 'LOGIN_REQUIRED') throw Error(status);
  // The composer may mount late or be absent in a read-only thread.
  return status === 'IDLE' || status === 'LOADING';
}

const loading = '.result-streaming,.streaming-animation,[data-is-streaming=true],[role=progressbar]:not([aria-valuenow]),[data-d-component=loading-block]';
function pendingReason(rows: HTMLElement[], offset: number, selectors?: Selectors) {
  if (document.querySelector('main[aria-busy=true],main [data-d-component=loading-block],main [data-testid="conversation-skeleton"]'))
    return '原网页尚未加载完整历史';
  if (!rows.length || rows.length % 2 || rows.length < offset * 2 ||
      rows.some((n, i) => !n.matches(i % 2 ? selectors?.assistant ?? assistant : selectors?.user ?? user)))
    return '网页尚未显示完整的问答记录';
  const numbers = new Set<number>();
  for (const row of rows) {
    if (row.matches(loading) || row.querySelector(loading)) return '网页中的图文仍在加载';
    const n = row.closest('[data-testid^="conversation-turn-"]')?.getAttribute('data-testid')?.match(/^conversation-turn-(\d+)$/);
    if (n) numbers.add(Number(n[1]));
  }
  const indices = [...numbers];
  if (indices.some((n, i) => i ? n !== indices[i-1] + 1 : n > 1))
    return '原网页尚未加载完整历史';
}

function historyTitle(remoteId: string, provider: Provider, turns: HistorySnapshot['turns']) {
  const link = provider === 'chatgpt-web' ? conversationLink(remoteId) : undefined;
  const title = (provider !== 'chatgpt-web' ? webCatalog(provider).items.find(i => i.remoteId === remoteId)?.title :
    normalize(link?.getAttribute('aria-label') || link?.textContent || '').slice(0, 512)) ||
    document.title.replace(/^ChatGPT\s*[-–—|]\s*|\s*[-–—|]\s*ChatGPT$/i, '').trim().slice(0, 512);
  return title && !/^(ChatGPT|Gemini|Google Gemini|Claude|DeepSeek|豆包|千问)$/i.test(title) ? title : turns[0]?.question.slice(0, 40) ?? '';
}

function virtualPair(row: HTMLElement, followed: boolean) {
  const visible = (selector: string) => [...row.querySelectorAll<HTMLElement>(selector)]
    .filter(n => !n.closest('[hidden],[aria-hidden=true],.sr-only,[data-testid*="thought"],[data-role=thinking]'));
  const prompt = visible(user)[0];
  const state = row.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state');
  if (!prompt || (state && state !== 'complete') || row.querySelector(loading)) return;
  const final = visible('[data-final-response]')[0] ??
    visible('[data-chatgpt-assistant-response],[data-message-author-role=assistant]')
      .find(n => !n.closest('[data-transcript-key*="reasoning"]') && n.querySelector('[data-response-body],.markdown'));
  if (final) return { prompt, response: final };
  // Some interrupted turns have only a short, visible assistant message followed
  // by the next prompt. Never take hidden reasoning or an unfinished last turn.
  if (state === 'complete' && followed) {
    const publicReplies = visible('[data-turn-transcript] [data-markdown-text-style="assistant-message"]')
      .filter(n => n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && !n.closest('[inert],[aria-expanded=false]'));
    if (publicReplies.length === 1) return { prompt, response: publicReplies[0] };
  }
}

// An empty rich-card container can coexist with a separate Markdown body.
// Restrict the fallback to explicit response text, never a whole turn or toolbar.
async function captureHistoryAnswer(site: Reader, response: HTMLElement, imagesReady = false) {
  const answer = await site.capture(response, undefined, imagesReady);
  if (answer.content.trim() || answer.widget || site.historySelectors) return answer;
  const body = [...response.querySelectorAll<HTMLElement>('[data-markdown-text-style=assistant-message],.markdown,[data-dil-response]')]
    .find(n => n.textContent?.trim() && n.getClientRects().length &&
      !n.closest('[hidden],[aria-hidden=true],.sr-only,[data-testid*="thought"],[data-role=thinking],[role=toolbar],button'));
  return body ? site.capture(body, undefined, true) : answer;
}

async function readTimeline(site: Reader, host: HTMLElement, remoteId: string, offset: number, options: ReadOptions, report?: (text: string) => void) {
  let full = false;
  const result = await walkTimeline(host, options, () => ready(site, remoteId), async (node, index, followed) => {
    const pair = virtualPair(node, followed);
    if (!pair) return { pending: '问答尚未显示完整' };
    const { prompt, response } = pair;
    const key = fingerprint(prompt) + ':' + fingerprint(response);
    if (index < offset && !full && (!options.expectedKeys || key === options.expectedKeys[index])) return { key };
    const before = response.textContent;
    const question = await site.userContent(prompt);
    if (!question.trim() || /!\[[^\]]*\]\(blob:/.test(question)) return { pending: '提问文字或图片尚未加载完成' };
    const answer = await captureHistoryAnswer(site, response);
    if (!answer.content.trim() && !answer.widget) return { pending: '回答正文尚未显示' };
    if (!prompt.isConnected || !response.isConnected || response.textContent !== before ||
        node.querySelector(loading) || key !== fingerprint(prompt) + ':' + fingerprint(response)) return { pending: '内容正在变化' };
    if (index === 0 && offset && !options.openOnly && options.expectedKeys?.length === offset && key !== options.expectedKeys[0])
      full = true;
    if (index < offset && !full) return { key };
    return { key, pair: { question, answer } };
  }, report);
  if ('pending' in result) return result;
  if (!result.keys.length || (!full && result.keys.length < offset)) return { pending: '原网页尚未加载完整历史' };
  return { remoteId, title: historyTitle(remoteId, 'chatgpt-web', result.turns), ...result, ...(full ? { full: true } : {}) };
}

export async function readPageHistory(site: Reader, remoteId: string, offset: number, report?: (text: string) => void, provider: Provider = 'chatgpt-web', options: ReadOptions = {}): Promise<HistorySnapshot | { pending: string; needsRender?: boolean; emptyTurn?: number }> {
  const changing = { pending: '网页问答仍在更新' };
  if (!ready(site, remoteId)) return changing;
  if (departing.length) {
    if (departing.some(node => node.isConnected)) return { pending: '正在等待上一条对话退出' };
    departing = [];
  }
  const selectors = site.historySelectors;
  const virtual = provider === 'chatgpt-web' && document.querySelector<HTMLElement>('main [data-virtualized-turn]');
  if (virtual) {
    const host = virtual.closest<HTMLElement>(timelineSelector);
    if (!host) return { pending: '正在定位对话滚动区域' };
    return readTimeline(site, host, remoteId, offset, options, report);
  }
  const initial = nodes(selectors);
  const pending = pendingReason(initial, offset, selectors);
  if (pending) return { pending };
  const text = initial.map(node => node.textContent);
  const complete = document.readyState !== 'loading' &&
    !document.querySelector('main [aria-busy=true],main [data-d-component=loading-block]') &&
    (selectors ? !!selectors.done && !!initial.at(-1)?.querySelector(selectors.done)
      : !!initial.at(-1)?.matches('[data-final-response],:has([data-final-response],[data-testid="copy-turn-action-button"])'));
  await pause(complete ? 100 : 400);
  if (!ready(site, remoteId)) return changing;
  const rows = nodes(selectors);
  if (rows.length !== initial.length || rows.some((el, i) => el !== initial[i] || el.textContent !== text[i]) ||
      pendingReason(rows, offset, selectors)) return changing;
  const keys: string[] = [], turns: HistorySnapshot['turns'] = [];
  // Prefetch images across several turns without concurrently toggling live cards.
  const images = rows.slice(offset * 2).filter((node) => node.querySelector('img'));
  if (images.length && site.prepareImages) {
    report?.('正在读取图片…');
    let next = 0;
    const prepare = site.prepareImages;
    await Promise.all(Array.from({ length: Math.min(4, images.length) }, async () => {
      while (next < images.length && site.remoteId() === remoteId) await prepare(images[next++]);
    }));
  }
  let lastReport = -Infinity;
  for (let i = 0; i < rows.length; i += 2) {
    const prompt = rows[i], response = rows[i+1];
    keys.push(fingerprint(prompt) + ':' + fingerprint(response));
    if (i / 2 < offset) continue;
    if (site.remoteId() !== remoteId || !prompt.isConnected || !response.isConnected) return changing;
    if (Date.now() - lastReport > 350) {
      report?.('正在读取第 ' + (i / 2 + 1) + ' / ' + rows.length / 2 + ' 轮');
      lastReport = Date.now();
    }
    const question = await site.userContent(prompt, !!site.prepareImages);
    if (!question.trim() || /!\[[^\]]*\]\(blob:/.test(question)) return { pending: '提问文字或图片尚未加载完成' };
    const answer = await captureHistoryAnswer(site, response, !!site.prepareImages);
    if (!answer.content.trim() && !answer.widget) {
      if (provider !== 'chatgpt-web') return { pending: '回答内容尚未加载完成' };
      return { pending: '第 ' + (i / 2 + 1) + ' 轮回答正文尚未显示', emptyTurn: i / 2 + 1, needsRender: document.hidden };
    }
    turns.push({ question, answer });
  }
  if (!ready(site, remoteId)) return changing;
  const end = nodes(selectors);
  if (end.length !== rows.length || end.some((node, i) => node !== rows[i] || node.textContent !== text[i]) || pendingReason(end, offset, selectors)) return changing;
  return { remoteId, title: historyTitle(remoteId, provider, turns), keys, turns };
}
