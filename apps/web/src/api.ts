import type { UpdateState } from '../../../shared/updates';
import { useEffect, useState } from 'react';
import type { ConversationThread, CourseNode } from './types/study';
import type { CourseMaterial } from '../../../shared/bridge';
import type { PiMcpStatusInfo, OrganizationPlan } from '../../../shared/pi';

export interface ChatbaseDesktopBridge {
  updates?: {
    get(): Promise<UpdateState>;
    run(action: 'check' | 'install'): Promise<void>;
    subscribe(callback: (state: UpdateState) => void): () => void;
  };
  terminal: {
    start(cols: number, rows: number): Promise<string>;
    write(input: string): void;
    resize(cols: number, rows: number): void;
    subscribe(data: (text: string) => void, exit: (code: number) => void): () => void;
  };
  isDesktop: true;
  platform: string;
  serverOrigin: string;
  setTheme: (theme: 'dark' | 'light') => void;
  pickDirectory: (defaultPath?: string, purpose?: 'course') => Promise<string | null>;
  openExternal: (url: string) => void;
}

declare global {
  interface Window {
    chatbaseDesktop?: ChatbaseDesktopBridge;
  }
}

export const SERVER_ORIGIN =
  window.chatbaseDesktop?.serverOrigin ??
  (location.port === '5173' || location.port === '4173' ? 'http://127.0.0.1:4318' : location.origin);

const WS_ORIGIN = SERVER_ORIGIN.replace(/^http/, 'ws');

export async function api<T = { id: string }>(name: string, input: unknown = {}, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${SERVER_ORIGIN}/api/${name}`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}

export type Stream = { prompt: string; text: string; submitted: boolean };
type State = { plans?: OrganizationPlan[]; courses: CourseNode[]; threads: ConversationThread[]; materials: CourseMaterial[] };

export function useKnowledgeBase() {
  const [data, setData] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [bridgeVersion, setBridgeVersion] = useState<string | null>(null);
  const [mcpStatus, setMcpStatus] = useState<PiMcpStatusInfo | null>(null);
  const [streams, setStreams] = useState<Record<string, Stream | undefined>>({});
  const [online, setOnline] = useState(false);

  useEffect(() => {
    let stopped = false,
      version = 0;
    let socket: WebSocket, retry: number;
    async function refresh() {
      const current = ++version;
      try {
        const next = await api<State>('state');
        if (!stopped && current === version) setData(next);
      } catch {
        if (!stopped) setError('无法读取本地知识库');
      }
    }
    function connect() {
      socket = new WebSocket(`${WS_ORIGIN}/ws/ui`);
      socket.onopen = () => {
        setOnline(true);
        refresh();
        api<PiMcpStatusInfo>('pi_mcp_status').then((snap) => !stopped && setMcpStatus(snap)).catch(() => {});
      };
      socket.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === 'STREAM') {
          const key = event.threadId + (event.side ? '/side' : '/main');
          setStreams((prev) => ({ ...prev, [key]: event.done ? undefined : event }));
        }
        if (event.type === 'HISTORY_PROGRESS') window.dispatchEvent(new CustomEvent('chatbase:import-progress', { detail: event }));
        if (event.type === 'BRIDGE') setBridgeVersion(event.online ? event.version : null);
        if (event.type === 'MCP_STATUS') setMcpStatus(event.status);
        if (event.type === 'STATE_INVALIDATED') refresh();
      };
      socket.onclose = () => {
        if (stopped) return;
        setOnline(false);
        setStreams({});
        retry = window.setTimeout(connect, 2000);
      };
    }
    retry = window.setTimeout(connect, 0);
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, []);

  async function run<T = { id: string }>(name: string, input: unknown = {}) {
    try {
      setError('');
      return await api<T>(name, input);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    }
  }

  return {
    ...(data ?? { courses: [], threads: [], materials: [] }),
    loaded: data !== null,
    streams,
    mcpStatus,
    run,
    error,
    setError,
    online,
    bridgeVersion: online ? bridgeVersion : null,
  };
}
