import { usePreferences } from '../preferences';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Terminal,
  Columns2,
  Eye,
  EyeOff,
  History,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  AIProviderId,
  ConversationThread,
  CourseNode,
  MessageNode,
  PROVIDER_META,
} from '../types/study';
import { ProviderGlyph } from './Icons';
import { MessageBody } from './InlineFigure';
import { MathMarkdown } from './MathMarkdown';
import { QuestionContent } from './QuestionContent';
import { BoundModelSelector, ModelPickerBundle, WebProviderId } from './ModelSelector';
import { CopyButton, SendButton } from './ui';
import type { CourseMaterial } from '../../../../shared/bridge';
import { AgentButton, CoursePicker, MaterialPicker, ModePicker, SelectedMaterials, currentMaterials } from './ComposerControls';
import { LocalAgent, type AgentTarget } from './LocalAgent';
import { VisualWidgetCard } from './VisualWidgets';

interface DualArenaComparison {
  prompt: string;
  attachmentNames?: string[];
  chatgptReply: string;
  geminiReply: string;
  chatgptModel?: string;
  geminiModel?: string;
}

interface ConversationViewProps {
  courses: CourseNode[];
  materials: CourseMaterial[];
  onMove: (parentId: string | null) => Promise<boolean>;
  stream?: import('../api').Stream;
  modelPicker: ModelPickerBundle;
  onRecapture: (messageId: string) => Promise<{ staticCards: number } | undefined>;
  onCompare: (
    content: string,
    models?: { chatgptModel?: string; geminiModel?: string; chatgptThinkingLevel?: string; geminiThinkingLevel?: string; materialIds?: string[] }
  ) => Promise<DualArenaComparison | undefined>;
  failedDraft?: string;
  thread: ConversationThread;
  pinnedWidgetId: string | null;
  onTogglePinWidget: (widgetId: string, messageId: string) => void;
  onSaveMessageEdit: (messageId: string, newContent: string) => Promise<unknown>;
  onResetMessageEdit: (messageId: string) => void;
  onToggleMessageContext: (messageId: string) => void;
  onSetMessagesContext: (messageIds: string[], includedInContext: boolean) => Promise<unknown>;
  onOpenSideChatWithQuote: (messageId: string | null, selectedText: string, initialPrompt?: string) => Promise<unknown> | undefined;
  onTerminalQuote?: (messageId: string, selection: string) => void;
  onSideDraft: (messageId: string | null, selection: string, text: string) => void;
  onSendMessage: (params: { content: string; provider: AIProviderId; model?: string; thinkingLevel?: string; materialIds?: string[] }) => Promise<unknown>;
  onAdoptArenaReply: (params: { prompt: string; chosenContent: string; provider: AIProviderId; model?: string; attachmentNames?: string[] }) => Promise<unknown>;
}

const ACTION_BTN = 'inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer';

function Notes({ message }: { message: MessageNode }) {
  if (!message.annotations?.length) return null;
  return (
    <details className="max-w-full text-xs text-[var(--text-secondary)]">
      <summary className="cursor-pointer py-1">批注 · {message.annotations.length}</summary>
      {message.annotations.map((a) => (
        <div key={a.id} className="my-2 border-l-2 border-[var(--accent-line)] pl-3 text-sm">
          <p className="text-xs text-[var(--text-muted)] truncate" title={a.anchorText}>{a.anchorText}</p>
          <MathMarkdown content={a.note}/>
        </div>
      ))}
    </details>
  );
}

