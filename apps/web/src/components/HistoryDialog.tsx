import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Clock3, Download, Folder, FolderOpen, Link2, LoaderCircle, Pin, RefreshCw, Search, X } from 'lucide-react';
import { historyGroups, projectPlan, toggleHistoryIds, type Course } from '../historyGroups';
import { conversationPrefix, webProviders, type HistoryCatalog, type HistoryItem, type Provider } from '../../../../shared/bridge';
import { PROVIDER_META } from '../types/study';
import { ProviderGlyph } from './Icons';
import { api } from '../api';

type Catalog = HistoryCatalog & { projectCourses: Record<string, string | null> };
type Result = { id: string; courseId: string | null; filed: boolean; added: number; created: boolean; autoSync: boolean };
type Status = { error?: string; text?: string };
type Props = { courses: Course[]; unfiled: { id: string }[]; onClose: () => void; onOpen: (id: string) => void };
type Plan = ReturnType<typeof projectPlan>;
const iconButton = 'p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40';
const message = (e: unknown) => e instanceof Error ? e.message : '读取失败，请重试';

export function HistoryDialog(props: Props) {
  const [provider, setProvider] = useState<Provider>(() =>
    webProviders.find(id => id === localStorage.getItem('chatbase-import-provider')) ?? 'chatgpt-web');
  // Remount on switch so delayed responses, selections and project mappings never cross platforms.
  return <PlatformHistory key={provider} {...props} provider={provider} onSwitch={id => {
    localStorage.setItem('chatbase-import-provider', id);
    setProvider(id);
  }} />;
}

