import { webProviders } from '../../../shared/bridge.ts';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { MAX_SNAPSHOTS } from '../../../shared/snapshot.ts';
import type { Dispatch, Answer, ModelListResult, Provider, HistoryCatalog, HistorySnapshot, DiagramNode } from '../../../shared/bridge.ts';

export const extensionOrigin = 'chrome-extension://mcodlagmiicfeelikikmpbdindimnhhl';
declare const __CHATBASE_BRIDGE_VERSION__: string;
const getExpectedVersion = (): string => {
  if (typeof __CHATBASE_BRIDGE_VERSION__ === 'string') return __CHATBASE_BRIDGE_VERSION__;
  try {
    return JSON.parse(readFileSync(new URL('../../extension/public/manifest.json', import.meta.url), 'utf8')).version;
  } catch {
    return '';
  }
};

const range = z.tuple([z.number(), z.number(), z.number()]).refine(([a, n, b]) => a < b && a <= n && n <= b);
const color = z.string().regex(/^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/);
const size = z.number().min(0).max(100);
const columns = z.number().int().min(1).max(24);
const dimension = z.number().int().min(1).max(65536);
function diagramNode(depth = 0): z.ZodType<DiagramNode> {
  return z.preprocess((input) => {
    // 0.4.2 stored media URLs in the short field intended for control values.
    if (input && typeof input === 'object' && 'value' in input && typeof input.value === 'string'
        && input.value.length > 512 && /^data:image\//i.test(input.value)) {
      return { ...input, value: undefined, media: input.value };
    }
    return input;
  }, z.object({
    kind: z.string().max(48), text: z.string().max(1_800_000).optional(),
    label: z.string().max(512).optional(), role: z.string().max(64).optional(),
    value: z.string().max(512).optional(), checked: z.boolean().optional(), disabled: z.boolean().optional(),
    children: depth < 16 ? z.array(z.lazy(() => diagramNode(depth + 1))).max(600).optional() : z.never().optional(),
    options: z.array(z.object({ label: z.string().max(512), selected: z.boolean().optional(), disabled: z.boolean().optional() })).max(128).optional(),
    columns: columns.optional(), span: columns.optional(), grow: size.optional(), width: size.optional(),
    gap: size.optional(), pad: size.optional(), center: z.boolean().optional(), border: z.boolean().optional(),
    background: z.union([color, z.literal('surface')]).optional(), color: color.optional(),
    selected: z.boolean().optional(), range: range.optional(),
    display: z.enum(['grid', 'flex', 'inline', 'block', 'table', 'table-row', 'table-cell']).optional(), direction: z.enum(['row', 'column']).optional(),
    wrap: z.boolean().optional(), widthPx: z.number().min(0).max(4096).optional(), heightPx: z.number().min(0).max(4096).optional(),
    media: z.string().max(1_800_000).optional(),
  }));
}
const diagram = z.object({
  anchor: z.string().min(1).max(1_800_000), layout: diagramNode(), staticControls: z.boolean().optional(),
});

const snapshot = z.object({
  anchor: z.string().min(1).max(1_800_000),
  offset: z.number().int().nonnegative().optional(),
  html: z.string().min(1).max(2_500_000),
  width: dimension, height: dimension, staticControls: z.boolean(),
});
const figureSchema = z.union([snapshot, diagram, z
  .object({
    anchor: z.string().min(1),
    initial: z.number(),
    rows: z.array(z.string()).max(64),
    prefixes: z.array(z.string()).max(64).optional(),
    frames: z.array(z.object({ value: z.number(), cells: z.array(z.string()).max(64) })).min(2).max(512),
  })
  .refine((f) => {
    const img = f.rows.indexOf('svg');
    return (
      img >= 0 &&
      f.rows.includes('slider') &&
      f.frames.some((fr) => fr.value === f.initial) &&
      f.frames.every(
        (fr, i) =>
          fr.cells.length === f.rows.length &&
          ((f.prefixes?.[img] ?? '') + fr.cells[img]).startsWith('data:image/svg+xml') &&
          (!i || (fr.value > f.frames[i - 1].value && fr.cells[img] !== f.frames[i - 1].cells[img]))
      )
    );
  })]);

