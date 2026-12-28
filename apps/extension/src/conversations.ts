import { conversationPrefix, type HistoryCatalog, type HistoryItem, type Provider } from '../../../shared/bridge';

const routes: Record<Provider, RegExp> = {
  'chatgpt-web': /\/c\/([\w-]{1,160})\/?$/,
  'gemini-web': /^\/(?:u\/\d+\/)?app\/([\w-]{1,160})\/?$/,
  'claude-web': /^\/chat\/([\w-]{1,160})\/?$/,
  'deepseek-web': /^\/a\/chat\/s\/([\w-]{1,160})\/?$/,
  'doubao-web': /^\/chat\/(?!new\/?$)([\w-]{1,160})\/?$/,
  'qianwen-web': /^\/chat\/(?!new\/?$)([\w-]{1,160})\/?$/,
};

export function conversationId(provider: Provider, raw?: string) {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (url.origin === new URL(conversationPrefix[provider]).origin) return url.pathname.match(routes[provider])?.[1];
  } catch { /* Ignore malformed links. */ }
}

const sidebar = 'aside,nav,[role=navigation],[data-testid*=sidebar],[class*=sidebar i],side-navigation-v2,conversations-list,[class*=conversation-list i]';
const clean = (s?: string | null) => s?.replace(/\s+/g, ' ').trim().slice(0, 512);

export function webCatalog(provider: Provider): HistoryCatalog {
  const items = new Map<string, HistoryItem>();
  const nodes = document.querySelectorAll<HTMLElement>(
    'a[href],[data-conversation-id],[data-session-id],[data-chat-id],[data-thread-id]'
  );
  for (const row of nodes) {
    // Never treat links embedded in answers, sources, or the composer as history.
    if (row.closest('article,form,[contenteditable=true],user-query,model-response,.ds-message,.markdown-body,.standard-markdown,[data-message-id],[data-message-role]')) continue;
    const inSidebar = !!row.closest(sidebar);
    if (!inSidebar && row.closest('main,[role=main]')) continue;
    const { conversationId: id, sessionId, chatId, threadId } = row.dataset;
    const remoteId = row instanceof HTMLAnchorElement ? conversationId(provider, row.href) :
      inSidebar ? id || sessionId || chatId || threadId : undefined;
    if (!remoteId || !/^[\w-]{1,160}$/.test(remoteId) || remoteId === 'new' || items.has(remoteId)) continue;
    const title = clean(row.querySelector('[data-testid*="title"],.conversation-title')?.textContent) ||
      clean(row.title) || clean(row.innerText) || clean(row.textContent) || clean(row.getAttribute('aria-label'));
    if (!title) continue;
    const pinned = row.closest('[data-pinned=true],[data-testid*=pinned]') || row.querySelector('[aria-label="已置顶"],[aria-label="Pinned"]');
    items.set(remoteId, { remoteId, title, open: false, ...(pinned ? { pinned: true } : {}) });
  }
  return { items: [...items.values()], projects: [] };
}
