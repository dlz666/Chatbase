import { usePreferences } from '../preferences';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookmarkPlus, Bot, Check, ChevronDown, CornerDownLeft, MessageSquarePlus, Pencil, Plus, RotateCcw, Square, X } from 'lucide-react';
import { diffChars } from 'diff';
import type { AgentModels, AgentResult, AgentTurn } from '../../../../shared/pi';
import type { CourseMaterial } from '../../../../shared/bridge';
import type { CourseNode, MessageNode } from '../types/study';
import { api } from '../api';
import { MaterialPicker, SelectedMaterials, currentMaterials } from './ComposerControls';
import { MathMarkdown } from './MathMarkdown';
import { CopyButton, SendButton } from './ui';

export interface AgentTarget {
  message?: MessageNode;
  selection?: string;
  mode: 'ask' | 'edit';
}

interface Props {
  threadId: string;
  target: AgentTarget;
  files: CourseMaterial[];
  initialFiles: CourseMaterial[];
  course?: CourseNode;
  onClose: () => void;
  onSideDraft: (id: string | null, selection: string, draft: string) => void;
}

const action = 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer disabled:cursor-default';
const primary = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium text-[var(--bg-canvas)] bg-[var(--text-primary)] cursor-pointer disabled:opacity-50';
const describe = (e: unknown) => e instanceof Error ? e.message : '操作失败';
const settingsKey = 'chatbase-agent-model';

function Changes({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffChars(before, after, { timeout: 100, maxEditLength: 3000 }) ??
    [{ value: before, removed: true, added: false }, { value: after, removed: false, added: true }], [before, after]);
  return (
    <div className="whitespace-pre-wrap text-[14px] leading-7 break-words max-h-[34vh] overflow-y-auto">
      {parts.map((part, i) => part.removed
        ? <del className="bg-red-500/15 decoration-red-500/70" key={i}>{part.value}</del>
        : part.added ? <ins className="bg-teal-500/20 decoration-teal-500/80 underline-offset-4" key={i}>{part.value}</ins>
        : <span key={i}>{part.value}</span>)}
    </div>
  );
}

