import type { HistorySnapshot } from '../../../../shared/bridge';

export type ReadOptions = { expectedKeys?: string[]; openOnly?: boolean; retryVisible?: boolean };
type Pair = HistorySnapshot['turns'][number];
type Turn = { node: HTMLElement; id: string };
type WindowSlice = { turns: Turn[]; above: boolean; below: boolean };
type Capture = (node: HTMLElement, index: number, followed: boolean) =>
  Promise<{ pending: string } | { key: string; pair?: Pair }>;

// Reuse only a fully walked timeline in this page, after the server confirms
// it actually saved those keys. Cache identities, never message bodies.
const verified = new WeakMap<HTMLElement, { ids: string[]; keys: string[] }>();

export const timelineSelector = '[data-app-action-timeline-scroll],.thread-scroll-container';
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const flag = (node: HTMLElement, attr: string) => node.hasAttribute(attr) && node.getAttribute(attr) !== 'false';

// ChatGPT renders a moving window of turns. Its spacer is the estimated full
// height, and the list's margin is the portion already unmounted above it.
function windowSlice(host: HTMLElement): WindowSlice | undefined {
  const rows = [...host.querySelectorAll<HTMLElement>('[data-virtualized-turn]')]
    .filter(row => !row.closest('[hidden],[aria-hidden=true]'));
  const list = rows[0]?.parentElement, spacer = list?.parentElement;
  if (!list || !spacer || rows.some(row => row.parentElement !== list)) return;
  const turns = rows.map(node => ({
    node, id: node.querySelector<HTMLElement>('[data-turn-key]')?.dataset.turnKey || node.dataset.turnKey || '',
  }));
  if (turns.some(t => !t.id) || new Set(turns.map(t => t.id)).size !== turns.length) return;
  const top = parseFloat(getComputedStyle(list).marginTop) || 0;
  const height = parseFloat(spacer.style.height);
  return {
    turns,
    above: top > 1 || flag(spacer, 'data-virtualized-turns-above'),
    below: flag(spacer, 'data-virtualized-turns-below') ||
      (Number.isFinite(height) && height > top + list.getBoundingClientRect().height + 2),
  };
}

// Background tabs throttle timers. Wake up as soon as React has mounted the
// new rows or filled a previously empty response, with a bounded timer fallback.
function rendered(host: HTMLElement) {
  return new Promise<void>(resolve => {
    const observer = new MutationObserver(done);
    const timer = setTimeout(done, 150);
    function done() {
      clearTimeout(timer);
      observer.disconnect();
      resolve();
    }
    observer.observe(host, { childList: true, characterData: true, subtree: true });
  });
}

function scroll(host: HTMLElement, top: number) {
  host.scrollTo({ top, behavior: 'instant' });
}

async function resumeAtEnd(host: HTMLElement, page: WindowSlice, expected: string[], valid: () => boolean, capture: Capture) {
  const previous = verified.get(host);
  if (!previous || !page.above || page.below || previous.keys.length !== expected.length ||
      previous.keys.some((k, i) => k !== expected[i])) return;
  const start = previous.ids.indexOf(page.turns[0].id);
  if (start <= 0 || start + page.turns.length < expected.length) return;
  const ids = previous.ids.slice(0, start), keys = expected.slice(0, start), turns: Pair[] = [];
  for (const [i, row] of page.turns.entries()) {
    const index = start + i;
    if (index < expected.length ? row.id !== previous.ids[index] : previous.ids.includes(row.id)) return;
    if (!row.node.isConnected || !valid()) return;
    const result = await capture(row.node, index, i + 1 < page.turns.length);
    if ('pending' in result || (index < expected.length && result.key !== expected[index])) return;
    ids.push(row.id);
    keys.push(result.key);
    if (result.pair) turns.push(result.pair);
  }
  const end = windowSlice(host);
  if (!end || end.below || end.turns.length !== page.turns.length ||
      end.turns.some((r, i) => r.node !== page.turns[i].node || r.id !== page.turns[i].id) || !valid()) return;
  verified.set(host, { ids, keys });
  return { keys, turns };
}

const stopRestoring = new WeakMap<HTMLElement, () => void>();
const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

