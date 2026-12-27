import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Check, ChevronRight, FileText, Folder, FolderOpen, LoaderCircle, RefreshCw, Search, X } from 'lucide-react';
import type { CourseFolder, CourseListing, CourseMaterial } from '../../../../shared/bridge';
import type { LibrarySettings } from '../../../../shared/pi';
import type { CourseNode } from '../types/study';
import { api } from '../api';

const muted = 'text-xs text-[var(--text-secondary)]';
const button = 'rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40';
const icon = 'p-1.5 shrink-0 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-40';
const message = (e: unknown) => e instanceof Error ? e.message : '读取失败，请重试';

export function CourseFolderDialog({ course, onClose }: { course: CourseNode; onClose: (saved?: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [library, setLibrary] = useState<LibrarySettings>();
  const [path, setPath] = useState(course.folder ? course.folder.path || '.' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const desktop = window.chatbaseDesktop;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const controller = new AbortController();
    api<LibrarySettings>('library_settings', {}, controller.signal)
      .then(setLibrary).catch((e) => { if (!controller.signal.aborted) setError(message(e)); });
    return () => { controller.abort(); el.close(); };
  }, []);

  async function pick() {
    setBusy(true);
    try {
      const dir = await desktop?.pickDirectory(library?.directory ?? undefined, 'course');
      if (dir) { setPath(dir); setError(''); }
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function save(directory: string | null) {
    setBusy(true);
    try {
      await api('set_course_folder', { courseId: course.id, directory });
      onClose(true);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  return createPortal(
    <dialog ref={dialog} aria-label="课程资料文件夹" onCancel={() => onClose()}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[min(500px,94vw)] bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-2xl backdrop:bg-black/55 shadow-2xl text-[13px]">
      <header className="flex items-center gap-2 px-5 pt-4">
        <FolderOpen size={18} className="text-[var(--text-secondary)]" />
        <h2 className="font-semibold text-[15px] truncate flex-1">{course.title} · 资料文件夹</h2>
        <button type="button" aria-label="关闭" className={icon} onClick={() => onClose()}><X size={17} /></button>
      </header>
      <div className="space-y-3 p-5">
        {library?.directory ? <>
          <p className={muted + ' break-all select-text'}>资料库 · {library.directory}</p>
          <div className="flex gap-2">
            <input aria-label="课程文件夹路径" placeholder="输入资料库内的相对路径或完整路径"
              className="flex-1 min-w-0 outline-none rounded-lg border border-[var(--border-strong)] focus:border-[var(--accent-line)] bg-[var(--bg-canvas)] px-3 py-2"
              value={path} onChange={(e) => { setPath(e.currentTarget.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && path.trim() && !busy) void save(path.trim()); }} />
            {desktop && <button type="button" className={button + ' border border-[var(--border-strong)]'} disabled={busy} onClick={pick}>选择文件夹</button>}
          </div>
          <p className={muted + ' leading-relaxed'}>本课程下的对话都可从「资料」选择文件。只有发送时勾选的文件会随问题发出。解除关联会保留原文件。</p>
        </> : library && <p>请先在左下角「设置」中选择资料库目录。</p>}
        {error && <div role="alert" className="text-red-400 break-words">{error}</div>}
      </div>
      <footer className="flex items-center gap-2 px-5 py-3 border-t border-[var(--border-subtle)]">
        {course.folder && <button type="button" disabled={busy} className={button + ' text-[var(--text-secondary)]'} onClick={() => save(null)}>解除关联</button>}
        <span className="flex-1" />
        <button type="button" className={button} onClick={() => onClose()}>取消</button>
        <button type="button" onClick={() => save(path.trim())} disabled={busy || !library?.directory || !path.trim()}
          className="rounded-lg py-2 px-4 bg-[var(--text-primary)] text-[var(--bg-canvas)] cursor-pointer disabled:opacity-40">保存关联</button>
      </footer>
    </dialog>, document.body
  );
}

const limit = 50;

export function CourseFiles({ courseId, folder, ids, disabled, onToggle }: {
  courseId: string; folder: CourseFolder; ids: string[]; disabled: boolean; onToggle: (file: CourseMaterial) => void;
}) {
  const [path, setPath] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState<CourseListing>();
  const [error, setError] = useState('');
  const term = query.trim();
  const parts = path.split('/').filter(Boolean);
  const title = [folder.path.split('/').at(-1) || '资料库', ...parts].join(' / ');

  function browse(next: string) {
    setQuery('');
    setOffset(0);
    setPath(next);
  }

  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    setError('');
    const timer = window.setTimeout(() => {
      api<CourseListing>('list_course_files', { courseId, folderId: folder.id, path, query: term || undefined, offset, limit }, controller.signal)
        .then((data) => { if (!controller.signal.aborted) setPage(data); })
        .catch((e) => { if (!controller.signal.aborted) setError(message(e)); });
    }, term ? 220 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [courseId, folder.id, path, term, offset, refresh]);

  return (
    <div>
      <div className="flex gap-1 items-center px-1 py-1 text-xs">
        <button type="button" aria-label="上级目录" className={icon} disabled={!path} onClick={() => browse(parts.slice(0, -1).join('/'))}><ArrowUp size={15} /></button>
        <button type="button" className="flex-1 truncate text-left cursor-pointer" title={'返回 ' + (folder.path || '资料库')} onClick={() => browse('')}>{title}</button>
        <button type="button" aria-label="刷新文件" className={icon} onClick={() => { setOffset(0); setRefresh((v) => v + 1); }}><RefreshCw size={13} /></button>
      </div>
      <label className="flex items-center gap-2 mx-1 px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)]">
        <Search size={14} className="text-[var(--text-muted)]" />
        <input value={query} onChange={(e) => { setQuery(e.currentTarget.value); setOffset(0); }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          className="min-w-0 flex-1 outline-none" placeholder="搜索当前文件夹及子目录" />
        {query && <button type="button" aria-label="清除搜索" onClick={() => browse(path)} className="cursor-pointer"><X size={14} /></button>}
      </label>
      <div key={path + ':' + term + ':' + offset} className="mt-1 min-h-12 max-h-[min(36vh,300px)] overflow-y-auto overscroll-contain">
        {error ? <p role="alert" className="text-xs p-3 text-red-400 break-words">{error}</p>
          : !page ? <LoaderCircle size={15} className="animate-spin m-4" />
          : !page.entries.length ? <p className={muted + ' p-3'}>{term ? '没有匹配的文件' : '文件夹为空'}</p>
          : page.entries.map((entry) => {
            const file = entry.type === 'file' ? entry.file : undefined;
            const checked = !!file && ids.includes(file.id);
            const name = entry.path.split('/').at(-1)!;
            const subdir = entry.path.split('/').slice(0, -1).join('/');
            return (
              <button type="button" key={entry.path} aria-label={name} title={entry.path}
                className="w-full rounded-xl flex items-center gap-2.5 text-left px-2.5 py-2 hover:bg-[var(--bg-hover)] cursor-pointer aria-pressed:bg-[var(--accent-soft)]"
                aria-pressed={file ? checked : undefined} disabled={!!file && disabled}
                onClick={() => file ? onToggle(file) : browse(entry.path)}>
                {checked ? <Check size={16} className="text-[var(--accent-line)]" /> : file ? <FileText size={16} /> : <Folder size={16} />}
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{name}</span>
                  {term && subdir && <span className="block truncate text-[11px] text-[var(--text-muted)]">{subdir}</span>}
                </span>
                {file ? <span className="text-[11px] text-[var(--text-muted)]">
                  {file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB'}
                </span> : <ChevronRight size={14} className="text-[var(--text-muted)]" />}
              </button>
            );
          })}
      </div>
      {page && (offset > 0 || page.nextOffset !== null) && <div className="flex items-center justify-between text-xs border-t border-[var(--border-subtle)] pt-1">
        <button type="button" disabled={!offset} className={button} onClick={() => setOffset(offset - limit)}>上一页</button>
        <span className={muted}>第 {1 + offset / limit} 页</span>
        <button type="button" disabled={page.nextOffset === null} className={button} onClick={() => setOffset(offset + limit)}>下一页</button>
      </div>}
    </div>
  );
}