export function LocalAgent({ threadId, target, files, initialFiles, course, onClose, onSideDraft }: Props) {
  const { message, selection } = target;
  const source = message?.editedContent ?? message?.rawContent;
  const input = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const { isSendKey } = usePreferences();
  const [mode, setMode] = useState(target.mode);
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [models, setModels] = useState<AgentModels>();
  const [model, setModel] = useState(() => localStorage.getItem(settingsKey) || '');
  const [thinking, setThinking] = useState(() => localStorage.getItem('chatbase-agent-level') || 'low');
  const [selected, setSelected] = useState(initialFiles);
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [change, setChange] = useState<{ after: string; instruction?: string; replacement: string }>();
  const [reload, setReload] = useState(0);
  const attached = currentMaterials(selected, course, files);
  useEffect(() => {
    setSelected((prev) => prev.filter((file) => file.courseId === (course?.id ?? null) &&
      (!file.folderId || file.folderId === course?.folder?.id)));
  }, [course?.id, course?.folder?.id]);
  const current = model || models?.current || '';
  const answer = turns.at(-1);
  const edit = mode === 'edit';
  const locked = busy || saving;
  const ambiguous = !!selection && (!source?.includes(selection) || source.indexOf(selection) !== source.lastIndexOf(selection));
  const anchor = selection || source?.trim().split('\n').find((line) => line.trim())?.trim().slice(0, 64);
  const [annotated, setAnnotated] = useState(message?.annotations?.some((item) => item.anchorText === anchor));

  useEffect(() => {
    const controller = new AbortController();
    api<AgentModels>('agent_models', {}, controller.signal).then((result) => {
      setModels(result);
      if (!result.current && !result.available.length) setError('请在 Pi 终端运行 /login，再重新打开本地 Agent');
      if (model && !result.available.includes(model)) {
        setModel('');
        localStorage.removeItem(settingsKey);
        setQueued(false);
        setError('上次选择的模型已不可用，请确认模型后再发送');
      }
    }).catch((e) => { if (!controller.signal.aborted) { setQueued(false); setError(describe(e)); } });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented &&
          !(e.target instanceof Element && e.target.closest('dialog, .xterm, select, [aria-expanded="true"]'))) onClose();
    };
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('keydown', escape); request.current?.abort(); };
  }, [onClose]);

  useEffect(() => {
    if (change) preview.current?.scrollIntoView({ block: 'center' });
    else input.current?.focus();
  }, [change, mode]);

  useEffect(() => {
    if (queued && models) {
      setQueued(false);
      if (current) void send();
    }
  }, [queued, models]);

  async function send(question = draft.trim(), regenerate = false) {
    if (change && !regenerate) return;
    if (!question || request.current || saving || (edit && ambiguous)) return;
    if (!models && !error) { setQueued(true); return; }
    if (!current || !models) return;
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setNotice('');
    setBusy(true);
    const history = regenerate && !edit ? turns.slice(0, -1) : turns;
    try {
      const result = await api<AgentResult>('agent_request', {
        threadId, messageId: message?.id, expectedContent: source, selectedText: selection,
        mode, instruction: question, history: history.slice(-4).map((t) => ({ ...t, answer: t.answer.slice(0, 32000) })),
        model: current, thinking, materialIds: attached.map((f) => f.id),
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (edit && source !== undefined) {
        const replacement = result.text.trim() === '<DELETE/>' ? '' : result.text;
        const after = selection ? source.replace(selection, () => replacement) : replacement;
        if (after === source) throw Error('原文没有变化，请换个修改要求');
        if (!after.trim()) throw Error('无法清空整条消息，请保留正文');
        setChange({ after, instruction: question, replacement });
      } else {
        setTurns([...history, { question, answer: result.text }]);
      }
      if (!regenerate) setDraft('');
    } catch (e) {
      if (!controller.signal.aborted) setError(describe(e));
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  async function save(note?: string) {
    if (!message || locked) return;
    setSaving(true);
    setError('');
    try {
      const base = { threadId, messageId: message.id, expectedContent: source };
      if (note) {
        await api('upsert_inline_annotation', { ...base, anchorText: anchor, note });
        setAnnotated(true);
        setNotice('已记为批注');
      } else if (change) {
        await api('update_message_content', { ...base, editedContent: change.after });
        onClose();
      }
    } catch (e) { setError(describe(e)); }
    finally { setSaving(false); }
  }

  const host = message && document.getElementById('agent-preview-' + message.id);
  const diff = change && source !== undefined && (
    <div ref={preview} className="w-full my-2 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-strong)] p-4 space-y-3">
      <div className="flex gap-2 items-center text-xs text-[var(--text-secondary)]">
        <Pencil size={14} className="text-[var(--accent-line)]"/>{change.instruction ? (selection ? '选区修订预览' : '整条修订预览') : '追加到正文末尾'}
        <span className="ml-auto">删除线为原文，下划线为新增</span>
      </div>
      <Changes before={change.instruction ? selection || source : ''} after={change.replacement} />
      <div className="flex flex-wrap gap-1 justify-end text-[12px] text-[var(--text-secondary)]">
        <button type="button" disabled={locked} className={action} onClick={() => { setDraft(change.instruction || ''); setChange(undefined); }}>放弃</button>
        {change.instruction && <button type="button" disabled={locked} className={action} onClick={() => send(change.instruction, true)}>
          <RotateCcw size={13} />重新生成</button>}
        <button type="button" disabled={locked} className={primary} onClick={() => save()}><Check size={14} />接受修改</button>
      </div>
    </div>
  );

  return (
    <div className="space-y-2 text-[var(--text-primary)]">
      {host && diff ? createPortal(diff, host) : diff}
      {!edit && answer && !change && (
        <div className="rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-lg">
          <div className="px-4 pt-3 text-[12px] truncate text-[var(--text-muted)]" title={answer.question}>{answer.question}</div>
          <div key={turns.length} aria-live="polite" className="max-h-[min(30vh,260px)] overflow-y-auto overscroll-contain px-4 py-2 text-[14px]">
            <MathMarkdown content={answer.answer}/>
          </div>
          <div className="px-2 pb-2 flex flex-wrap items-center gap-0.5 text-[12px] text-[var(--text-secondary)]">
            <button type="button" className={action} onClick={() => input.current?.focus()}><CornerDownLeft size={13}/>继续追问</button>
            {message && anchor && <button type="button" className={action} disabled={locked || !!notice}
              onClick={() => save(answer.answer)}><BookmarkPlus size={14}/>{notice || (annotated ? '更新批注' : '记为批注')}</button>}
            {message && source && <button type="button" className={action} disabled={locked}
              onClick={() => setChange({ after: source + '\n\n' + answer.answer, replacement: answer.answer })}><Plus size={14}/>插入正文</button>}
            <button type="button" className={action} onClick={() => {
              onSideDraft(selection ? message?.id ?? null : null, selection || '',
                turns.map((t) => '问：' + t.question + '\n答：' + t.answer).join('\n\n') + '\n\n' + draft);
              onClose();
            }} title="填入旁路草稿，不立即发送"><MessageSquarePlus size={14}/>转 Side chat</button>
            <button type="button" title="重新生成回答" className={action} disabled={locked} onClick={() => send(answer.question, true)}><RotateCcw size={14}/></button>
            <CopyButton text={answer.answer} label="复制" />
          </div>
        </div>
      )}
      <form aria-label="本地 Agent 输入框" onSubmit={(e) => { e.preventDefault(); void send(); }}
        className="@container relative rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-strong)] shadow-xl p-3 space-y-2">
        <div className="px-1 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <Bot size={17} className="text-[var(--accent-line)] shrink-0"/>
          <span className="font-medium shrink-0">本地 Agent</span>
          <span className="border-l-2 border-[var(--accent-line)] pl-2 truncate" title={selection || source}>
            {selection || (source ? (message?.role === 'user' ? '提问 · ' : '回复 · ') + source.trim().split('\n')[0].slice(0, 45) : '临时问答')}
          </span>
          <button type="button" className={action + ' ml-auto'} onClick={onClose} title="退出本地 Agent (Esc)"><X size={16}/></button>
        </div>
        <SelectedMaterials files={attached} busy={locked} recipient={current || 'Pi 模型'} onRemove={(id) => setSelected(attached.filter((f) => f.id !== id))}/>
        {selected.length !== attached.length && <p className="px-2 text-xs text-[var(--text-secondary)]">已移除不在本课程的资料。</p>}
        {error && <div role="alert" className="px-2 text-xs text-red-400 break-words">{error}
          {!models && <button type="button" className={action} onClick={() => { setError(''); setReload(reload + 1); }}>重试</button>}</div>}
        {edit && ambiguous && <p className="px-2 text-xs text-[var(--text-secondary)]">选区无法唯一对应原文，请扩大选区，或从消息下方选择整条改写。</p>}
        {change ? <button type="button" className={action + ' text-xs'} onClick={() => preview.current?.scrollIntoView({ block: 'center' })}>
          {busy ? '重新生成中…' : '查看原文处的修改建议 ↑'}
        </button> : (
          <textarea autoFocus ref={input} rows={1} maxLength={12000} value={draft} readOnly={busy} onChange={(e) => { setDraft(e.target.value); setQueued(false); }}
            onKeyDown={(e) => { if (isSendKey(e)) { e.preventDefault(); void send(); } }}
            placeholder={busy ? '正在处理…' : edit ? '希望怎么改？例如，补全推导步骤' : answer ? '继续追问…' : '临时提问，不写入主对话…'}
            className="w-full field-sizing-content max-h-28 resize-none bg-transparent px-2 py-1 text-[length:var(--chat-font)] placeholder:text-[var(--text-muted)] focus:outline-none"/>
        )}
        <div className="flex flex-wrap items-center gap-1 text-[12px] text-[var(--text-secondary)]">
          <MaterialPicker files={files} selected={attached} course={course} onSelect={setSelected} busy={locked || !!change}/>
          {(['ask', 'edit'] as const).map((value) => (
            <button type="button" key={value} aria-pressed={mode === value} className={action + ' aria-pressed:bg-[var(--bg-active)] aria-pressed:text-[var(--text-primary)]'}
              disabled={locked || !!change || (value === 'edit' && !source)}
              onClick={() => { setQueued(false); setMode(value); if (models) setError(''); }}>{value === 'ask' ? '问答' : '改写'}</button>
          ))}
          <label className="ml-auto relative max-w-[40%] flex min-w-0 items-center gap-1" title={current + ' · 上下文和资料将发给此模型，云端模型会联网'}>
            <span className="truncate">{current || (models ? '请在 Pi 登录' : '读取模型…')}</span><ChevronDown size={13}/>
            <select aria-label="本地 Agent 模型" className="absolute inset-0 w-full opacity-0 cursor-pointer bg-[var(--bg-elevated)] text-[var(--text-primary)]" value={current} disabled={locked || !!change}
              onChange={(e) => { setModel(e.target.value); localStorage.setItem(settingsKey, e.target.value); }}>
              {!models?.current && <option value="">选择模型</option>}
              {Array.from(new Set([models?.current, ...(models?.available ?? [])])).filter(Boolean).map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <select aria-label="思考等级" className="rounded-lg bg-[var(--bg-composer)] p-1 cursor-pointer" value={thinking} disabled={locked || !!change}
            onChange={(e) => { setThinking(e.target.value); localStorage.setItem('chatbase-agent-level', e.target.value); }}>
            {Object.entries({ off: '关闭', minimal: '极低', low: '低', medium: '中', high: '高' }).map(([key, label]) => <option key={key} value={key}>思考 · {label}</option>)}
          </select>
          {queued && <span className="text-[var(--text-muted)]">模型就绪后发送</span>}
          {busy ? <button type="button" className={action} title="停止生成" onClick={() => request.current?.abort()}><Square size={16} fill="currentColor"/></button>
            : !change && <SendButton title="发送给本地 Agent" disabled={queued || !current || !models || !draft.trim() || (edit && ambiguous)} />}
        </div>
      </form>
    </div>
  );
}