// Once the bottom is back in view, ChatGPT can shrink the spacer again as
// earlier answers are evicted. Follow these last reflows without delaying the
// import. A user gesture, route change or new traversal always takes priority.
function followBottom(host: HTMLElement, valid: () => boolean) {
  let timer = 0, adjustments = 0;
  function stop() {
    clearTimeout(timer);
    clearTimeout(expire);
    observer.disconnect();
    stopRestoring.delete(host);
    host.removeEventListener('scroll', schedule);
    for (const type of inputs) window.removeEventListener(type, stop, true);
  }
  function schedule() {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      try {
        if (!host.isConnected || !valid()) return stop();
        if (host.scrollHeight - host.clientHeight - host.scrollTop > 3) {
          scroll(host, host.scrollHeight);
          if (++adjustments >= 5) stop();
        }
      } catch { stop(); }
    }, 80);
  }
  const observer = new ResizeObserver(schedule);
  const spacer = host.querySelector('[data-virtualized-turn]')?.parentElement?.parentElement;
  if (spacer) observer.observe(spacer);
  const expire = window.setTimeout(stop, 4500);
  stopRestoring.set(host, stop);
  host.addEventListener('scroll', schedule);
  for (const type of inputs) window.addEventListener(type, stop, true);
  schedule();
}

