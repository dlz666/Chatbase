import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronRight, FileText, Folder, FolderOpen, LoaderCircle, X } from 'lucide-react';
import type { LibrarySettings } from '../../../../shared/pi';
import { api } from '../api';

type Props = { onClose: () => void; mcpReady?: boolean; openMcp: () => void };
type Listing = { entries: { path: string; type: 'directory' | 'file' }[]; nextOffset: number | null };
const secondary = 'flex items-center gap-2 rounded-lg border border-[var(--border-strong)] px-3 py-2 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50';
const subtle = 'text-xs text-[var(--text-secondary)]';
const failure = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试';

function LibraryPreview() {
  const [dir, setDir] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<Listing>();
  const [error, setError] = useState('');
  function browse(path: string) {
    setDir(path);
    setOffset(0);
  }
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setResult(undefined);
    api<Listing>('list_library_files', { path: dir, offset, limit: 40 }, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(failure(e)); });
    return () => controller.abort();
  }, [dir, offset]);
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] overflow-hidden text-xs">
      <div className="flex gap-2 items-center py-1.5 px-2 bg-[var(--bg-panel)]">
        <button type="button" aria-label="上级目录" disabled={!dir} onClick={() => browse(dir.split('/').slice(0, -1).join('/'))}
          className="cursor-pointer disabled:opacity-30 p-1"><ArrowUp size={14} /></button>
        <span className="flex-1 truncate" title={dir}>{dir || '资料库根目录'}</span>
        {offset > 0 && <button type="button" className="cursor-pointer" onClick={() => setOffset(offset - 40)}>上一页</button>}
        {result?.nextOffset != null && <button type="button" className="cursor-pointer" onClick={() => setOffset(result.nextOffset!)}>下一页</button>}
      </div>
      <div className="max-h-40 overflow-auto p-1.5" key={dir + ':' + offset}>
        {error ? <div role="alert" className="p-2 text-red-400">{error}</div>
          : !result ? <LoaderCircle className="animate-spin m-2" size={14} />
          : !result.entries.length ? <div className="p-2">空目录</div>
          : result.entries.map(({ path, type }) => {
            const name = path.split('/').at(-1);
            return type === 'directory'
              ? <button key={path} type="button" className="w-full flex items-center gap-2 text-left px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                  onClick={() => browse(path)}>
                  <Folder size={14} className="shrink-0" /><span className="flex-1 truncate">{name}</span><ChevronRight size={13} />
                </button>
              : <div key={path} className="flex items-center gap-2 px-2 py-1.5 text-[var(--text-secondary)]">
                  <FileText size={14} className="shrink-0" /><span className="truncate" title={path}>{name}</span>
                </div>;
          })}
      </div>
    </div>
  );
}

