import type { HistoryCatalog, HistoryItem } from '../../../../shared/bridge';

const root = 'nav, aside, [data-testid*="sidebar"], [data-app-action-sidebar-scroll]';
const projectRow = '[data-app-action-sidebar-project-id]';
const container = '[data-sidebar-project-container-id^="project:"], [data-chatgpt-project-conversation-drop-target], [data-project-id]';
const section = 'section, [data-app-action-sidebar-section]';
const pinned = /^(pinned(?: chats)?|已?置[顶頂](?:对话|對話)?)$/i;
const projects = /^(projects?|项目|项目组|專案|項目)$/i;
const normalize = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 512);
const label = (el: HTMLElement) => normalize(el.getAttribute('aria-label') || el.innerText || el.textContent || el.title);
const heading = (el: Element) => normalize(el.getAttribute('data-app-action-sidebar-section-heading') ||
  el.querySelector('h2,h3,[role="heading"]')?.textContent || el.getAttribute('aria-label'));
const projectKey = (key?: string | null) => {
  if (!key || !/^[\w-]{1,200}$/.test(key)) return;
  // Older project URLs append a slug to the same stable project ID.
  return key.match(/^g-p-[a-f0-9]{32}(?=-|$)/i)?.[0] ?? key;
};
const pathOf = (link: HTMLAnchorElement) => {
  try {
    const url = new URL(link.href, location.href);
    if (url.origin === location.origin) return url.pathname;
  } catch { /* Ignore malformed and external links. */ }
  return '';
};
const inSidebar = (el: Element) => !!el.closest(root) && !el.closest('main, article');
export function conversationLink(remoteId: string) {
  if (!/^[\w-]{1,160}$/.test(remoteId)) return;
  return [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/c/"]')].find((a) =>
    inSidebar(a) && !a.hasAttribute('download') && (!a.target || a.target === '_self') &&
    pathOf(a).replace(/\/$/, '').endsWith('/c/' + remoteId));
}
const projectRows = () => [...document.querySelectorAll<HTMLElement>(projectRow)].filter(inSidebar);
const projectScope = (row: Element) => row.closest(container) ?? row.closest('[role="listitem"], li');
const projectToggle = (row: Element) =>
  row.querySelector<HTMLButtonElement>('button[data-sidebar-row-label][aria-expanded]') ??
  [...row.querySelectorAll<HTMLButtonElement>('button[aria-expanded]:not([aria-haspopup])')].find((button) =>
    /^(expand |collapse |展开|收起|折叠|展開|摺疊)/i.test(label(button)));
const emptyProject = (scope: Element) =>
  /(?:^|\n)\s*(?:no chats(?: yet)?|暂无对话|暂无聊天|没有对话|没有聊天|無聊天|尚無對話|尚無聊天)[.!。]?\s*$/i.test((scope as HTMLElement).innerText);
const moreButton = (scope: Element) => [...scope.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
  !button.closest('[data-sidebar-archive-chatgpt-id], [data-app-action-sidebar-project-row], a') &&
  /^(show more|load more|see more|显示更多|查看更多|加载更多|顯示更多|載入更多)(?:对话|聊天|對話)?$/i.test(label(button)));

