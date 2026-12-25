import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { Dispatch, Answer, ModelListResult, Provider } from '../../../shared/bridge.ts';

export const extensionOrigin = 'chrome-extension://mcodlagmiicfeelikikmpbdindimnhhl';
const getExpectedVersion = (): string => {
  try {
    return JSON.parse(readFileSync(new URL('../../extension/public/manifest.json', import.meta.url), 'utf8')).version;
  } catch {
    return '';
  }
};

const answerSchema = z
  .object({
    content: z.string(),
    model: z.string().max(120).optional(),
    figures: z
      .array(
        z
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
          })
      )
      .optional(),
    remoteId: z.string().regex(/^[\w-]+$/).optional(),
    widget: z
      .object({ id: z.string(), kind: z.enum(['sandbox_html', 'svg']), source: z.string().max(2_000_000), heading: z.string(), caption: z.string(), sourceLabel: z.string() })
      .optional(),
  })
  .refine((a) => a.content.trim() || a.widget);

const modelOptSchema = z.object({ id: z.string().min(1).max(120), label: z.string().min(1).max(120), description: z.string().max(240).optional() });
const modelListSchema = z.object({
  provider: z.enum(['chatgpt-web', 'gemini-web', 'claude-web']),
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
const pending = new Map<string, { delta?: (text: string) => void; kind: 'dispatch' | 'models'; finish: (result?: unknown, error?: string) => void }>();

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

function sendBridgeRequest<T>(kind: 'dispatch' | 'models', payload: object, timeoutMs: number, timeoutErr: string, delta?: (text: string) => void) {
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
