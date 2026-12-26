import type { Answer, HistoryItem, HistorySnapshot } from '../../../../shared/bridge';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

export function historyLinks(): HistoryItem[] {
  const items = new Map<string, HistoryItem>();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('nav a[href], aside a[href], [data-testid*="sidebar"] a[href]')) {
    const url = new URL(a.href, location.href);
    const id = url.pathname.match(/\/c\/([\w-]{1,160})\/?$/)?.[1];
    const title = normalize(a.innerText || a.textContent || a.title).slice(0, 512);
    if (id && url.origin === location.origin && title) items.set(id, { remoteId: id, title, open: false });
  }
  return [...items.values()];
}

type Reader = {
  remoteId: () => string | undefined;
  temporary: () => boolean;
  checkReadyState: () => string;
  capture: (node: HTMLElement) => Promise<Answer>;
  userContent: (node: HTMLElement) => Promise<string>;
};

const user = '[data-user-message-bubble],[data-message-author-role="user"],article[data-turn="user"]';
const assistant = '[data-chatgpt-assistant-response],[data-message-author-role="assistant"],article[data-turn="assistant"]';
const selector = user + ',' + assistant;
function nodes() {
  const root = document.querySelector('main') ?? document;
  return [...root.querySelectorAll<HTMLElement>(selector)].filter((node) =>
    !node.parentElement?.closest(selector) && !node.closest('[hidden],[aria-hidden=true]'));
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

function fingerprint(node: HTMLElement) {
  const id = node.dataset.messageId || node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId;
  if (id) return id;
  const clone = node.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button, .sr-only, [data-testid*="thought"], [data-d-component=card]').forEach((n) => n.remove());
  const text = normalize(clone.textContent ?? '');
  let value = 0;
  for (let i = 0; i < text.length; i++) value = (Math.imul(value, 31) + text.charCodeAt(i)) | 0;
  return text.length + '-' + value;
}

function verify(site: Reader, id: string) {
  if (site.remoteId() !== id || site.temporary()) throw Error('会话已切换或为临时对话');
  const status = site.checkReadyState();
  if (status === 'CAPTCHA_REQUIRED' || status === 'LOGIN_REQUIRED') throw Error(status);
  if (status === 'STREAMING') throw Error('网页正在生成回复，请完成后重试');
}

function checkOrder(rows: HTMLElement[]) {
  const numbers = new Set<number>();
  for (const row of rows) {
    const n = row.closest('[data-testid^="conversation-turn-"]')?.getAttribute('data-testid')?.match(/^conversation-turn-(\d+)$/);
    if (n) numbers.add(Number(n[1]));
  }
  const indices = [...numbers];
  if (indices.some((n, i) => i ? n !== indices[i-1] + 1 : n > 1))
    throw Error('请在原网页加载完整历史后重试');
  if (!rows.length || rows.length % 2 || rows.some((n, i) => !n.matches(i % 2 ? assistant : user)))
    throw Error('网页没有完整的问答记录，请等待加载完成');
}

export async function readPageHistory(site: Reader, remoteId: string, offset: number): Promise<HistorySnapshot> {
  verify(site, remoteId);
  const initial = nodes();
  await pause(650);
  verify(site, remoteId);
  const rows = nodes();
  if (rows.length !== initial.length || rows.some((el, i) => el !== initial[i]) ||
      rows.some((el) => el.querySelector('.result-streaming,[data-is-streaming=true],[role=progressbar]:not([aria-valuenow])')))
    throw Error('网页正在加载，请稍后再同步');
  checkOrder(rows);
  const title = historyLinks().find((item) => item.remoteId === remoteId)?.title ??
    document.title.replace(/^ChatGPT\s*[-–—|]\s*|\s*[-–—|]\s*ChatGPT$/i, '').trim().slice(0, 512);
  const keys: string[] = [], turns: HistorySnapshot['turns'] = [];
  for (let i = 0; i < rows.length; i += 2) {
    const prompt = rows[i], response = rows[i+1];
    keys.push(fingerprint(prompt) + ':' + fingerprint(response));
    if (i / 2 < offset) continue;
    verify(site, remoteId);
    const question = await site.userContent(prompt);
    const answer = await site.capture(response);
    if (!question || (!answer.content && !answer.widget)) throw Error('有消息无法读取，未写入不完整的对话');
    turns.push({ question, answer });
  }
  verify(site, remoteId);
  const end = nodes();
  if (end.length !== rows.length || end.some((node, i) => node !== rows[i]))
    throw Error('读取过程中网页发生变化，请重试');
  return { remoteId, title: title && title !== 'ChatGPT' ? title : turns[0]?.question.slice(0, 40) ?? '', keys, turns };
}