function InlineEditBox({
  value,
  onChange,
  onCancel,
  onSave,
  onReset,
  isAssistant,
}: {
  value: string;
  onChange: (v: string) => void;
  onCancel: () => void;
  onSave: () => void;
  onReset?: () => void;
  isAssistant: boolean;
}) {
  return (
    <div className={isAssistant ? 'rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 space-y-3' : 'w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-composer)] p-3.5 space-y-2.5'}>
      {isAssistant && (
        <div className="flex items-center justify-between text-[12.5px] text-[var(--text-muted)]">
          <span>直接编辑回答正文与 LaTeX 公式（保存后后续追问自动以修订稿为准）</span>
          {onReset && (
            <button type="button" onClick={onReset} className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
              <RotateCcw className="w-3 h-3" />
              还原原文
            </button>
          )}
        </div>
      )}
      <textarea
        rows={isAssistant ? 11 : 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={
          isAssistant
            ? 'w-full rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 text-[14px] leading-relaxed font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)] resize-y'
            : 'w-full bg-transparent text-[15px] text-[var(--text-primary)] focus:outline-none resize-y'
        }
      />
      <div className="flex justify-end gap-2 text-[12.5px]">
        <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
          取消
        </button>
        <button type="button" onClick={onSave} className="px-3.5 py-1.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] font-medium cursor-pointer">
          {isAssistant ? '保存修订' : '保存修改'}
        </button>
      </div>
    </div>
  );
}

export function ConversationView({
  thread,
  courses,
  materials,
  onMove,
  stream,
  modelPicker,
  onCompare,
  onRecapture,
  failedDraft,
  pinnedWidgetId,
  onTogglePinWidget,
  onSaveMessageEdit,
  onResetMessageEdit,
  onToggleMessageContext,
  onSetMessagesContext,
  onOpenSideChatWithQuote,
  onTerminalQuote,
  onSideDraft,
  onSendMessage,
  onAdoptArenaReply,
}: ConversationViewProps) {
  const { prefs, isSendKey } = usePreferences();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshed, setRefreshed] = useState<{ id: string; text: string }>();
  useEffect(() => {
    if (!refreshed) return;
    const timer = window.setTimeout(() => setRefreshed(undefined), 4000);
    return () => window.clearTimeout(timer);
  }, [refreshed]);
  const [agent, setAgent] = useState<AgentTarget | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const closeAgent = React.useCallback(() => {
    setAgent(null);
    requestAnimationFrame(() => composer.current?.focus());
  }, []);
  function openAgent(mode: AgentTarget['mode'], message?: MessageNode, selection?: string) {
    window.getSelection()?.removeAllRanges();
    setSelectionMenu(null);
    setEditingMsgId(null);
    if (message) setViewingRawIds((prev) => ({ ...prev, [message.id]: false }));
    setAgent({ message, selection, mode });
  }

  const [composerText, setComposerText] = useState('');
  const course = courses.find((c) => c.id === thread.courseId);
  const [picked, setPicked] = useState<CourseMaterial[]>([]);
  const selected = currentMaterials(picked, course, materials);
  const isSide = /^\/side(?: |$)/.test(composerText.trim());
  const prevProvider = [...thread.messages].reverse().find((m) => m.role === 'assistant')?.provider;
  const [chosenProvider, setTargetProvider] = useState<WebProviderId | 'dual'>();
  const targetProvider = chosenProvider ?? (prevProvider && prevProvider !== 'merged' ? prevProvider : prefs.defaultProvider);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [viewingRawIds, setViewingRawIds] = useState<Record<string, boolean>>({});
  const [expandedExcluded, setExpandedExcluded] = useState<Record<string, boolean>>({});
  const [expandedSideGroups, setExpandedSideGroups] = useState<Record<string, boolean>>({});
  const [selectionMenu, setSelectionMenu] = useState<{ messageId: string; selectedText: string; x: number; y: number } | null>(null);
  const [arenaCompare, setArenaCompare] = useState<DualArenaComparison | null>(null);
  const [sending, setSending] = useState(false);
  const busy = sending || !!stream;
  const canSend = !!composerText.trim() && !busy && !(isSide && selected.length);
  useEffect(() => { setPicked([]); }, [thread.courseId]);
  useEffect(() => { setPicked((prev) => prev.filter((f) => !f.folderId || f.folderId === course?.folder?.id)); }, [course?.folder?.id]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditingMsgId(null);
    setSelectionMenu(null);
    setArenaCompare(null);
  }, [thread.id]);

  useEffect(() => {
    const clear = () => setSelectionMenu(null);
    document.addEventListener('mousedown', clear);
    return () => document.removeEventListener('mousedown', clear);
  }, []);

  useEffect(() => { if (failedDraft) setComposerText(failedDraft); }, [failedDraft]);
  useEffect(() => { if (stream && prefs.autoScroll) scrollEndRef.current?.scrollIntoView(); }, [stream, prefs.autoScroll]);

  const handleMouseUpInMessage = (messageId: string, element: HTMLElement) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !element.contains(sel.anchorNode) || !element.contains(sel.focusNode)) return;
    const text = sel.toString().trim();
    if (!text || text.length > 16000) return;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setSelectionMenu({ messageId, selectedText: text, x: Math.min(window.innerWidth - 225, Math.max(225, rect.left + rect.width / 2)), y: Math.max(92, rect.top - 10) });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!canSend) return;
    const materialIds = selected.map((file) => file.id);
    setComposerText('');

    if (isSide) {
      const sideQ = trimmed.slice(5).trim();
      const ok = await onOpenSideChatWithQuote(null, '', sideQ || undefined);
      if (sideQ && !ok) setComposerText((v) => v || trimmed);
      return;
    }

    setSending(true);
    if (targetProvider === 'dual') {
      const result = await onCompare(trimmed, {
        materialIds,
        chatgptModel: modelPicker.selectedModels['chatgpt-web'],
        geminiModel: modelPicker.selectedModels['gemini-web'],
        chatgptThinkingLevel: modelPicker.selectedThinkingLevels['chatgpt-web'],
        geminiThinkingLevel: modelPicker.selectedThinkingLevels['gemini-web'],
      });
      if (result) {
        setArenaCompare(result);
        setPicked([]);
      } else setComposerText((t) => t || trimmed);
    } else if (
      !(await onSendMessage({
        content: trimmed,
        materialIds,
        provider: targetProvider,
        model: modelPicker.selectedModels[targetProvider],
        thinkingLevel: modelPicker.selectedThinkingLevels[targetProvider],
      }))
    ) {
      setComposerText((t) => t || trimmed);
    } else {
      setPicked([]);
    }
    setSending(false);
    requestAnimationFrame(() => scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
  };

  const startEditing = (msg: MessageNode) => {
    setAgent(null);
    setEditingMsgId(msg.id);
    setEditDraft(msg.editedContent ?? msg.rawContent);
  };

  const lastMainMessage = useMemo(
    () => [...thread.messages].reverse().find((m) => !m.fromSideChat),
    [thread.messages]
  );

  const latest = [...thread.messages].reverse().find((item) => item.includedInContext && !item.fromSideChat);
  const selectedMessage = thread.messages.find((item) => item.id === selectionMenu?.messageId);
  const timelineEntries = useMemo(() => {
    type Entry = { kind: 'message'; msg: MessageNode } | { kind: 'side-group'; key: string; messages: MessageNode[] };
    const entries: Entry[] = [];
    for (const msg of thread.messages) {
      if (msg.fromSideChat && !msg.includedInContext) {
        const prev = entries.at(-1);
        const prevG = prev?.kind === 'side-group' ? prev.messages[0].sideGroupId : undefined;
        if (prev?.kind === 'side-group' && ((msg.sideGroupId && prevG === msg.sideGroupId) || (!msg.sideGroupId && !prevG))) {
          prev.messages.push(msg);
        } else {
          entries.push({ kind: 'side-group', key: `side-grp-${msg.sideGroupId ?? msg.id}-${msg.id}`, messages: [msg] });
        }
      } else {
        entries.push({ kind: 'message', msg });
      }
    }
    return entries;
  }, [thread.messages]);

  return (
    <div className="h-full flex flex-col relative bg-[var(--bg-canvas)]">
      {selectionMenu && selectedMessage && (
        <div
          style={{ left: `${selectionMenu.x}px`, top: `${selectionMenu.y}px` }}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          className="fixed -translate-x-1/2 -translate-y-full z-50 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-[#222225] text-zinc-100 border border-white/15 shadow-2xl text-[12.5px]"
        >
          <button type="button" className={ACTION_BTN} onClick={() => openAgent('ask', selectedMessage, selectionMenu.selectedText)}>
            <Bot size={15} className="text-teal-400"/>问 Agent
          </button>
          <button type="button" className={ACTION_BTN} onClick={() => openAgent('edit', selectedMessage, selectionMenu.selectedText)}>
            <Pencil size={13}/>改写
          </button>
          {onTerminalQuote && <button type="button" className={ACTION_BTN} title="引用到 Pi 终端" onClick={() => {
            onTerminalQuote(selectedMessage.id, selectionMenu.selectedText);
            setSelectionMenu(null);
            window.getSelection()?.removeAllRanges();
          }}><Terminal size={14}/></button>}
          <button
            type="button"
            onClick={() => {
              onOpenSideChatWithQuote(selectionMenu.messageId, selectionMenu.selectedText);
              window.getSelection()?.removeAllRanges();
              setSelectionMenu(null);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-teal-400" />
            Side chat
          </button>
          <div className="w-px h-3.5 bg-white/15" />
          <button
            type="button"
            onClick={() => {
              onSendMessage({
                content: `请对上文中的「${selectionMenu.selectedText}」做严谨数学核验并补充适用条件。`,
                provider: 'gemini-web',
                model: modelPicker.selectedModels['gemini-web'],
                thinkingLevel: modelPicker.selectedThinkingLevels['gemini-web'],
              });
              window.getSelection()?.removeAllRanges();
              setSelectionMenu(null);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
            Gemini 核验
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 pt-6 pb-2">
        <div className="max-w-[var(--chat-width)] mx-auto space-y-7">
          {timelineEntries.map((entry) => {
            if (entry.kind === 'side-group') {
              const expanded = !!expandedSideGroups[entry.key];
              const groupMsgs = entry.messages;
              const rounds = Math.max(1, groupMsgs.filter((m) => m.role === 'user').length);
              const preview = (groupMsgs.find((m) => m.role === 'user')?.rawContent ?? groupMsgs[0]?.rawContent ?? '')
                .replace(/^>\s*「[^」]*」\s*/m, '')
                .replace(/\s+/g, ' ')
                .trim();

              if (!expanded) {
                return (
                  <div key={entry.key} className="px-3.5 py-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-hover)]/40 flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">
                        Side chat 旁路记录 ({rounds} 轮 · 未纳入上下文)：{preview.slice(0, 48)}{preview.length > 48 ? '...' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" onClick={() => setExpandedSideGroups((p) => ({ ...p, [entry.key]: true }))} className="hover:text-[var(--text-primary)] cursor-pointer">查看</button>
                      <span>·</span>
                      <button type="button" onClick={() => onSetMessagesContext(groupMsgs.map((m) => m.id), true)} className="text-teal-400 hover:underline cursor-pointer">纳入上下文</button>
                    </div>
                  </div>
                );
              }

              return (
                <div key={entry.key} className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/65 overflow-hidden">
                  <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-2 min-w-0 truncate">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
                      Side chat 旁路记录（{rounds} 轮 · 未纳入主线上下文）
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <button type="button" onClick={() => onSetMessagesContext(groupMsgs.map((m) => m.id), true)} className="text-teal-400 hover:underline cursor-pointer">全部纳入上下文</button>
                      <span>·</span>
                      <button type="button" onClick={() => setExpandedSideGroups((p) => ({ ...p, [entry.key]: false }))} className="hover:text-[var(--text-primary)] cursor-pointer">折叠</button>
                    </div>
                  </div>
                  <div className="p-4 space-y-5">
                    {groupMsgs.map((sm) => {
                      const smText = sm.editedContent ?? sm.rawContent;
                      if (sm.role === 'user') {
                        return (
                          <div key={sm.id} className="flex justify-end">
                            <div className="max-w-[85%] px-3.5 py-2 rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[length:var(--chat-font)] leading-relaxed text-[var(--text-primary)]">
                              <MathMarkdown content={smText} />
                            </div>
                          </div>
                        );
                      }
                      const p = sm.provider ?? 'chatgpt-web';
                      return (
                        <div key={sm.id} className="group space-y-2">
                          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                              <ProviderGlyph provider={p} className="w-3.5 h-3.5" />
                              {PROVIDER_META[p].label}
                              {sm.model && <span className="text-[11.5px] font-normal text-[var(--text-muted)]">· {sm.model}</span>}
                            </span>
                            <div className="flex items-center gap-2 opacity-70 group-hover:opacity-100 transition-opacity">
                              <button type="button" onClick={() => onToggleMessageContext(sm.id)} className="inline-flex items-center gap-1 hover:text-teal-400 cursor-pointer">
                                <Eye className="w-3 h-3" />纳入上下文
                              </button>
                              <CopyButton text={smText} iconClass="w-3 h-3" className="hover:text-[var(--text-primary)]" />
                            </div>
                          </div>
                          <div className="text-[14.5px]">
                            <MessageBody figureSetId={sm.figureSetId} content={smText} annotations={sm.annotations} onSelectAnnotation={(ann) => onOpenSideChatWithQuote(sm.id, ann.anchorText)} />
                            {sm.visualWidget && <VisualWidgetCard widget={sm.visualWidget} isPinned={pinnedWidgetId === sm.visualWidget.id} onTogglePin={() => onTogglePinWidget(sm.visualWidget!.id, sm.id)} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const msg = entry.msg;
            const effectiveText = viewingRawIds[msg.id] || msg.editedContent === null ? msg.rawContent : msg.editedContent;
            const isEdited = msg.editedContent !== null;
            const isEditing = editingMsgId === msg.id;

            if (!msg.includedInContext && !expandedExcluded[msg.id]) {
              return (
                <div key={msg.id} className="px-3.5 py-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-hover)]/40 flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <EyeOff className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate">已移出后续上下文 ({msg.role === 'user' ? '提问' : '回复'})：{effectiveText.slice(0, 44)}...</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => setExpandedExcluded((p) => ({ ...p, [msg.id]: true }))} className="hover:text-[var(--text-primary)] cursor-pointer">查看</button>
                    <span>·</span>
                    <button type="button" onClick={() => onToggleMessageContext(msg.id)} className="text-teal-400 hover:underline cursor-pointer">恢复纳入</button>
                  </div>
                </div>
              );
            }

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className={`flex flex-col items-end group ${!msg.includedInContext ? 'opacity-55' : ''}`}>
                  {isEditing ? (
                    <InlineEditBox
                      isAssistant={false}
                      value={editDraft}
                      onChange={setEditDraft}
                      onCancel={() => setEditingMsgId(null)}
                      onSave={async () => { if (await onSaveMessageEdit(msg.id, editDraft)) setEditingMsgId(null); }}
                    />
                  ) : (
                    <>
                      <div className="max-w-[82%] px-4 py-2.5 rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[length:var(--chat-font)] leading-[1.65] text-[var(--text-primary)]">
                        {msg.attachmentNames?.length && <div className="text-xs text-[var(--text-secondary)] break-all mb-1">附件 · {msg.attachmentNames.join('、')}</div>}
                        <div onMouseUp={(e) => handleMouseUpInMessage(msg.id, e.currentTarget)}><QuestionContent text={effectiveText} /></div>
                      </div>
                      <Notes message={msg} />
                      <div className="w-full" id={'agent-preview-' + msg.id} />
                      <div className="mt-1 px-1 flex items-center gap-2.5 opacity-0 group-hover:opacity-100 transition-opacity text-[12px] text-[var(--text-muted)]">
                        <button type="button" className={ACTION_BTN} onClick={() => openAgent('edit', msg)}><Bot size={14}/>改写</button>
                        {isEdited && <button type="button" className={ACTION_BTN} onClick={() => onResetMessageEdit(msg.id)}>还原原文</button>}
                        <button type="button" onClick={() => startEditing(msg)} className="hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer">
                          <Pencil className="w-3 h-3" />修改
                        </button>
                        <button type="button" onClick={() => onToggleMessageContext(msg.id)} className="hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer">
                          {msg.includedInContext ? <><EyeOff className="w-3 h-3" />移出上下文</> : <><Eye className="w-3 h-3" />恢复上下文</>}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            }

            const provider = msg.provider ?? 'chatgpt-web';
            return (
              <article
                key={msg.id}
                className={`group space-y-2.5 ${!msg.includedInContext ? 'opacity-60 pl-3 border-l-2 border-dashed border-[var(--border-strong)]' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <ProviderGlyph provider={provider} className="w-3.5 h-3.5" />
                    {PROVIDER_META[provider].label}
                    {msg.model && <span className="text-[12px] font-normal text-[var(--text-muted)]">· {msg.model}</span>}
                  </span>
                  {msg.fromSideChat && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/[0.04] text-[var(--text-muted)] border border-[var(--border-subtle)] text-[11px]">
                      <MessageSquare className="w-3 h-3" />来自 Side chat
                    </span>
                  )}
                  {isEdited && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.05] text-[var(--text-secondary)] border border-[var(--border-subtle)] text-[11.5px]">
                      <History className="w-3 h-3" />
                      {viewingRawIds[msg.id] ? '原始回复' : '已修订'}
                      <button type="button" onClick={() => setViewingRawIds((p) => ({ ...p, [msg.id]: !p[msg.id] }))} className="underline underline-offset-2 ml-0.5 cursor-pointer">
                        {viewingRawIds[msg.id] ? '切回定稿' : '对比原文'}
                      </button>
                    </span>
                  )}
                  {!msg.includedInContext && (
                    <button type="button" onClick={() => setExpandedExcluded((p) => ({ ...p, [msg.id]: false }))} className="text-[11.5px] underline cursor-pointer">
                      折叠
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <InlineEditBox
                    isAssistant
                    value={editDraft}
                    onChange={setEditDraft}
                    onCancel={() => setEditingMsgId(null)}
                    onReset={isEdited ? () => { onResetMessageEdit(msg.id); setEditingMsgId(null); } : undefined}
                    onSave={async () => {
                      if (!(await onSaveMessageEdit(msg.id, editDraft))) return;
                      setViewingRawIds((p) => ({ ...p, [msg.id]: false }));
                      setEditingMsgId(null);
                    }}
                  />
                ) : (
                  <div>
                    <div onMouseUp={(e) => { if (!viewingRawIds[msg.id]) handleMouseUpInMessage(msg.id, e.currentTarget); }}>
                      <MessageBody figureSetId={msg.figureSetId} content={effectiveText} annotations={msg.annotations} onSelectAnnotation={(ann) => onOpenSideChatWithQuote(msg.id, ann.anchorText)} />
                    </div>
                    <Notes message={msg} />
                    <div id={'agent-preview-' + msg.id} />
                    {msg.visualWidget && <VisualWidgetCard widget={msg.visualWidget} isPinned={pinnedWidgetId === msg.visualWidget.id} onTogglePin={() => onTogglePinWidget(msg.visualWidget!.id, msg.id)} />}
                  </div>
                )}

                {!isEditing && (
                  <div className="pt-1 flex flex-wrap items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity text-[12.5px] text-[var(--text-muted)]">
                    <button type="button" onClick={() => startEditing(msg)} className={ACTION_BTN}>
                      <Pencil className="w-3.5 h-3.5" />编辑
                    </button>
                    <button type="button" onClick={() => openAgent('edit', msg)} className={ACTION_BTN}>
                      <Bot size={15}/>改写
                    </button>
                    <button type="button" onClick={() => onToggleMessageContext(msg.id)} className={ACTION_BTN}>
                      {msg.includedInContext ? <><EyeOff className="w-3.5 h-3.5" />移出上下文</> : <><Eye className="w-3.5 h-3.5" />恢复上下文</>}
                    </button>
                    {msg.provider === 'chatgpt-web' && msg === lastMainMessage && !isEdited && !!thread.hasChatGPTSession && (
                      <button
                        type="button"
                        title="读取 ChatGPT 原对话中的最新回复，不发送消息"
                        disabled={refreshing || !!stream || sending}
                        onClick={async () => {
                          setRefreshing(true);
                          setRefreshed(undefined);
                          try {
                            const result = await onRecapture(msg.id);
                            if (result) setRefreshed({ id: msg.id, text: result.staticCards ? '已同步，部分卡片为静态' : '已同步' });
                          } finally {
                            setRefreshing(false);
                          }
                        }}
                        className={`${ACTION_BTN} disabled:opacity-50`}
                      >
                        <RefreshCw className={'w-3.5 h-3.5 ' + (refreshing ? 'animate-spin' : '')} />
                        {refreshing ? '正在读取网页…' : refreshed?.id === msg.id ? refreshed.text : '同步原文'}
                      </button>
                    )}
                    <CopyButton text={msg.editedContent ?? msg.rawContent} className={ACTION_BTN} />
                  </div>
                )}
              </article>
            );
          })}

          {arenaCompare && (
            <div className="space-y-4 pt-2">
              <div className="flex justify-end">
                <div className="max-w-[82%] px-4 py-2.5 rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[length:var(--chat-font)] text-[var(--text-primary)]">
                  {arenaCompare.attachmentNames?.length && <div className="text-xs text-[var(--text-secondary)] break-all mb-1">附件 · {arenaCompare.attachmentNames.join('、')}</div>}
                  {arenaCompare.prompt}
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12.5px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <Columns2 className="w-3.5 h-3.5" />双端并排对照 · 择优写入当前对话上下文
                  </span>
                  <button type="button" onClick={() => setArenaCompare(null)} className="hover:text-[var(--text-primary)] cursor-pointer">放弃</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {([
                    { provider: 'chatgpt-web' as const, reply: arenaCompare.chatgptReply, model: arenaCompare.chatgptModel },
                    { provider: 'gemini-web' as const, reply: arenaCompare.geminiReply, model: arenaCompare.geminiModel },
                  ]).map((side) => (
                    <div key={side.provider} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                          <ProviderGlyph provider={side.provider} />
                          {PROVIDER_META[side.provider].label}
                          {side.model && <span className="text-[11.5px] font-normal text-[var(--text-muted)]">· {side.model}</span>}
                        </div>
                        <MathMarkdown content={side.reply} />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await onAdoptArenaReply({ prompt: arenaCompare.prompt, attachmentNames: arenaCompare.attachmentNames, chosenContent: side.reply, provider: side.provider, model: side.model })) setArenaCompare(null);
                        }}
                        className="w-full py-1.5 rounded-lg bg-[var(--bg-hover)] hover:bg-[var(--bg-active)] text-[12.5px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        采纳 {PROVIDER_META[side.provider].shortLabel} 版本
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (await onAdoptArenaReply({ prompt: arenaCompare.prompt, attachmentNames: arenaCompare.attachmentNames, chosenContent: `${arenaCompare.chatgptReply}\n\n${arenaCompare.geminiReply}`, provider: 'merged' })) setArenaCompare(null);
                  }}
                  className="w-full py-2 rounded-xl bg-[var(--text-primary)] text-[var(--bg-canvas)] text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
                >
                  合并两家回答写入主线
                </button>
              </div>
            </div>
          )}

          {stream && (
            <div className="space-y-4" aria-live="polite">
              <div className="text-right whitespace-pre-wrap">{stream.prompt}</div>
              <MathMarkdown content={stream.text || (stream.submitted ? '正在等待网页回复…' : '正在提交到网页…')} />
            </div>
          )}
          {sending && targetProvider === 'dual' && <div>正在等待两端回复…</div>}
          <div ref={scrollEndRef} />
        </div>
      </div>

      <div className="shrink-0 pt-2 pb-4 px-5 sm:px-8">
        <div className="max-w-[var(--chat-width)] mx-auto">
          {agent ? (
            <LocalAgent key={JSON.stringify([agent.message?.id, agent.mode, agent.selection])} target={agent} files={materials}
              course={course} initialFiles={selected} threadId={thread.id}
              onClose={closeAgent} onSideDraft={onSideDraft}/>
          ) : (
          <form onSubmit={handleSend} className="rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] shadow-xl transition-colors">
            {thread.syncStrategy !== 'clean' && thread.messages.length > 0 && (
              <div className="px-4 py-1.5 rounded-t-3xl bg-white/[0.025] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                <span>{thread.syncStrategy === 'implicit_patch' ? '下次提问将同步上一条回复的修订' : '下次提问将使用当前保留的上下文新建网页会话'}</span>
                <span className="font-mono-code text-[11.5px] opacity-80 shrink-0">{thread.remoteSessionLabel ?? '网页桥接'}</span>
              </div>
            )}
            <div className="@container relative p-3">
              <SelectedMaterials
                files={selected}
                onRemove={(id) => setPicked(selected.filter((file) => file.id !== id))}
                recipient={isSide ? null : targetProvider === 'dual' ? 'ChatGPT 和 Gemini' : PROVIDER_META[targetProvider].shortLabel}
                busy={busy}
              />
              <textarea
                rows={1}
                ref={composer}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => { if (isSendKey(e)) { e.preventDefault(); handleSend(e); } }}
                placeholder="发送消息（输入 /side 可直接开启临时旁路 Side chat）..."
                className="w-full max-h-36 resize-none bg-transparent px-2 py-1 text-[length:var(--chat-font)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <div className="pt-2 flex flex-wrap items-center gap-1">
                <div className="group flex items-center gap-0.5" data-dual={targetProvider === 'dual' ? '' : undefined}>
                  <CoursePicker courses={courses} parentId={thread.parentId} onMove={onMove} />
                  <MaterialPicker
                    key={thread.courseId ?? 'unfiled'}
                    course={course}
                    files={materials}
                    selected={selected}
                    onSelect={setPicked}
                    busy={busy}
                  />
                  <AgentButton onClick={() => openAgent('ask', latest)} />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
                  <ModePicker value={targetProvider} onChange={setTargetProvider} />
                  {targetProvider === 'dual' ? (
                    <>
                      <BoundModelSelector picker={modelPicker} provider="chatgpt-web" prefix="GPT" compact align="right" />
                      <BoundModelSelector picker={modelPicker} provider="gemini-web" prefix="Gemini" compact align="right" />
                    </>
                  ) : (
                    <BoundModelSelector key={targetProvider} picker={modelPicker} provider={targetProvider} align="right" />
                  )}
                  <SendButton disabled={!canSend} />
                </div>
              </div>
            </div>
          </form>)}
        </div>
      </div>
    </div>
  );
}
