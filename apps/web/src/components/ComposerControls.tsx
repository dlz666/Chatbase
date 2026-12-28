import { usePreferences } from '../preferences';
import { useActionMenu } from './ActionMenu';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, Bot, Check, ChevronDown, Columns2, FileText, FolderOpen, Inbox, Paperclip, Search, Settings, Trash2, Upload, X } from 'lucide-react';
import { CourseFiles, CourseFolderDialog } from './CourseFolder';
import { PROVIDER_META, type CourseNode } from '../types/study';
import { webProviders, MAX_MATERIAL_BYTES, MAX_MATERIALS, type CourseMaterial } from '../../../../shared/bridge';
import { api } from '../api';
import { ProviderGlyph } from './Icons';
import type { WebProviderId } from './ModelSelector';

type Mode = WebProviderId | 'dual';
const modes: Mode[] = [...webProviders, 'dual'];
const label = (id: Mode) => id === 'dual' ? '双端并排' : PROVIDER_META[id].shortLabel;

function ModeIcon({ id }: { id: Mode }) {
  return id === 'dual' ? <Columns2 size={15} /> : <ProviderGlyph provider={id} className="size-4" />;
}

function usePopup() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return { open, setOpen, root, trigger };
}

const popup = 'absolute bottom-full mb-2 z-40 rounded-2xl p-1.5 bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-xl text-[13px] text-[var(--text-primary)]';
const option = 'w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] cursor-pointer';