export function SettingsDialog({ onClose, mcpReady, openMcp }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState<LibrarySettings>();
  const [path, setPath] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(true);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const directory = path.trim() || null;
  const active = !!directory && enabled;
  const changed = current && (directory !== current.directory || active !== current.enabled);
  const desktop = window.chatbaseDesktop;
  function load(data: LibrarySettings) {
    setCurrent(data);
    setPath(data.directory ?? '');
    setEnabled(!data.directory || data.enabled);
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const controller = new AbortController();
    api<LibrarySettings>('library_settings', {}, controller.signal)
      .then((data) => { if (!controller.signal.aborted) load(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(failure(e)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => { controller.abort(); el.close(); };
  }, []);

  function changePath(value: string) {
    setPath(value);
    setError('');
    setSaved(false);
    setPreview(false);
  }
  async function pick() {
    setBusy(true);
    try {
      const selected = await desktop?.pickDirectory(directory ?? undefined);
      if (selected) changePath(selected);
    } catch (e) { setError(failure(e)); }
    finally { setBusy(false); }
  }
  async function save() {
    setBusy(true);
    setError('');
    try {
      const data = await api<LibrarySettings>('set_library_settings', { directory, enabled: active });
      load(data);
      setSaved(true);
    } catch (e) { setError(failure(e)); }
    finally { setBusy(false); }
  }
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="设置"
      className="m-auto w-[min(520px,94vw)] rounded-2xl bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-2xl backdrop:bg-black/55">
      <div className="flex flex-col max-h-[88dvh] text-[13px]">
        <header className="px-5 pt-4 pb-3 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">设置</h2>
          <button type="button" aria-label="关闭" className="p-1.5 rounded-lg cursor-pointer hover:bg-[var(--bg-hover)]" onClick={onClose}><X size={17} /></button>
        </header>
        <div className="px-5 pb-5 overflow-auto space-y-4">
          <section className="space-y-2.5">
            <label htmlFor="library-directory" className="font-medium text-sm">资料库目录</label>
            <div className="flex items-center gap-2 mt-2">
              <input id="library-directory" value={path} disabled={busy || !current} placeholder="输入本机文件夹的完整路径"
                onChange={(e) => changePath(e.currentTarget.value)} spellCheck={false}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] outline-none focus:border-[var(--accent-line)] font-mono-code" />
              {desktop && <button type="button" disabled={busy || !current} onClick={pick} className={secondary}>
                <FolderOpen size={15} />选择目录
              </button>}
            </div>
            <div className={'flex items-center gap-2 ' + subtle}>
              <span className="flex-1">
                {!current ? busy ? '正在读取设置…' : '' : changed && directory !== current.directory
                  ? directory ? '保存时会检查目录是否可用。' : '保存后断开目录，原文件会保留。'
                  : !directory ? '选择存放课程笔记、讲义和其他资料的文件夹。'
                  : current.available ? `顶层有 ${current.folders} 个文件夹、${current.files} 个文件` : '目录不可用，请检查路径或磁盘连接。'}
              </span>
              {directory && <button type="button" disabled={busy} onClick={() => changePath('')} className="cursor-pointer hover:text-[var(--text-primary)]">移除目录</button>}
            </div>
          </section>
          <section className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center gap-3">
              <span className="flex-1 font-medium text-sm">允许 Pi 通过 MCP 读取资料库</span>
              <button type="button" role="switch" aria-label="允许 Pi 通过 MCP 读取资料库" aria-checked={active}
                disabled={busy || !directory} onClick={() => { setEnabled(!enabled); setPreview(false); setSaved(false); setError(''); }}
                className="rounded-full bg-[var(--border-strong)] aria-checked:bg-[var(--accent-line)] w-9 p-0.5 cursor-pointer disabled:opacity-40">
                <span className={'block size-4 rounded-full bg-white transition-transform ' + (active ? 'translate-x-4' : '')} />
              </button>
            </div>
            <p className={subtle + ' leading-relaxed'}>
              Pi 可按需浏览所有子目录、搜索文件名和读取内容。目录工具只读，不会复制资料或自动附加到聊天。使用云端模型时，读取的内容可能发送给模型服务商。
            </p>
            <div className="flex items-center gap-2">
              <span className={'size-2 rounded-full ' + (mcpReady ? 'bg-[var(--accent-line)]' : 'bg-amber-400')} />
              <span className={subtle + ' flex-1'}>{mcpReady ? 'Pi MCP 已注册' : 'Pi MCP 尚未配置'}</span>
              <button type="button" disabled={busy || !!changed} title={changed ? '请先保存设置' : undefined}
                className="flex items-center gap-1 text-xs cursor-pointer disabled:opacity-40"
                onClick={() => { onClose(); openMcp(); }}>管理 Pi MCP<ChevronRight size={13} /></button>
            </div>
            {active && !changed && current?.available && <>
              <button type="button" aria-expanded={preview} className="text-xs text-[var(--accent-line)] cursor-pointer"
                onClick={() => setPreview((open) => !open)}>{preview ? '收起目录预览' : '预览 MCP 可读取的文件'}</button>
              {preview && <LibraryPreview />}
            </>}
          </section>
          {error && <p role="alert" className="break-words text-red-400 text-xs">{error}</p>}
        </div>
        <footer className="flex items-center gap-3 px-5 py-3.5 border-t border-[var(--border-subtle)]">
          <span className="flex flex-1 items-center gap-1.5 text-xs text-[var(--text-secondary)]" role="status">
            {saved && <><Check size={14} className="text-[var(--accent-line)]" />已保存</>}
          </span>
          <button type="button" className="px-2 py-2 cursor-pointer" onClick={onClose}>{changed ? '取消' : '完成'}</button>
          <button type="button" onClick={save} disabled={busy || !changed}
            className="px-4 py-2 rounded-lg font-medium bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer">保存</button>
        </footer>
      </div>
    </dialog>
  );
}
