import { useEffect, useState } from 'react';
import type { ConversationThread, CourseNode } from './types/study';
import type { CourseMaterial } from '../../../shared/bridge';

export async function api<T = { id: string }>(name: string, input: unknown = {}): Promise<T> {
  const response = await fetch('http://127.0.0.1:4318/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}

export type Stream = { prompt: string; text: string; submitted: boolean };
type State = { courses: CourseNode[]; threads: ConversationThread[]; materials: CourseMaterial[] };
export function useKnowledgeBase() {
  const [data, setData] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [bridgeVersion, setBridgeVersion] = useState<string | null>(null);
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
      socket = new WebSocket('ws://127.0.0.1:4318/ws/ui');
      socket.onopen = () => {
        setOnline(true);
        refresh();
      };
      socket.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === 'STREAM') {
          const key = event.threadId + (event.side ? '/side' : '/main');
          setStreams((prev) => ({ ...prev, [key]: event.done ? undefined : event }));
        }
        if (event.type === 'BRIDGE') setBridgeVersion(event.online ? event.version : null);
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
  async function run<T = { id: string }>(name: string, input: unknown) {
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
    run,
    error,
    setError,
    online,
    bridgeVersion: online ? bridgeVersion : null,
  };
}