const answerFields = z
  .object({
    content: z.string(),
    staticCards: z.number().int().nonnegative().optional(),
    model: z.string().max(120).optional(),
    figures: z.array(figureSchema).max(MAX_SNAPSHOTS).optional(),
    remoteId: z.string().regex(/^[\w-]+$/).optional(),
    widget: z
      .object({ id: z.string(), kind: z.enum(['sandbox_html', 'svg']), source: z.string().max(2_000_000), heading: z.string(), caption: z.string(), sourceLabel: z.string() })
      .optional(),
  });
const hasContent = (a: Answer) => Boolean(a.content.trim() || a.widget);
const answerSchema = answerFields.refine(hasContent);
// On history import a broken optional figure must not discard all other turns.
// Keep its Markdown in place. Recaptures still fail closed for corrupt figures.
const historyAnswer = answerFields.extend({
  figures: z.array(figureSchema.nullable().catch(null)).transform(list => list.filter(f => f !== null)).optional(),
}).refine(hasContent);

const historyItem = z.object({
  remoteId: z.string().regex(/^[\w-]{1,160}$/), title: z.string().max(512), open: z.boolean(),
});
const projectId = z.string().regex(/^[\w-]{1,200}$/);
const listedItem = historyItem.extend({ pinned: z.boolean().optional(), projectId: projectId.optional() });
const historyCatalog = z.union([
  z.object({
    items: z.array(listedItem),
    projects: z.array(z.object({ id: projectId, title: z.string().trim().min(1).max(512), empty: z.boolean().optional() })),
    incomplete: z.boolean().optional(),
  }),
  z.array(listedItem).transform((items) => ({ items, projects: [], incomplete: true })),
]);
const historySnapshot = historyItem.omit({ open: true }).extend({
  full: z.boolean().optional(),
  keys: z.array(z.string().min(1).max(256)).min(1),
  turns: z.array(z.object({ question: z.string().min(1), answer: historyAnswer })),
});

const modelOptSchema = z.object({ id: z.string().min(1).max(120), label: z.string().min(1).max(120), description: z.string().max(240).optional() });
const modelListSchema = z.object({
  provider: z.enum(webProviders),
  current: z.string().max(120).optional(),
  currentThinkingLevel: z.string().max(60).optional(),
  models: z.array(modelOptSchema).max(64),
  thinkingLevels: z.array(modelOptSchema).max(16).optional(),
});

const mapBridgeError = (err: unknown, fallback = '未知错误') =>
  err === 'CAPTCHA_REQUIRED'
    ? '请在网页标签中完成人机验证后重试'
    : err === 'LOGIN_REQUIRED'
      ? '请在网页标签中登录后重试'
      : String(err || fallback);

let socket: WebSocket | undefined;
let version = '';
type RequestKind = 'dispatch' | 'models' | 'HISTORY_LIST' | 'HISTORY_READ' | 'OPEN_CHATGPT';
const pending = new Map<string, { delta?: (text: string) => void; kind: RequestKind; finish: (result?: unknown, error?: string) => void }>();

export const bridgeStatus = () => ({ type: 'BRIDGE', online: socket?.readyState === WebSocket.OPEN, version });

