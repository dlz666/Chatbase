import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Download, LoaderCircle, RefreshCw, Search, X } from 'lucide-react';
import type { HistoryItem } from '../../../../shared/bridge';
import { api } from '../api';

type Result = { id: string; added: number; created: boolean; autoSync: boolean };
type Status = { error?: string; text?: string };
const iconButton = 'p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40';
const message = (e: unknown) => e instanceof Error ? e.message : '读取失败，请重试';

export function HistoryDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stopped = useRef(false);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState('');
  const [saving, setSaving] = useState('');
  const busy = !!running || loading || !!saving;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api<HistoryItem[]>('chatgpt_history');
      setItems(list);
      setSelected([]);
      setStatus({});
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const timer = window.setTimeout(refresh, 0);
    stopped.current = false;
    return () => {
      stopped.current = true;
      window.clearTimeout(timer);
      element.close();
    };
  }, [refresh]);

  const visible = items.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const all = visible.length > 0 && visible.every((item) => selected.includes(item.remoteId));
  const syncOnly = selected.every((id) => items.find((i) => i.remoteId === id)?.threadId);
  function update(remoteId: string, changes: Partial<HistoryItem>) {
    setItems((prev) => prev.map((i) => i.remoteId === remoteId ? { ...i, ...changes } : i));
  }
  async function toggleAuto(item: HistoryItem) {
    setSaving(item.remoteId);
    setError('');
    try {
      await api('set_history_sync', { threadId: item.threadId, enabled: !item.autoSync });
      update(item.remoteId, { autoSync: !item.autoSync });
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving('');
    }
  }
  async function start(ids: string[]) {
    setError('');
    if (ids.length > 1) setQuery('');
    for (const remoteId of ids) {
      if (stopped.current) break;
      setRunning(remoteId);
      setStatus((p) => ({ ...p, [remoteId]: {} }));
      try {
        const result = await api<Result>('import_chatgpt', { remoteId });
        update(remoteId, { threadId: result.id, autoSync: result.autoSync });
        const text = result.created ? '已导入' : result.added ? `新增 ${result.added} 轮` : '已同步';
        setStatus((p) => ({ ...p, [remoteId]: { text } }));
        setSelected((p) => p.filter((id) => id !== remoteId));
      } catch (e) {
        setStatus((p) => ({ ...p, [remoteId]: { error: message(e) } }));
      }
    }
    setRunning('');
  }
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="导入 ChatGPT 对话"
      className="m-auto w-[min(520px,94vw)] rounded-2xl bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl border border-[var(--border-strong)] backdrop:bg-black/55">
      <div className="flex flex-col max-h-[85dvh] text-[13px]">
        <header className="px-5 pt-4 pb-3 flex items-center gap-1">
          <h2 className="flex-1 text-[15px] font-semibold">导入 ChatGPT 对话</h2>
          <button type="button" title="刷新列表" disabled={busy} className={iconButton} onClick={refresh}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button type="button" title={running ? '关闭并停止后续导入' : '关闭'} className={iconButton} onClick={onClose}><X size={17} /></button>
        </header>
        <label className="mx-5 flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] focus-within:border-[var(--border-strong)]">
          <Search size={15} className="text-[var(--text-muted)]" />
          <input autoFocus placeholder="搜索对话标题" className="flex-1 min-w-0 outline-none" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {error && <div role="alert" className="mx-5 mt-3 text-red-400 break-words">{error}</div>}
        <div className="overflow-y-auto overscroll-contain my-2 px-3 min-h-20 max-h-[48dvh]">
          {!visible.length && !error && <p className="py-8 text-center text-[var(--text-secondary)]">
            {loading ? '正在读取对话…' : query ? '没有匹配的对话' : '请在浏览器中打开 ChatGPT 对话，再刷新列表'}
          </p>}
          {visible.map((item) => {
            const { remoteId, title, threadId } = item;
            const state = status[remoteId];
            const checked = selected.includes(remoteId);
            return (
              <div key={remoteId} className="rounded-xl hover:bg-[var(--bg-hover)]">
                <div className="flex items-center gap-2 px-2">
                  <label className="flex min-w-0 flex-1 items-center gap-3 py-3 cursor-pointer">
                    <input type="checkbox" className="accent-[var(--text-primary)]" disabled={busy} checked={checked}
                      onChange={() => setSelected(checked ? selected.filter((id) => id !== remoteId) : [...selected, remoteId])} />
                    <span className="truncate" title={title}>{title}</span>
                  </label>
                  {running === remoteId ? <LoaderCircle size={15} className="animate-spin" /> :
                    <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                      {state?.text && <Check size={13} />}{state?.text ?? (threadId ? '已关联' : item.open ? '已打开' : '')}
                    </span>}
                  {item.autoSync !== undefined && (
                    <button type="button" role="switch" aria-checked={item.autoSync} disabled={busy} onClick={() => toggleAuto(item)}
                      title={item.autoSync ? '关闭自动同步' : '开启自动同步'} aria-label={`自动同步 ${title}`}
                      className="w-7 rounded-full p-0.5 bg-[var(--border-strong)] aria-checked:bg-[var(--text-primary)] cursor-pointer">
                      <span className={`block size-3 rounded-full bg-[var(--bg-elevated)] ${item.autoSync ? 'translate-x-3' : ''}`} />
                    </button>
                  )}
                  {threadId ? (
                    <button type="button" disabled={busy} className={iconButton} title="打开本地对话"
                      onClick={() => { onOpen(threadId); onClose(); }}><ArrowUpRight size={15} /></button>
                  ) : (
                    <button type="button" disabled={busy} className={iconButton} title="导入此对话"
                      aria-label={`导入 ${title}`} onClick={() => start([remoteId])}><Download size={15} /></button>
                  )}
                </div>
                {state?.error && <div role="alert" className="text-xs pl-8 pb-2 text-red-400 break-words">{state.error}</div>}
              </div>
            );
          })}
        </div>
        <footer className="border-t border-[var(--border-subtle)] p-4 space-y-3">
          <p className="text-xs text-[var(--text-secondary)]">新对话存入未归档。原网页打开时自动同步，可逐条关闭。</p>
          <div className="flex items-center gap-3">
            <button type="button" className={iconButton} disabled={busy || !visible.length} onClick={() => {
              const ids = visible.map((i) => i.remoteId);
              setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
            }}>{all ? '取消全选' : '全选'}</button>
            <span className="flex-1 text-[var(--text-secondary)]" role="status">{selected.length > 0 && `已选 ${selected.length} 条`}</span>
            <button type="button" onClick={() => start(selected)} disabled={busy || !selected.length}
              className="px-4 py-2 rounded-xl font-medium bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer">
              {running ? '处理中…' : selected.length && syncOnly ? '同步所选' : '导入所选'}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