export function sidebarCatalog(): HistoryCatalog {
  const names = new Map<string, string>();
  const empty = new Set<string>();
  const items = new Map<string, HistoryItem>();
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(inSidebar);
  for (const row of projectRows()) {
    const key = projectKey(row.getAttribute('data-app-action-sidebar-project-id'));
    const title = normalize(row.getAttribute('data-app-action-sidebar-project-label') || row.getAttribute('aria-label') || projectToggle(row)?.textContent);
    if (!key || !title) continue;
    names.set(key, title);
    const scope = projectScope(row);
    if (scope && projectToggle(row)?.getAttribute('aria-expanded') === 'true' &&
        !scope.querySelector('a[href*="/c/"]') && emptyProject(scope)) empty.add(key);
  }
  for (const link of links) {
    const key = projectKey(pathOf(link).match(/^\/g\/(g-p-[\w-]+)\/project\/?$/)?.[1]);
    if (key && label(link)) names.set(key, label(link));
  }
  for (const link of links) {
    const path = pathOf(link);
    const id = path.match(/\/c\/([\w-]{1,160})\/?$/)?.[1];
    const title = label(link);
    if (!id || !title) continue;
    const area = link.closest(section);
    const scope = link.closest(container);
    const row = scope?.querySelector(projectRow);
    const key = projectKey(row?.getAttribute('data-app-action-sidebar-project-id') ||
      scope?.getAttribute('data-project-id') || scope?.getAttribute('data-sidebar-project-container-id')?.replace(/^project:/, '') ||
      path.match(/^\/g\/(g-p-[\w-]+)\/c\//)?.[1]);
    const list = link.closest('[data-sidebar-archive-list], [role="list"]');
    const name = normalize(scope?.getAttribute('data-project-name') ||
      list?.getAttribute('aria-label')?.match(/^Chats in (.+)$/i)?.[1]);
    if (key && name && !names.has(key)) names.set(key, name);
    const isPinned = !!link.closest('[data-sidebar-archive-list="chatgpt:pinned"], [data-testid="pinned-chats"]') ||
      !!area && pinned.test(heading(area));
    const entry = items.get(id) ?? { remoteId: id, title, open: false };
    if (isPinned) entry.pinned = true;
    if (key) entry.projectId = key;
    items.set(id, entry);
  }
  return { items: [...items.values()], projects: [...names].map(([id, title]) => ({ id, title, empty: empty.has(id) || undefined })) };
}

// Only the manual import list expands native sidebar controls. Never follow links,
// open project menus, or click buttons in the conversation body.
export async function readSidebar(): Promise<HistoryCatalog> {
  const toggles: HTMLButtonElement[] = [];
  let interrupted = false;
  const interrupt = () => { interrupted = true; };
  const scroll = document.querySelector<HTMLElement>('[data-app-action-sidebar-scroll]');
  const top = scroll?.scrollTop;
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = Date.now() + 6500;
  document.addEventListener('pointerdown', interrupt, true);
  document.addEventListener('keydown', interrupt, true);
  function expand(button?: HTMLButtonElement | null) {
    if (!button || button.disabled || button.getAttribute('aria-expanded') !== 'false') return;
    toggles.push(button);
    button.click();
  }
  try {
    for (const area of document.querySelectorAll(section)) {
      if (!inSidebar(area) || !(pinned.test(heading(area)) || projects.test(heading(area)))) continue;
      expand(area.querySelector<HTMLButtonElement>('button[data-app-action-sidebar-section-toggle]'));
    }
    if (toggles.length) await pause(350);
    const opened = new Set<string>();
    const pages = new Map<string, number>();
    let changed = Date.now();
    let previous = '';
    let pending = false;
    do {
      pending = false;
      if (interrupted) break;
      const rows = projectRows();
      const signature: string[] = [];
      for (const row of rows) {
        const key = row.getAttribute('data-app-action-sidebar-project-id')!;
        const scope = projectScope(row);
        if (!scope || !key) continue;
        const button = projectToggle(row);
        if (button?.getAttribute('aria-expanded') === 'false' && !opened.has(key)) {
          opened.add(key);
          expand(button);
          changed = Date.now();
          pending = true;
          continue;
        }
        const count = scope.querySelectorAll('a[href*="/c/"]').length;
        const more = moreButton(scope);
        const loading = !!scope.querySelector('[aria-busy="true"], [role="progressbar"]') || scope.getAttribute('aria-busy') === 'true';
        signature.push(key + ':' + count);
        if (more || loading || (!count && button?.getAttribute('aria-expanded') === 'true' && !emptyProject(scope))) pending = true;
        if (more && !loading && !more.disabled && more.getAttribute('aria-disabled') !== 'true' && pages.get(key) !== count) {
          pages.set(key, count);
          more.click();
          changed = Date.now();
        }
      }
      const next = signature.join(',');
      if (next !== previous) { changed = Date.now(); previous = next; }
      if (!pending && (!opened.size && !pages.size && !toggles.length || Date.now() - changed >= 850)) break;
      await pause(150);
    } while (Date.now() < until);
    const catalog = sidebarCatalog();
    if (interrupted || pending || projectRows().some((row) => projectToggle(row)?.getAttribute('aria-expanded') === 'false')) {
      catalog.incomplete = true;
    }
    return catalog;
  } finally {
    document.removeEventListener('pointerdown', interrupt, true);
    document.removeEventListener('keydown', interrupt, true);
    for (const toggle of toggles.reverse()) {
      if (toggle.isConnected && toggle.getAttribute('aria-expanded') === 'true') toggle.click();
    }
    if (!interrupted && scroll && top !== undefined) scroll.scrollTop = top;
  }
}