export function attach(client: WebSocket, notify: () => void) {
  if (socket) return client.close(1013, 'Another bridge is connected');
  version = '';
  socket = client;
  notify();
  client.on('error', () => client.terminate());
  client.on('close', () => {
    if (socket !== client) return;
    socket = undefined;
    version = '';
    for (const job of pending.values()) job.finish(undefined, '网页桥接连接中断');
    notify();
  });
  client.on('message', (data) => {
    let event;
    try {
      event = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (event?.type === 'HELLO' && typeof event.version === 'string') {
      const expected = getExpectedVersion();
      version = !expected || event.version === expected ? event.version : '';
      notify();
      return;
    }
    if (event?.type === 'PING') return client.send('{"type":"PONG"}');
    const job = pending.get(event?.id);
    if (!job) return;
    if (event.type === 'ERROR') {
      return job.finish(undefined, mapBridgeError(event.error, job.kind === 'models' ? '无法读取网页模型列表' : ''));
    }
    if (job.kind === 'OPEN_CHATGPT') {
      if (event.type === job.kind) job.finish({ opened: true });
      return;
    }
    if (job.kind === 'HISTORY_READ' && event.type === 'HISTORY_PROGRESS') {
      if (typeof event.text === 'string') job.delta?.(event.text.slice(0, 80));
      return;
    }
    if (job.kind === 'HISTORY_LIST' || job.kind === 'HISTORY_READ') {
      if (event.type !== job.kind) return;
      const parsed = (job.kind === 'HISTORY_LIST' ? historyCatalog : historySnapshot).safeParse(event.result);
      return parsed.success ? job.finish(parsed.data) : job.finish(undefined, '网页对话格式不完整，请刷新后重试');
    }
    if (job.kind === 'models') {
      if (event.type !== 'MODELS') return;
      const parsed = modelListSchema.safeParse(event);
      return parsed.success ? job.finish(parsed.data) : job.finish(undefined, '读取网页模型列表格式无效');
    }
    if (event.type === 'SUBMITTED') job.delta?.('');
    if (event.type === 'DELTA' && typeof event.content === 'string') job.delta?.(event.content);
    if (event.type === 'COMPLETE') {
      const parsed = answerSchema.safeParse(event);
      return parsed.success ? job.finish(parsed.data) : job.finish(undefined, '网页回复为空或格式错误');
    }
  });
}

function sendBridgeRequest<T>(kind: RequestKind, payload: object, timeoutMs: number, timeoutErr: string, delta?: (text: string) => void) {
  if (!bridgeStatus().online) throw Error('网页桥接未连接，请加载 Chatbase 扩展');
  if (!version)
    throw Error(`扩展已升级至 v${getExpectedVersion()}，请先在 chrome://extensions（或 edge://extensions）页面点击 Chatbase Web Bridge 的刷新按钮 ⟳`);
  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => finish(undefined, timeoutErr), timeoutMs);
    function finish(result?: unknown, error?: string) {
      clearTimeout(timer);
      pending.delete(id);
      if (result) resolve(result as T);
      else reject(Error(error));
    }
    pending.set(id, { kind, delta, finish });
    socket!.send(JSON.stringify({ id, ...payload }));
  });
}

export const dispatch = (payload: Dispatch & { type?: 'CAPTURE' }, delta: (text: string) => void = () => {}) =>
  sendBridgeRequest<Answer>('dispatch', { type: 'DISPATCH', ...payload }, 310000, '网页回复超时', delta);

export const listModels = (provider: Provider) =>
  sendBridgeRequest<ModelListResult>('models', { type: 'LIST_MODELS', provider }, 25000, '读取网页模型列表超时');

export const openChatGPT = (remoteId: string, fromHistory = false) =>
  sendBridgeRequest<{ opened: true }>('OPEN_CHATGPT', { type: 'OPEN_CHATGPT', provider: 'chatgpt-web', remoteId, fromHistory }, 15000, '打开原对话超时，请检查浏览器');

export const listHistory = (options: { provider: Provider; watch?: string[]; grouped?: boolean }) =>
  sendBridgeRequest<HistoryCatalog>('HISTORY_LIST', { type: 'HISTORY_LIST', ...options }, 15000, '读取对话列表超时');

export const readHistory = (provider: Provider, remoteId: string, expectedKeys: string[], openOnly: boolean, progress?: (text: string) => void) =>
  sendBridgeRequest<HistorySnapshot>('HISTORY_READ', { type: 'HISTORY_READ', provider, remoteId, offset: expectedKeys.length,
    expectedKeys: provider === 'chatgpt-web' && expectedKeys.length ? expectedKeys : undefined, openOnly, progress: !!progress }, 180000, '读取对话超时，请打开原网页后重试', progress);