export function ModePicker({ value, onChange }: { value: Mode; onChange: (mode: Mode) => void }) {
  const { open, setOpen, root, trigger } = usePopup();
  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-label={`切换对话模式，当前为${label(value)}`}
        title={label(value)}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2 h-8 rounded-full hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-active)] text-[13px] font-medium cursor-pointer"
      >
        <ModeIcon id={value} />
        <span className="hidden @[480px]:inline">{label(value)}</span>
        <ChevronDown size={14} className="text-[var(--text-muted)]" />
      </button>
      {open && (
        <div className={`${popup} right-0 w-44 max-h-[min(60vh,340px)] overflow-y-auto`}>
          {modes.map((id) => (
            <div key={id}>
              {id === 'dual' && <div className="mx-2 my-1 border-t border-[var(--border-subtle)]" />}
              <button
                type="button"
                aria-pressed={id === value}
                className={option}
                onClick={() => {
                  onChange(id);
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                <ModeIcon id={id} />
                {label(id)}
                {id === value && <Check size={15} className="ml-auto" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const tool = 'inline-flex items-center justify-center h-8 px-2 gap-1.5 rounded-full text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] aria-expanded:bg-[var(--bg-active)] cursor-pointer';
const panel = `${popup} left-0 w-[min(330px,100cqw)] max-h-[calc(100dvh-135px)] overflow-y-auto overscroll-contain`;
const heading = 'px-2.5 py-1.5 text-xs text-[var(--text-muted)]';

export function CoursePicker({ courses, parentId, onMove }: {
  courses: CourseNode[];
  parentId: string | null;
  onMove: (parentId: string | null) => Promise<boolean>;
}) {
  const { open, setOpen, root, trigger } = usePopup();
  const [query, setQuery] = useState('');
  const groups = courses.flatMap((course) => course.chapters.map((chapter) => ({
    id: chapter.id,
    label: `${chapter.code} ${chapter.title}`.trim(),
    title: `${course.title} / ${chapter.code} ${chapter.title}`,
    sections: chapter.sections,
  })));
  const course = courses.find((c) => c.id === parentId);
  const group = groups.find((g) => g.id === parentId || g.sections.some((s) => s.id === parentId));
  const current = group?.sections.find((s) => s.id === parentId);
  const short = current ? `${current.code} ${current.title}`.trim() : course?.title ?? group?.label ?? '未归档';
  const location = group && current ? `${group.title} / ${short}` : group?.title ?? short;
  const matchingCourses = courses.filter((c) => c.title.toLowerCase().includes(query.trim().toLowerCase()));
  const results = groups.map((g) => ({
    ...g, sections: g.sections.filter((s) =>
      `${g.title} ${s.code} ${s.title}`.toLowerCase().includes(query.trim().toLowerCase())),
  })).filter((g) => g.sections.length);
  async function move(id: string | null) {
    if (parentId === id || await onMove(id)) setOpen(false);
  }
  return (
    <div ref={root}>
      <button ref={trigger} type="button" className={tool} aria-expanded={open}
        title={location} aria-label={`对话归属，${location}`}
        onClick={() => { setOpen(!open); setQuery(''); }}>
        <BookOpen size={16} strokeWidth={1.7} />
        <span className="hidden @[540px]:inline group-data-[dual]:hidden @[690px]:group-data-[dual]:inline max-w-[116px] truncate">{short}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className={panel}>
          <div className={heading}>当前归属</div>
          <div className="px-2.5 pb-2 break-words">{location}</div>
          <label className="flex items-center gap-2 mx-1 px-2.5 py-2 rounded-lg bg-[var(--bg-hover)]">
            <Search size={14} className="text-[var(--text-muted)]" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
              className="min-w-0 flex-1 outline-none" placeholder="搜索课程、章节或小节" />
          </label>
          <div className="mt-1 max-h-[min(36vh,300px)] overflow-y-auto overscroll-contain">
            {!query.trim() && (
              <button type="button" className={option} onClick={() => move(null)}>
                <Inbox size={15} />{parentId ? '移至未归档' : '未归档'}
                {!parentId && <Check size={15} className="ml-auto" />}
              </button>
            )}
            {matchingCourses.map((c) => (
              <button type="button" key={c.id} className={option} onClick={() => move(c.id)}
                aria-label={`移至课程 ${c.title}`} aria-pressed={parentId === c.id}>
                <BookOpen size={15} /><span className="truncate">{c.title}</span>
                {c.folder && <FolderOpen size={14} className="text-[var(--text-muted)]" />}
                {parentId === c.id && <Check size={15} className="ml-auto" />}
              </button>
            ))}
            {results.map((g) => (
              <div key={g.id} className="mt-1 border-t border-[var(--border-subtle)] pt-1">
                <div className={heading}>{g.title}</div>
                {g.sections.map((s) => (
                  <button type="button" key={s.id} className={option} onClick={() => move(s.id)}
                    aria-label={`移至 ${s.code} ${s.title}`} aria-pressed={parentId === s.id}>
                    <span className="min-w-0 break-words">{s.code} {s.title}</span>
                    {parentId === s.id && <Check size={15} className="ml-auto shrink-0" />}
                  </button>
                ))}
              </div>
            ))}
            {!results.length && !matchingCourses.length && <div className={heading}>没有匹配的课程或小节</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('无法读取文件'));
    reader.readAsDataURL(file);
  });
}

function sizeLabel(size: number) {
  return size < 1048576 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1048576).toFixed(1)} MB`;
}

export function currentMaterials(picked: CourseMaterial[], course: CourseNode | undefined, files: CourseMaterial[]) {
  return picked.flatMap((file) => {
    if (file.folderId) return file.courseId === course?.id && file.folderId === course?.folder?.id ? [file] : [];
    const saved = files.find((item) => item.id === file.id);
    return saved ? [saved] : [];
  });
}

export function MaterialPicker({ course, files, selected, onSelect, busy }: {
  course?: CourseNode;
  files: CourseMaterial[];
  selected: CourseMaterial[];
  onSelect: (files: CourseMaterial[]) => void;
  busy: boolean;
}) {
  const { open, setOpen, root, trigger } = usePopup();
  const input = useRef<HTMLInputElement>(null);
  const { openSettings } = usePreferences();
  const actionMenu = useActionMenu();
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState(false);
  const [uploads, setUploads] = useState(false);
  const showFolder = !!course?.folder && !uploads;
  const [error, setError] = useState('');
  const ids = selected.map((file) => file.id);
  async function upload(batch: File[]) {
    if (!batch.length) return;
    setSaving(true);
    setUploads(true);
    setError('');
    try {
      for (const file of batch) {
        if (!file.size || file.size > MAX_MATERIAL_BYTES) throw Error(`${file.name} 为空或超过 20 MB`);
        await api('save_material', { courseId: course?.id ?? null, name: file.name, type: file.type, base64: await readFile(file) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }
  function toggle(file: CourseMaterial) {
    setError('');
    if (ids.includes(file.id)) return onSelect(selected.filter((item) => item.id !== file.id));
    if (!file.size) return setError('无法发送空文件');
    if (selected.some((f) => f.name === file.name)) return setError('一次只能发送一份同名资料');
    if (ids.length >= MAX_MATERIALS || selected.reduce((sum, f) => sum + f.size, file.size) > MAX_MATERIAL_BYTES)
      return setError('单次最多选择 5 份资料，合计不超过 20 MB');
    onSelect([...selected, file]);
  }
  async function remove(file: CourseMaterial) {
    if (!window.confirm(`从本地资料库删除「${file.name}」？此操作无法撤销。`)) return;
    setError('');
    try {
      await api('delete_material', { id: file.id });
      onSelect(selected.filter((item) => item.id !== file.id));
    } catch { setError('删除失败，请重试'); }
  }
  return (
    <div ref={root}>
      {actionMenu.menu}
      <button type="button" className={tool} ref={trigger} aria-expanded={open} aria-label="课程资料库与上传文件"
        onContextMenu={(e) => {
          setOpen(false);
          actionMenu.show(e, [
            ...(course?.folder ? [{ icon: FolderOpen, label: '浏览课程文件夹', run: () => {
              setUploads(false); setError(''); setOpen(true);
            }}] : []),
            { icon: FileText, label: '查看已上传资料', run: () => { setUploads(true); setError(''); setOpen(true); } },
            { icon: Upload, label: '上传文件', disabled: saving || busy, run: () => {
              setUploads(true); setError(''); setOpen(true); input.current?.click();
            }},
            ...(course ? [{ icon: FolderOpen, label: course.folder ? '管理资料文件夹' : '关联资料文件夹',
              divider: true, disabled: saving || busy, run: () => setSettings(true) }] : []),
            { icon: Settings, label: '资料库设置', run: () => openSettings('library') },
          ]);
        }}
        title="课程资料库与上传文件" onClick={() => { setOpen(!open); setUploads(false); setError(''); }}>
        <Paperclip size={16} strokeWidth={1.7} />
        <span className="hidden @[600px]:inline group-data-[dual]:hidden">资料</span>
      </button>
      <input ref={input} hidden type="file" multiple onChange={(e) => {
        void upload(Array.from(e.target.files ?? []));
        e.target.value = '';
      }} />
      {settings && course && <CourseFolderDialog course={course} onClose={(saved) => {
        setSettings(false);
        setUploads(false);
        if (saved) { setOpen(true); setError(''); }
      }} />}
      {open && (
        <div className={`${popup} left-0 w-[min(380px,100cqw)] max-h-[calc(100dvh-255px)] overflow-y-auto overscroll-contain`}>
          <div className="flex items-center gap-1 p-1 text-xs">
            {course?.folder ? <>
              <button type="button" aria-pressed={showFolder} onClick={() => { setUploads(false); setError(''); }}
                className="flex gap-1.5 items-center rounded-lg px-2 py-2 cursor-pointer aria-pressed:bg-[var(--bg-active)]"><FolderOpen size={14} />课程文件夹</button>
              <button type="button" aria-pressed={uploads} onClick={() => { setUploads(true); setError(''); }}
                className="rounded-lg px-2 py-2 cursor-pointer aria-pressed:bg-[var(--bg-active)]">已上传 {files.length}</button>
            </> : <div className="font-medium text-[13px] px-1.5 truncate">{course ? course.title + ' · 资料' : '本地课程资料库'}</div>}
            <span className="flex-1" />
            {course && <button type="button" disabled={saving || busy} onClick={() => { setOpen(false); setSettings(true); }}
              className="text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)] py-2 px-1.5">
              {course.folder ? '管理文件夹' : '关联文件夹'}
            </button>}
          </div>
          {course?.folder && showFolder ? (
            <CourseFiles key={course.folder.id} courseId={course.id} folder={course.folder} ids={ids} disabled={busy} onToggle={toggle} />
          ) : <>
            <div className="max-h-[min(36vh,300px)] overflow-y-auto overscroll-contain">
              {files.map((file) => (
                <div key={file.id} className="flex items-center">
                  <button type="button" disabled={busy} className={`${option} min-w-0 flex-1 aria-pressed:bg-[var(--bg-active)]`}
                    aria-pressed={ids.includes(file.id)} title={`${file.name} · ${sizeLabel(file.size)}`} onClick={() => toggle(file)}>
                    {ids.includes(file.id) ? <Check size={16} /> : <FileText size={16} />}
                    <span className="flex-1 truncate">{file.name}</span>
                  </button>
                  <button type="button" disabled={busy} aria-label={`删除资料 ${file.name}`} title="从资料库删除"
                    className="p-2 text-[var(--text-muted)] hover:text-red-500 cursor-pointer" onClick={() => remove(file)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button type="button" disabled={saving} onClick={() => input.current?.click()} className={option}>
              <Upload size={15} />{saving ? '保存中…' : '上传文件'}
            </button>
          </>}
          {error && <div role="alert" className="text-xs text-red-500 px-2.5 pb-2 break-words">{error}</div>}
          {selected.length > 0 && <div className="flex items-center justify-between gap-2 pt-1.5 mt-1 px-2 pb-0.5 border-t border-[var(--border-subtle)] text-xs">
            <span className="text-[var(--text-secondary)]">已选 {selected.length} 份 · {sizeLabel(selected.reduce((sum, f) => sum + f.size, 0))}</span>
            <button type="button" onClick={() => { setOpen(false); trigger.current?.focus(); }}
              className="px-3 py-1.5 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] cursor-pointer">完成</button>
          </div>}
        </div>
      )}
    </div>
  );
}

export function AgentButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="本地 Agent · 临时问答与改写" aria-label="本地 Agent" className={tool}>
      <Bot size={17} strokeWidth={1.7} />
      <span className="hidden @[660px]:inline group-data-[dual]:hidden">本地 Agent</span>
    </button>
  );
}

export function SelectedMaterials({ files, onRemove, recipient, busy }: {
  files: CourseMaterial[];
  onRemove: (id: string) => void;
  recipient: string | null;
  busy: boolean;
}) {
  if (!files.length) return null;
  return (
    <div className="px-2 pb-1 text-xs">
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {files.map((file) => (
          <div key={file.id} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg pl-2 pr-1 py-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <FileText size={14} />
            <span className="max-w-40 truncate" title={file.name}>{file.name}</span>
            <button type="button" disabled={busy} className="p-1 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
              onClick={() => onRemove(file.id)} aria-label={`取消附加 ${file.name}`}><X size={13} /></button>
          </div>
        ))}
      </div>
      <div className="text-[var(--text-secondary)]">{recipient ? `附件将发送给 ${recipient}` : '旁路对话暂不支持附件，请先取消附加'}</div>
    </div>
  );
}
