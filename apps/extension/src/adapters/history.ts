import type { Answer, HistorySnapshot, Provider } from '../../../../shared/bridge';

import { sidebarCatalog, conversationLink } from './sidebar';
import { webCatalog } from '../conversations';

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
  checkReadyState: () => string;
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
export async function openHistoryLink(site: Reader & { draftState: (text: string) => string }, remoteId: string) {
  const link = conversationLink(remoteId);
  if (!link || site.temporary() || site.draftState('') !== 'empty' || site.checkReadyState() !== 'IDLE') return { ok: false };
  const previous = nodes();
  const before = location.href;
  link.click();
  const detached = () => site.remoteId() === remoteId && previous.every((n) => !n.isConnected);
  if (!detached()) await new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => { if (detached()) finish(); });
    const timer = setTimeout(finish, 1700);
    function finish() { observer.disconnect(); clearTimeout(timer); resolve(); }
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
  return { ok: detached(), changed: before !== location.href };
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

export async function readPageHistory(site: Reader, remoteId: string, offset: number, report?: (text: string) => void, provider: Provider = 'chatgpt-web'): Promise<HistorySnapshot | { pending: string }> {
  const changing = { pending: '网页问答仍在更新' };
  if (!ready(site, remoteId)) return changing;
  const selectors = site.historySelectors;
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
  const link = selectors ? undefined : conversationLink(remoteId);
  const title = (selectors ? webCatalog(provider).items.find(i => i.remoteId === remoteId)?.title :
    normalize(link?.getAttribute('aria-label') || link?.textContent || '').slice(0, 512)) ||
    document.title.replace(/^ChatGPT\s*[-–—|]\s*|\s*[-–—|]\s*ChatGPT$/i, '').trim().slice(0, 512);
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
    const answer = await site.capture(response, undefined, !!site.prepareImages);
    if (!answer.content.trim() && !answer.widget) return { pending: '回答内容尚未加载完成' };
    turns.push({ question, answer });
  }
  if (!ready(site, remoteId)) return changing;
  const end = nodes(selectors);
  if (end.length !== rows.length || end.some((node, i) => node !== rows[i] || node.textContent !== text[i]) || pendingReason(end, offset, selectors)) return changing;
  return { remoteId, title: title && !/^(ChatGPT|Gemini|Google Gemini|Claude|DeepSeek|豆包|千问)$/i.test(title) ? title : turns[0]?.question.slice(0, 40) ?? '', keys, turns };
}
