import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { Dispatch, Answer, ModelListResult, Provider } from '../../../shared/bridge.ts';

export const extensionOrigin = 'chrome-extension://mcodlagmiicfeelikikmpbdindimnhhl';
const getExpectedVersion = (): string => {
  try {
    return JSON.parse(
      readFileSync(new URL('../../extension/public/manifest.json', import.meta.url), 'utf8')
    ).version;
  } catch {
    return '';
  }
};
const answer = z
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
            frames: z
              .array(z.object({ value: z.number(), cells: z.array(z.string()).max(64) }))
              .min(2)
              .max(512),
          })
          .refine((f) => {
            const image = f.rows.indexOf('svg');
            return (
              image >= 0 &&
              f.rows.includes('slider') &&
              f.frames.some((frame) => frame.value === f.initial) &&
              f.frames.every(
                (frame, i) =>
                  frame.cells.length === f.rows.length &&
                  ((f.prefixes?.[image] ?? '') + frame.cells[image]).startsWith(
                    'data:image/svg+xml'
                  ) &&
                  (!i ||
                    (frame.value > f.frames[i - 1].value &&
                      frame.cells[image] !== f.frames[i - 1].cells[image]))
              )
            );
          })
      )
      .optional(),
    remoteId: z
      .string()
      .regex(/^[\w-]+$/)
      .optional(),
    widget: z
      .object({
        id: z.string(),
        kind: z.enum(['sandbox_html', 'svg']),
        source: z.string().max(2_000_000),
        heading: z.string(),
        caption: z.string(),
        sourceLabel: z.string(),
      })
      .optional(),
  })
  .refine((a) => a.content.trim() || a.widget);

const modelOptionSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(120),
  description: z.string().max(240).optional(),
});

const modelListSchema = z.object({
  provider: z.enum(['chatgpt-web', 'gemini-web', 'claude-web']),
  current: z.string().max(120).optional(),
  currentThinkingLevel: z.string().max(60).optional(),
  models: z.array(modelOptionSchema).max(64),
  thinkingLevels: z.array(modelOptionSchema).max(16).optional(),
});

let socket: WebSocket | undefined;
let version = '';
const pending = new Map<
  string,
  {
    delta: (text: string) => void;
    finish: (result?: Answer, error?: string) => void;
  }
>();
const pendingModels = new Map<string, (result?: ModelListResult, error?: string) => void>();
export function bridgeStatus() {
  return { type: 'BRIDGE', online: socket?.readyState === WebSocket.OPEN, version };
}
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
    for (const finish of pendingModels.values()) finish(undefined, '网页桥接连接中断');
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
      // Mark empty string when outdated so UI shows "需重载" and blocks stale adapter bugs!
      version = !expected || event.version === expected ? event.version : '';
      notify();
      return;
    }
    if (event?.type === 'PING') return client.send('{"type":"PONG"}');
    const modelJob = pendingModels.get(event?.id);
    if (modelJob) {
      if (event.type === 'MODELS') {
        const parsed = modelListSchema.safeParse(event);
        if (parsed.success) modelJob(parsed.data);
        else modelJob(undefined, '读取网页模型列表格式无效');
      } else if (event.type === 'ERROR') {
        const error =
          event.error === 'CAPTCHA_REQUIRED'
            ? '请在网页标签中完成人机验证后重试'
            : event.error === 'LOGIN_REQUIRED'
              ? '请在网页标签中登录后重试'
              : String(event.error || '无法读取网页模型列表');
        modelJob(undefined, error);
      }
      return;
    }
    const job = pending.get(event?.id);
    if (!job) return;
    if (event.type === 'SUBMITTED') job.delta('');
    if (event.type === 'DELTA' && typeof event.content === 'string') job.delta(event.content);
    if (event.type === 'COMPLETE') {
      const result = answer.safeParse(event);
      if (result.success) job.finish(result.data);
      else job.finish(undefined, '网页回复为空或格式错误');
    }
    if (event.type === 'ERROR') {
      const error =
        event.error === 'CAPTCHA_REQUIRED'
          ? '请在网页标签中完成人机验证后重试'
          : event.error === 'LOGIN_REQUIRED'
            ? '请在网页标签中登录后重试'
            : String(event.error);
      job.finish(undefined, error);
    }
  });
}

export function dispatch(
  payload: Dispatch & { type?: 'CAPTURE' },
  delta: (text: string) => void = () => {}
) {
  if (!bridgeStatus().online) throw Error('网页桥接未连接，请加载 Chatbase 扩展');
  if (!version)
    throw Error(
      `扩展已升级至 v${getExpectedVersion()}，请先在 chrome://extensions（或 edge://extensions）页面点击 Chatbase Web Bridge 的刷新按钮 ⟳`
    );
  const id = crypto.randomUUID();
  return new Promise<Answer>((resolve, reject) => {
    const timer = setTimeout(() => finish(undefined, '网页回复超时'), 310000);
    function finish(result?: Answer, error?: string) {
      clearTimeout(timer);
      pending.delete(id);
      if (result) resolve(result);
      else reject(Error(error));
    }
    pending.set(id, { delta, finish });
    socket!.send(JSON.stringify({ type: 'DISPATCH', id, ...payload }));
  });
}

export function listModels(provider: Provider) {
  if (!bridgeStatus().online) throw Error('网页桥接未连接，请加载 Chatbase 扩展');
  if (!version)
    throw Error(
      `扩展已升级至 v${getExpectedVersion()}，请先在 chrome://extensions（或 edge://extensions）页面点击 Chatbase Web Bridge 的刷新按钮 ⟳`
    );
  const id = crypto.randomUUID();
  return new Promise<ModelListResult>((resolve, reject) => {
    const timer = setTimeout(() => finish(undefined, '读取网页模型列表超时'), 25000);
    function finish(result?: ModelListResult, error?: string) {
      clearTimeout(timer);
      pendingModels.delete(id);
      if (result) resolve(result);
      else reject(Error(error));
    }
    pendingModels.set(id, finish);
    socket!.send(JSON.stringify({ type: 'LIST_MODELS', id, provider }));
  });
}