// Never advance by a guessed number of pixels or stitch disjoint windows.
// Re-read the overlap after each move, even when React replaced all elements.
export async function walkTimeline(host: HTMLElement, options: ReadOptions, valid: () => boolean, capture: Capture,
  report?: (text: string) => void): Promise<{ pending: string; needsRender?: boolean } | { keys: string[]; turns: Pair[] }> {
  const changed = { pending: '网页问答仍在更新' };
  const first = windowSlice(host);
  if (!first) return changed;
  const partial = first.above || first.below;
  if (partial && options.expectedKeys?.length && verified.has(host)) {
    await sleep(100);
    const resumed = await resumeAtEnd(host, first, options.expectedKeys, valid, capture);
    if (resumed) return resumed;
  }
  if (partial && options.openOnly) return { pending: '长对话需要手动读取完整历史' };
  const origin = host.scrollTop;
  const atBottom = origin + host.clientHeight >= host.scrollHeight - 3;
  const rect = () => host.getBoundingClientRect();
  const anchor = first.turns.find(t => t.node.getBoundingClientRect().bottom > rect().top);
  const anchorY = anchor && anchor.node.getBoundingClientRect().top - rect().top;
  let anchorTop = origin;
  let moved = false, interrupted = false;
  const interrupt = (e: Event) => { if (e.isTrusted) interrupted = true; };
  const move = (top: number) => {
    if (options.openOnly || !host.clientHeight) return;
    if (!moved) stopRestoring.get(host)?.();
    moved = true;
    scroll(host, top);
  };
  const ids: string[] = [], keys: string[] = [], turns: Pair[] = [];
  const start = Date.now();
  let head = '', headSince = start, lastRead = -1;
  let advanced = start, lastMove = 0, issue = '正在加载对话开头', lastReport = '';
  const note = (text: string) => { if (text !== lastReport) report?.(lastReport = text); };
  const again = async () => {
    note(issue + '…');
    if (Date.now() - advanced > 6500 || Date.now() - start > 130000)
      throw Error(issue + '。网页没有显示完整内容，已保留本地记录，请打开原对话后重试');
    await rendered(host);
  };
  const bottomOf = (node: HTMLElement) => node.getBoundingClientRect().bottom - rect().top;
  try {
    for (const type of inputs) host.addEventListener(type, interrupt, true);
    if (first.above) { note('正在定位第一轮…'); move(0); }
    await sleep(100);
    for (;;) {
      if (interrupted) throw Error('网页正在操作，已停止读取并保留本地记录');
      if (!host.isConnected || !valid()) return changed;
      if (document.hidden && !options.openOnly && !options.retryVisible && Date.now() - advanced > 1400)
        return { pending: issue, needsRender: true };
      const page = windowSlice(host);
      if (!page) { if (options.openOnly) return changed; await again(); continue; }
      const { above, below, turns: rows } = page;
      if (options.openOnly && (above || below)) return changed;
      const original = rows.find(t => t.id === anchor?.id);
      if (original && anchorY !== undefined) anchorTop = host.scrollTop + original.node.getBoundingClientRect().top - rect().top - anchorY;
      if (!ids.length && (partial || above || below)) {
        // At the top, ChatGPT can briefly report zero margin before prepending
        // another batch. React may also adjust scrollTop to preserve its anchor.
        if (above || host.scrollTop > 2) {
          head = '';
          move(0);
          await again();
          continue;
        }
        if (rows[0].id !== head) {
          head = rows[0].id;
          headSince = Date.now();
        }
        if (Date.now() - headSince < 380) { await again(); continue; }
      }
      let cursor = 0;
      if (ids.length) {
        const tail = rows.findIndex(r => r.id === ids.at(-1));
        if (tail < 0 || tail + 1 > ids.length || rows.slice(0, tail + 1).some((row, i) => row.id !== ids[ids.length - tail - 1 + i]))
          return { pending: '对话滚动时内容发生变化，正在重新核对' };
        if ((!above && tail + 1 !== ids.length) || (above && tail + 1 === ids.length)) return changed;
        cursor = tail + 1;
      }
      if (cursor === rows.length) {
        if (!below) {
          if (moved && above) {
            note('正在核对对话开头…');
            move(0);
            for (;;) {
              await rendered(host);
              if (interrupted || !host.isConnected || !valid()) return changed;
              const check = windowSlice(host);
              if (check && !check.above && host.scrollTop < 3) {
                if (check.turns[0].id !== ids[0]) return { pending: '网页补载了更早的消息，正在核对' };
                break;
              }
              if (Date.now() - advanced > 6500) return changed;
              move(0);
            }
          }
          verified.set(host, { ids, keys });
          return { keys, turns };
        }
        issue = '正在加载第 ' + (ids.length + 1) + ' 轮';
        const tail = rows[cursor - 1].node;
        if (Date.now() - lastMove > 300) {
          // Keep the last verified turn on screen so it must be present in the next window.
          move(host.scrollTop + bottomOf(tail) - host.clientHeight * 0.38);
          lastMove = Date.now();
        }
        await again();
        continue;
      }
      const row = rows[cursor];
      if (ids.includes(row.id)) return changed;
      if (lastRead !== ids.length) {
        note('正在读取第 ' + (ids.length + 1) + ' 轮…');
        lastRead = ids.length;
      }
      const result = await capture(row.node, ids.length, cursor + 1 < rows.length || below);
      if (interrupted) throw Error('网页正在操作，已停止读取并保留本地记录');
      if (!valid()) return changed;
      if ('pending' in result || !row.node.isConnected) {
        if (options.openOnly) return changed;
        issue = '第 ' + (ids.length + 1) + ' 轮' + ('pending' in result ? result.pending : '正在重新渲染');
        if (row.node.isConnected && Date.now() - lastMove > 350) {
          const target = row.node.querySelector<HTMLElement>('[data-response-body],[data-final-response]') ?? row.node;
          const top = target.getBoundingClientRect().top - rect().top;
          if (top > host.clientHeight * 0.7 || top < -10) {
            move(host.scrollTop + top - host.clientHeight * 0.25);
            lastMove = Date.now();
          }
        }
        await again();
        continue;
      }
      ids.push(row.id);
      keys.push(result.key);
      if (result.pair) turns.push(result.pair);
      advanced = Date.now();
    }
  } finally {
    try {
      // Cards may resize again after remounting. Keep the original anchor
      // until layout settles, yielding immediately to any user input.
      const restoring = Date.now();
      let stableSince = restoring;
      while (moved && !interrupted && host.isConnected && valid()) {
        const current = windowSlice(host)?.turns.find(row => row.id === anchor?.id);
        const target = atBottom ? host.scrollHeight - host.clientHeight : current && anchorY !== undefined
          ? host.scrollTop + current.node.getBoundingClientRect().top - rect().top - anchorY : anchorTop;
        if (Math.abs(target - host.scrollTop) > 2) {
          scroll(host, target);
          stableSince = Date.now();
        }
        if (Date.now() - stableSince > 350 || Date.now() - restoring > 900) break;
        await sleep(100);
      }
      if (atBottom && moved && !interrupted && host.isConnected && valid()) followBottom(host, valid);
    } finally {
      for (const type of inputs) host.removeEventListener(type, interrupt, true);
    }
  }
}