function PlatformHistory({ courses, unfiled, onClose, onOpen, provider, onSwitch }: Props & {
  provider: Provider; onSwitch: (id: Provider) => void;
}) {
  const chatgpt = provider === 'chatgpt-web';
  const platform = PROVIDER_META[provider].shortLabel;
  const [destination, setDestination] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const stopped = useRef(false);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [projects, setProjects] = useState<HistoryCatalog['projects']>([]);
  const [saved, setSaved] = useState(new Map<string, string | null>());
  const [choices, setChoices] = useState(new Map<string, string | null | undefined>());
  const [fileUnfiled, setFileUnfiled] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState('');
  const [progress, setProgress] = useState('');
  useEffect(() => {
    const update = (event: Event) => {
      const { remoteId, text, provider: source } = (event as CustomEvent).detail;
      if (source === provider && remoteId === running) setProgress(text);
    };
    window.addEventListener('chatbase:import-progress', update);
    return () => window.removeEventListener('chatbase:import-progress', update);
  }, [running, provider]);
  const [saving, setSaving] = useState('');
  const busy = !!running || loading || !!saving;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api<Catalog | HistoryItem[]>('web_history', { provider, grouped: true });
      if (!Array.isArray(data) && data.projects.length && !data.projectCourses)
        throw Error('本地服务尚不支持项目归档，请退出旧版 Chatbase 后重新打开新版。');
      const list = Array.isArray(data) ? data : data.items;
      setSaved(new Map(Array.isArray(data) ? [] : Object.entries(data.projectCourses ?? {})));
      setProjects(Array.isArray(data) ? [] : data.projects);
      setIncomplete(Array.isArray(data) || !!data.incomplete);
      setItems(list);
      const available = new Set(list.map((item) => item.remoteId));
      setSelected((prev) => prev.filter((id) => available.has(id)));
      setStatus({});
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [provider]);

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

  const { groups, ids: visible } = useMemo(() => historyGroups({ items, projects }, query), [items, projects, query]);
  const plans = useMemo(() => new Map(projects.map((p) => [p.id,
    projectPlan(p, courses, choices.has(p.id) ? choices.get(p.id) : saved.get(p.id)),
  ])), [projects, courses, choices, saved]);
  const courseOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { title } of courses) counts.set(title, (counts.get(title) ?? 0) + 1);
    return courses.map(({ id, title, subtitle }) => (
      <option key={id} value={'course:' + id}>
        {title}{counts.get(title)! > 1 ? ` · ${subtitle ? subtitle + ' ' : ''}${id.slice(0, 6)}` : ''}
      </option>
    ));
  }, [courses]);
  const unfiledIds = new Set(unfiled.map((t) => t.id));
  const itemsById = new Map(items.map((item) => [item.remoteId, item]));
  const planFor = (item: HistoryItem) => item.projectId ? plans.get(item.projectId) : undefined;
  const canFile = (item: HistoryItem) => {
    const plan = planFor(item);
    return !!item.threadId && unfiledIds.has(item.threadId) && (plan ? plan.courseId !== null : !!destination);
  };
  const choose = (projectId: string, courseId?: string | null) =>
    setChoices((prev) => new Map(prev).set(projectId, courseId));
  const checkedIds = new Set(selected);
  const movable = items.filter((item) => checkedIds.has(item.remoteId) && canFile(item)).length;
  const all = visible.length > 0 && visible.every((id) => checkedIds.has(id));
  const syncOnly = items.every((item) => !checkedIds.has(item.remoteId) || !!item.threadId);
  const toggle = (ids: string[]) => setSelected((prev) => toggleHistoryIds(prev, ids));
  function update(remoteId: string, changes: Partial<HistoryItem>) {
    setItems((prev) => prev.map((i) => i.remoteId === remoteId ? { ...i, ...changes } : i));
  }
  async function openSource(remoteId: string) {
    setSaving(remoteId);
    setError('');
    try {
      await api('open_history_chatgpt', { remoteId });
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving('');
    }
  }
  async function toggleAuto(item: HistoryItem) {
    setSaving(item.remoteId);
    setError('');
    try {
      await api('set_history_sync', { provider, threadId: item.threadId, enabled: !item.autoSync });
      update(item.remoteId, { autoSync: !item.autoSync });
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving('');
    }
  }
  async function start(ids: string[], includeUnfiled = false) {
    setError('');
    const batchCourses = new Map<string, string | null>();
    const jobs = ids.map((remoteId) => {
      const item = itemsById.get(remoteId)!;
      const move = includeUnfiled && canFile(item);
      const plan = !item.threadId || move ? planFor(item) : undefined;
      return { remoteId, plan, move };
    });
    const missing = jobs.find(({ plan }) => plan?.courseId === '')?.plan;
    if (missing) {
      setQuery('');
      setError(`请先为「${missing.title}」选择课程。`);
      return;
    }
    if (ids.length > 1) setQuery('');
    for (const { remoteId, plan, move } of jobs) {
      if (stopped.current) break;
      setProgress('');
      setRunning(remoteId);
      setStatus((p) => ({ ...p, [remoteId]: {} }));
      try {
        const project = plan && {
          id: plan.id, title: plan.title,
          courseId: batchCourses.has(plan.id) ? batchCourses.get(plan.id) : plan.courseId,
        };
        const result = await api<Result>('import_history', { provider, remoteId, project,
          courseId: project ? undefined : destination || null, fileUnfiled: move });
        if (project && (result.created || result.filed)) {
          batchCourses.set(project.id, result.courseId);
          choose(project.id, result.courseId);
        }
        update(remoteId, { threadId: result.id, autoSync: result.autoSync });
        const text = result.created ? `已导入 ${result.added} 轮` : result.filed ? '已归档' : result.added ? `新增 ${result.added} 轮` : '已同步';
        setStatus((p) => ({ ...p, [remoteId]: { text } }));
        setSelected((p) => p.filter((id) => id !== remoteId));
      } catch (e) {
        setStatus((p) => ({ ...p, [remoteId]: { error: message(e) } }));
      }
    }
    if (includeUnfiled) setFileUnfiled(false);
    setRunning('');
  }
  function coursePicker(plan: Plan, eligible: boolean) {
    const { id, title, courseId, canCreate } = plan;
    const value = courseId === undefined ? 'new' : courseId === null ? 'unfiled' : courseId ? 'course:' + courseId : '';
    return (
      <div className="relative w-[39%] max-w-52 shrink-0">
        <select aria-label={`${title} 的目标课程`} disabled={busy || !eligible} value={value}
          title={courseId === undefined ? `新建课程「${title}」` : courses.find((c) => c.id === courseId)?.title}
          onChange={(event) => {
            const next = event.currentTarget.value;
            choose(id, next === 'new' ? undefined : next === 'unfiled' ? null : next.slice('course:'.length));
            setError('');
          }}
          className="w-full appearance-none truncate rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1.5 pl-2.5 pr-6 text-xs cursor-pointer focus-visible:outline-[var(--accent-line)] disabled:opacity-60">
          {!value && <option value="" disabled>请选择课程</option>}
          {canCreate && <option value="new">＋ 新建同名课程</option>}
          {courses.length > 0 && <optgroup label="已有课程">{courseOptions}</optgroup>}
          <option value="unfiled">未归档</option>
        </select>
        <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
      </div>
    );
  }
  function renderItem(item: HistoryItem, inPinned: boolean) {
    const { remoteId, title, threadId } = item;
    const state = status[remoteId];
    const checked = checkedIds.has(remoteId);
    const plan = inPinned ? planFor(item) : undefined;
    return (
      <div key={remoteId} className="ml-5 rounded-xl hover:bg-[var(--bg-hover)]">
        <div className="flex items-center gap-2 px-2">
          <label className="flex min-w-0 flex-1 items-center gap-3 py-2.5 cursor-pointer">
            <input type="checkbox" aria-label={title} className="accent-[var(--text-primary)]" disabled={busy} checked={checked}
              onChange={() => toggle([remoteId])} />
            <span className="truncate" title={title}>{title}</span>
            {plan && <span className="truncate max-w-[35%] text-xs text-[var(--text-muted)]" title={plan.title}>{plan.title}</span>}
          </label>
          {running === remoteId ? (
            <span role="status" className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <LoaderCircle size={15} className="animate-spin shrink-0" /><span className="max-w-48 truncate" title={progress}>{progress || '正在读取对话…'}</span>
            </span>
          ) :
            <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
              {state?.text && <Check size={13} />}{state?.text ?? (threadId ? unfiledIds.has(threadId) ? '未归档' : '已关联' : item.open ? '已打开' : '')}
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
        {state?.error && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 pl-8 pb-2 pr-2 text-xs">
            <span role="alert" className="min-w-0 flex-auto text-red-400 break-words">{state.error}</span>
            {chatgpt ? (
              <button type="button" disabled={busy} onClick={() => openSource(remoteId)}
                className="text-[var(--text-secondary)] hover:underline disabled:opacity-50 cursor-pointer">打开原对话</button>
            ) : (
              <a href={conversationPrefix[provider] + encodeURIComponent(remoteId)} target="_blank" rel="noreferrer"
                className="text-[var(--text-secondary)] hover:underline">打开原对话</a>
            )}
            <button type="button" disabled={busy} aria-label={`重试 ${title}`}
              onClick={() => start([remoteId], fileUnfiled)}
              className="text-[var(--accent-line)] hover:underline disabled:opacity-50 cursor-pointer">重试</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="导入对话"
      className="m-auto w-[min(568px,94vw)] rounded-2xl bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl border border-[var(--border-strong)] backdrop:bg-black/55">
      <div className="flex flex-col max-h-[85dvh] text-[13px]">
        <header className="px-5 pt-4 pb-3 flex items-center gap-1">
          <h2 className="flex-1 text-[15px] font-semibold">导入对话</h2>
          <button type="button" title="刷新列表" disabled={busy} className={iconButton} onClick={refresh}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button type="button" title={running ? '关闭并停止后续导入' : '关闭'} className={iconButton} onClick={onClose}><X size={17} /></button>
        </header>
        <div role="group" aria-label="导入平台" className="flex mx-5 gap-0.5 mb-3 p-1 rounded-xl bg-[var(--bg-canvas)] overflow-x-auto">
          {webProviders.map(id => (
            <button key={id} type="button" aria-pressed={id === provider} disabled={!!running || !!saving}
              onClick={() => onSwitch(id)}
              className="inline-flex flex-1 justify-center items-center gap-1.5 px-2 py-1.5 text-[12px] whitespace-nowrap rounded-lg cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)] aria-pressed:text-[var(--text-primary)] aria-pressed:bg-[var(--bg-active)] aria-pressed:font-medium disabled:cursor-default">
              <ProviderGlyph provider={id} className="size-3.5 shrink-0" />{PROVIDER_META[id].shortLabel}
            </button>
          ))}
        </div>
        <label className="mx-5 flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] focus-within:border-[var(--border-strong)]">
          <Search size={15} className="text-[var(--text-muted)]" />
          <input autoFocus placeholder={chatgpt ? '搜索项目或对话标题' : '搜索' + platform + '对话标题'} className="flex-1 min-w-0 outline-none" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {error && <div role="alert" className="mx-5 mt-3 text-red-400 break-words">{error}</div>}
        <div className="overflow-y-auto overscroll-contain my-2 px-3 min-h-20 max-h-[55dvh]">
          {!groups.length && !error && <p className="py-8 text-center text-[var(--text-secondary)]">
            {loading ? '正在读取' + platform + '对话…' : query ? '没有匹配的对话' : chatgpt ?
              '请在浏览器中打开并登录 ChatGPT，展开侧栏后刷新列表。' : <>
              请在浏览器中<a className="text-[var(--accent-line)] hover:underline" href={new URL(conversationPrefix[provider]).origin} target="_blank" rel="noreferrer">打开 {platform}</a>，登录并展开侧栏后刷新列表
            </>}
          </p>}
          {groups.map((group, index) => {
            const plan = group.projectId ? plans.get(group.projectId) : undefined;
            const ids = group.items.map((i) => i.remoteId);
            const count = ids.filter((id) => checkedIds.has(id)).length;
            const matches = !!query.trim();
            const failed = ids.filter((id) => status[id]?.error).length;
            const expanded = matches || ids.includes(running) || !(folded[group.key] ?? (group.kind === 'project' || group.kind === 'local'));
            const Icon = group.kind === 'project' ? (expanded ? FolderOpen : Folder) :
              group.kind === 'pinned' ? Pin : group.kind === 'recent' ? Clock3 : Link2;
            return (
              <section key={group.key} aria-label={group.title}>
                {group.kind === 'project' && groups[index - 1]?.kind !== 'project' && (
                  <h3 className="flex justify-between px-2 pt-3 pb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <span>网页项目</span><span className="w-[39%] max-w-52 pl-1">导入到本地课程</span>
                  </h3>
                )}
                <div className="flex items-center rounded-xl hover:bg-[var(--bg-hover)] px-2 gap-2">
                  <input type="checkbox" className="accent-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                    aria-label={'选择整组 ' + group.title} disabled={busy || !ids.length}
                    checked={!!ids.length && count === ids.length}
                    ref={(node) => { if (node) node.indeterminate = count > 0 && count < ids.length; }}
                    onChange={() => toggle(ids)} />
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 py-2.5 pl-1 text-left cursor-pointer disabled:cursor-default"
                    aria-expanded={expanded} disabled={matches || ids.includes(running)}
                    onClick={() => setFolded((old) => ({ ...old, [group.key]: expanded }))}>
                    <Icon size={15} className="shrink-0 text-[var(--text-secondary)]" />
                    <span className="truncate font-medium" title={group.title}>{group.title}</span>
                    <span className="flex-1" />
                    {failed > 0 && <span className="text-xs text-red-400">{failed} 条失败</span>}
                    <span className={count ? 'text-xs text-[var(--accent-line)]' : 'text-xs text-[var(--text-muted)]'}>
                      {ids.length ? (count ? count + ' / ' : '') + ids.length : group.empty ? '暂无对话' : '未加载'}
                    </span>
                    <ChevronDown size={14} className={'shrink-0 text-[var(--text-muted)] ' + (expanded ? '' : '-rotate-90')} />
                  </button>
                  {plan && ids.length > 0 && coursePicker(plan, group.items.some((i) => !i.threadId || unfiledIds.has(i.threadId)))}
                </div>
                {expanded && (!ids.length
                  ? <p className="py-2 pl-14 text-xs text-[var(--text-muted)]">
                      {group.empty ? '这个项目中还没有对话。' : '请在 ChatGPT 网页展开该项目后刷新列表。'}
                    </p>
                  : group.items.map((item) => renderItem(item, group.kind === 'pinned')))}
              </section>
            );
          })}
        </div>
        <footer className="border-t border-[var(--border-subtle)] p-4 space-y-3">
          {!!courses.length && items.some(item => !item.projectId && (!item.threadId || unfiledIds.has(item.threadId))) &&
            <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
              {chatgpt ? '无项目的对话导入到' : '导入到本地课程'}
              <select aria-label="导入到本地课程" disabled={busy} value={destination ? 'course:' + destination : ''}
                onChange={e => { setDestination(e.target.value.slice(7)); setFileUnfiled(false); }}
                className="w-[39%] max-w-52 truncate rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] px-2 py-1.5 cursor-pointer">
                <option value="">未归档</option>{courseOptions}
              </select>
            </label>}
          <p className="text-xs text-[var(--text-secondary)]">
            {chatgpt ? loading && groups.length ? '正在读取网页分组…' : incomplete ? '部分分组可能未加载，请在 ChatGPT 展开项目后刷新。'
              : '复用已打开的 ChatGPT 标签页。切换对话时会丢弃未发送的草稿和附件。'
              : '显示网页侧栏已加载的对话和已打开的标签页。找不到时，请打开原对话后刷新。'}
          </p>
          {movable > 0 && <label className="flex items-center gap-2 cursor-pointer text-xs">
            <input type="checkbox" checked={fileUnfiled} disabled={busy} className="accent-[var(--text-primary)]"
              onChange={(event) => setFileUnfiled(event.currentTarget.checked)} />
            将已选的 {movable} 条未归档对话也移入对应课程
          </label>}
          <div className="flex items-center gap-3">
            <button type="button" className={iconButton} disabled={busy || !visible.length} onClick={() => toggle(visible)}>{all ? '取消全选' : '全选'}</button>
            <span className="flex-1 text-[var(--text-secondary)]" role="status">{selected.length > 0 && `已选 ${selected.length} 条`}</span>
            <button type="button" onClick={() => start(selected, fileUnfiled)} disabled={busy || !selected.length}
              className="px-4 py-2 rounded-xl font-medium bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer">
              {running ? '处理中…' : selected.length && syncOnly ? fileUnfiled && movable ? '同步并归档' : '同步所选' : '导入所选'}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
