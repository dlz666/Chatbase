import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Columns2,
  Copy,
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
  InlineAnnotation,
  MessageNode,
  PROVIDER_META,
} from '../types/study';
import { ProviderGlyph } from './Icons';
import { MessageBody } from './InlineFigure';
import { MathMarkdown } from './MathMarkdown';
import {
  ModelSelector,
  SelectedModelsMap,
  SelectedThinkingLevelsMap,
  SyncedModelsMap,
  WebProviderId,
} from './ModelSelector';
import { VisualWidgetCard } from './VisualWidgets';

interface SelectionMenuState {
  messageId: string;
  selectedText: string;
  x: number;
  y: number;
}

interface DualArenaComparison {
  prompt: string;
  chatgptReply: string;
  geminiReply: string;
  chatgptModel?: string;
  geminiModel?: string;
}

interface ConversationViewProps {
  stream?: import('../api').Stream;
  selectedModels: SelectedModelsMap;
  selectedThinkingLevels: SelectedThinkingLevelsMap;
  syncedModels: SyncedModelsMap;
  syncingModelProvider: WebProviderId | null;
  modelSyncErrors: Partial<Record<WebProviderId, string>>;
  onSelectModel: (provider: WebProviderId, model?: string) => void;
  onSelectThinkingLevel: (provider: WebProviderId, level?: string) => void;
  onSyncModels: (provider: WebProviderId) => Promise<void>;
  onRecapture: (messageId: string) => Promise<unknown>;
  onCompare: (
    content: string,
    models?: {
      chatgptModel?: string;
      geminiModel?: string;
      chatgptThinkingLevel?: string;
      geminiThinkingLevel?: string;
    }
  ) => Promise<DualArenaComparison | undefined>;
  failedDraft?: string;
  thread: ConversationThread;
  pinnedWidgetId: string | null;
  onTogglePinWidget: (widgetId: string, messageId: string) => void;
  onSaveMessageEdit: (messageId: string, newContent: string) => Promise<unknown>;
  onResetMessageEdit: (messageId: string) => void;
  onToggleMessageContext: (messageId: string) => void;
  onSetMessagesContext: (messageIds: string[], includedInContext: boolean) => Promise<unknown>;
  onOpenSideChatWithQuote: (
    messageId: string,
    selectedText: string,
    initialPrompt?: string
  ) => Promise<unknown> | undefined;
  onSendMessage: (params: {
    content: string;
    provider: AIProviderId;
    model?: string;
    thinkingLevel?: string;
  }) => Promise<unknown>;
  onAdoptArenaReply: (params: {
    prompt: string;
    chosenContent: string;
    provider: AIProviderId;
    model?: string;
  }) => Promise<unknown>;
}

export function ConversationView({
  thread,
  stream,
  selectedModels,
  selectedThinkingLevels,
  syncedModels,
  syncingModelProvider,
  modelSyncErrors,
  onSelectModel,
  onSelectThinkingLevel,
  onSyncModels,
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
  onSendMessage,
  onAdoptArenaReply,
}: ConversationViewProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshed, setRefreshed] = useState('');
  const [composerText, setComposerText] = useState('');
  const previous = [...thread.messages].reverse().find((m) => m.role === 'assistant')?.provider;
  const [targetProvider, setTargetProvider] = useState<WebProviderId | 'dual'>(
    previous && previous !== 'merged' ? previous : 'chatgpt-web'
  );
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [viewingRawIds, setViewingRawIds] = useState<Record<string, boolean>>({});
  const [expandedExcludedIds, setExpandedExcludedIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedSideGroups, setExpandedSideGroups] = useState<
    Record<string, boolean>
  >({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState | null>(
    null
  );
  const [arenaCompare, setArenaCompare] = useState<DualArenaComparison | null>(
    null
  );

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditingMsgId(null);
    setSelectionMenu(null);
    setArenaCompare(null);
  }, [thread.id]);

  const handleMouseUpInMessage = (messageId: string) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (text.length < 2 || text.length > 140) return;
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    setSelectionMenu({
      messageId,
      selectedText: text,
      x: rect.left + rect.width / 2,
      y: Math.max(58, rect.top - 10),
    });
  };

  useEffect(() => {
    const clearOnClick = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectionMenu(null);
      }
    };
    document.addEventListener('mousedown', clearOnClick);
    return () => document.removeEventListener('mousedown', clearOnClick);
  }, []);

  const [sending,setSending] = useState(false);
  useEffect(()=>{if (failedDraft) setComposerText(failedDraft);},[failedDraft]);
  useEffect(()=>{if (stream) scrollEndRef.current?.scrollIntoView();},[stream]);
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed || sending || stream) return;
    setComposerText('');

    // Official Codex / ChatGPT Desktop `/side` slash shortcut
    if (trimmed.startsWith('/side ') || trimmed === '/side') {
      const sideQuestion = trimmed.slice(5).trim();
      const lastAssistant = [...thread.messages]
        .reverse()
        .find((m) => m.role === 'assistant');
      const result = await onOpenSideChatWithQuote(
        lastAssistant?.id ?? thread.messages[0]?.id ?? 'm-1',
        '当前主对话上下文',
        sideQuestion || undefined
      );
      if (sideQuestion && !result) setComposerText(value=>value || trimmed);
      return;
    }

    setSending(true);
    if (targetProvider === 'dual') {
      const result = await onCompare(trimmed, {
        chatgptModel: selectedModels['chatgpt-web'],
        geminiModel: selectedModels['gemini-web'],
        chatgptThinkingLevel: selectedThinkingLevels['chatgpt-web'],
        geminiThinkingLevel: selectedThinkingLevels['gemini-web'],
      });
      if (result) setArenaCompare(result);
      else setComposerText((text) => text || trimmed);
    } else if (
      !(await onSendMessage({
        content: trimmed,
        provider: targetProvider,
        model: selectedModels[targetProvider],
        thinkingLevel: selectedThinkingLevels[targetProvider],
      }))
    ) {
      setComposerText((text) => text || trimmed);
    }
    setSending(false);
    requestAnimationFrame(()=>scrollEndRef.current?.scrollIntoView({behavior:'smooth'}));
  };

  const startEditing = (msg: MessageNode) => {
    setEditingMsgId(msg.id);
    setEditDraft(msg.editedContent ?? msg.rawContent);
  };

  const copyMessage = (msg: MessageNode) => {
    const text = msg.editedContent ?? msg.rawContent;
    navigator.clipboard?.writeText(text);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleOpenAnnotationInSideChat = (
    messageId: string,
    ann: InlineAnnotation
  ) => {
    onOpenSideChatWithQuote(messageId, ann.anchorText);
  };

  const lastMainMessage = [...thread.messages].reverse().find((m) => !m.fromSideChat);

  type TimelineEntry =
    | { kind: 'message'; msg: MessageNode }
    | { kind: 'side-group'; key: string; messages: MessageNode[] };

  const timelineEntries: TimelineEntry[] = [];
  for (const msg of thread.messages) {
    if (msg.fromSideChat && !msg.includedInContext) {
      const prev = timelineEntries.at(-1);
      const prevGroupId = prev?.kind === 'side-group' ? prev.messages[0].sideGroupId : undefined;
      if (
        prev?.kind === 'side-group' &&
        ((msg.sideGroupId && prevGroupId === msg.sideGroupId) || (!msg.sideGroupId && !prevGroupId))
      ) {
        prev.messages.push(msg);
      } else {
        timelineEntries.push({
          kind: 'side-group',
          key: `side-grp-${msg.sideGroupId ?? msg.id}-${msg.id}`,
          messages: [msg],
        });
      }
    } else {
      timelineEntries.push({ kind: 'message', msg });
    }
  }

  return (
    <div className="h-full flex flex-col relative bg-[var(--bg-canvas)]">
      {/* Text Selection Floating Action Bar -> Side chat or Gemini verify */}
      {selectionMenu && (
        <div
          style={{
            left: `${selectionMenu.x}px`,
            top: `${selectionMenu.y}px`,
          }}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed -translate-x-1/2 -translate-y-full z-50 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-[#222225] text-zinc-100 border border-white/15 shadow-2xl text-[12.5px]"
        >
          <button
            type="button"
            onClick={() => {
              onOpenSideChatWithQuote(
                selectionMenu.messageId,
                selectionMenu.selectedText
              );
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
                model: selectedModels['gemini-web'],
                thinkingLevel: selectedThinkingLevels['gemini-web'],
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

      {/* Main Borderless Conversation Stream */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 pt-6 pb-36">
        <div className="max-w-[768px] mx-auto space-y-7">
          {timelineEntries.map((entry) => {
            if (entry.kind === 'side-group') {
              const expanded = !!expandedSideGroups[entry.key];
              const groupMsgs = entry.messages;
              const roundCount = Math.max(
                1,
                groupMsgs.filter((m) => m.role === 'user').length
              );
              const firstQuestion =
                groupMsgs.find((m) => m.role === 'user')?.rawContent ??
                groupMsgs[0]?.rawContent ??
                '';
              const cleanPreview = firstQuestion
                .replace(/^>\s*「[^」]*」\s*/m, '')
                .replace(/\s+/g, ' ')
                .trim();

              if (!expanded) {
                return (
                  <div
                    key={entry.key}
                    className="px-3.5 py-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-hover)]/40 flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">
                        Side chat 旁路记录 ({roundCount} 轮 · 未纳入上下文)：
                        {cleanPreview.slice(0, 48)}
                        {cleanPreview.length > 48 ? '...' : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSideGroups((prev) => ({
                            ...prev,
                            [entry.key]: true,
                          }))
                        }
                        className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        查看
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSetMessagesContext(
                            groupMsgs.map((m) => m.id),
                            true
                          )
                        }
                        className="text-teal-400 hover:underline cursor-pointer"
                      >
                        纳入上下文
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={entry.key}
                  className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/65 overflow-hidden"
                >
                  <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
                      <span className="truncate">
                        Side chat 旁路记录（{roundCount} 轮 · 未纳入主线上下文）
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onSetMessagesContext(
                            groupMsgs.map((m) => m.id),
                            true
                          )
                        }
                        className="text-teal-400 hover:underline cursor-pointer"
                      >
                        全部纳入上下文
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSideGroups((prev) => ({
                            ...prev,
                            [entry.key]: false,
                          }))
                        }
                        className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        折叠
                      </button>
                    </div>
                  </div>

                  <div className="p-4 space-y-5">
                    {groupMsgs.map((sm) => {
                      const smText = sm.editedContent ?? sm.rawContent;
                      if (sm.role === 'user') {
                        return (
                          <div key={sm.id} className="flex justify-end">
                            <div className="max-w-[85%] px-3.5 py-2 rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[14.5px] leading-relaxed text-[var(--text-primary)]">
                              <MathMarkdown content={smText} />
                            </div>
                          </div>
                        );
                      }
                      const smProvider = sm.provider ?? 'chatgpt-web';
                      return (
                        <div key={sm.id} className="group space-y-2">
                          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                              <ProviderGlyph provider={smProvider} className="w-3.5 h-3.5" />
                              {PROVIDER_META[smProvider].label}
                              {sm.model && (
                                <span className="text-[11.5px] font-normal text-[var(--text-muted)]">
                                  · {sm.model}
                                </span>
                              )}
                            </span>

                            <div className="flex items-center gap-2 opacity-70 group-hover:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => onToggleMessageContext(sm.id)}
                                className="inline-flex items-center gap-1 hover:text-teal-400 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>纳入上下文</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => copyMessage(sm)}
                                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                              >
                                {copiedId === sm.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-teal-400" />
                                    <span className="text-teal-400">已复制</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>复制</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="text-[14.5px]">
                            <MessageBody
                              figureSetId={sm.figureSetId}
                              content={smText}
                              annotations={sm.annotations}
                              onSelectAnnotation={(ann) =>
                                handleOpenAnnotationInSideChat(sm.id, ann)
                              }
                            />
                            {sm.visualWidget && (
                              <VisualWidgetCard
                                widget={sm.visualWidget}
                                isPinned={pinnedWidgetId === sm.visualWidget.id}
                                onTogglePin={() =>
                                  onTogglePinWidget(sm.visualWidget!.id, sm.id)
                                }
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const msg = entry.msg;
            const effectiveText =
              viewingRawIds[msg.id] || msg.editedContent === null
                ? msg.rawContent
                : msg.editedContent;
            const isEdited = msg.editedContent !== null;
            const isEditing = editingMsgId === msg.id;

            if (!msg.includedInContext && !expandedExcludedIds[msg.id]) {
              return (
                <div
                  key={msg.id}
                  className="px-3.5 py-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-hover)]/40 flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-muted)]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <EyeOff className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate">
                      已移出后续上下文 ({msg.role === 'user' ? '提问' : '回复'})：
                      {effectiveText.slice(0, 44)}...
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedExcludedIds((prev) => ({
                          ...prev,
                          [msg.id]: true,
                        }))
                      }
                      className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      查看
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => onToggleMessageContext(msg.id)}
                      className="text-teal-400 hover:underline cursor-pointer"
                    >
                      恢复纳入
                    </button>
                  </div>
                </div>
              );
            }

            if (msg.role === 'user') {
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col items-end group ${
                    !msg.includedInContext ? 'opacity-55' : ''
                  }`}
                >
                  {isEditing ? (
                    <div className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-composer)] p-3.5 space-y-2.5">
                      <textarea
                        rows={3}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        className="w-full bg-transparent text-[15px] text-[var(--text-primary)] focus:outline-none resize-y"
                      />
                      <div className="flex justify-end gap-2 text-[12.5px]">
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await onSaveMessageEdit(msg.id, editDraft)) setEditingMsgId(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] font-medium cursor-pointer"
                        >
                          保存修改
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="max-w-[82%] px-4 py-2.5 rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[15.5px] leading-[1.65] text-[var(--text-primary)]">
                        {effectiveText}
                      </div>

                      <div className="mt-1 px-1 flex items-center gap-2.5 opacity-0 group-hover:opacity-100 transition-opacity text-[12px] text-[var(--text-muted)]">
                        <button
                          type="button"
                          onClick={() => startEditing(msg)}
                          className="hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          修改
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleMessageContext(msg.id)}
                          className="hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {msg.includedInContext ? (
                            <>
                              <EyeOff className="w-3 h-3" />
                              移出上下文
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3" />
                              恢复上下文
                            </>
                          )}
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
                onMouseUp={() => handleMouseUpInMessage(msg.id)}
                className={`group space-y-2.5 ${
                  !msg.includedInContext
                    ? 'opacity-60 pl-3 border-l-2 border-dashed border-[var(--border-strong)]'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                      <ProviderGlyph provider={provider} className="w-3.5 h-3.5" />
                      {PROVIDER_META[provider].label}
                      {msg.model && (
                        <span className="text-[12px] font-normal text-[var(--text-muted)]">
                          · {msg.model}
                        </span>
                      )}
                    </span>

                    {msg.fromSideChat && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/[0.04] text-[var(--text-muted)] border border-[var(--border-subtle)] text-[11px]">
                        <MessageSquare className="w-3 h-3" />
                        来自 Side chat
                      </span>
                    )}

                    {isEdited && (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.05] text-[var(--text-secondary)] border border-[var(--border-subtle)] text-[11.5px]">
                        <History className="w-3 h-3" />
                        {viewingRawIds[msg.id] ? '原始回复' : '已修订'}
                        <button
                          type="button"
                          onClick={() =>
                            setViewingRawIds((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="underline underline-offset-2 ml-0.5 cursor-pointer"
                        >
                          {viewingRawIds[msg.id] ? '切回定稿' : '对比原文'}
                        </button>
                      </span>
                    )}

                    {!msg.includedInContext && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedExcludedIds((prev) => ({
                            ...prev,
                            [msg.id]: false,
                          }))
                        }
                        className="text-[11.5px] underline cursor-pointer"
                      >
                        折叠
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 space-y-3">
                    <div className="flex items-center justify-between text-[12.5px] text-[var(--text-muted)]">
                      <span>
                        直接编辑回答正文与 LaTeX 公式（保存后后续追问自动以修订稿为准）
                      </span>
                      {isEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            onResetMessageEdit(msg.id);
                            setEditingMsgId(null);
                          }}
                          className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          还原原文
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={11}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="w-full rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 text-[14px] leading-relaxed font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)] resize-y"
                    />

                    <div className="flex items-center justify-end gap-2 text-[12.5px]">
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!await onSaveMessageEdit(msg.id, editDraft)) return;
                          setViewingRawIds((prev) => ({ ...prev, [msg.id]: false }));
                          setEditingMsgId(null);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] font-medium cursor-pointer"
                      >
                        保存修订
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <MessageBody
                      figureSetId={msg.figureSetId}
                      content={effectiveText}
                      annotations={msg.annotations}
                      onSelectAnnotation={(ann) =>
                        handleOpenAnnotationInSideChat(msg.id, ann)
                      }
                    />

                    {msg.visualWidget && (
                      <VisualWidgetCard
                        widget={msg.visualWidget}
                        isPinned={pinnedWidgetId === msg.visualWidget.id}
                        onTogglePin={() =>
                          onTogglePinWidget(msg.visualWidget!.id, msg.id)
                        }
                      />
                    )}
                  </div>
                )}

                {!isEditing && (
                  <div className="pt-1 flex flex-wrap items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity text-[12.5px] text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => startEditing(msg)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>编辑</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleMessageContext(msg.id)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {msg.includedInContext ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>移出上下文</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>恢复上下文</span>
                        </>
                      )}
                    </button>

                    {msg.provider === 'chatgpt-web' && msg === lastMainMessage &&
                      !isEdited && !!thread.hasChatGPTSession && (
                      <button
                        type="button"
                        title="从已打开的 ChatGPT 对话读取这条回复，不发送消息"
                        disabled={refreshing || !!stream || sending}
                        onClick={async () => {
                          setRefreshing(true);
                          try {
                            if (await onRecapture(msg.id)) {
                              setRefreshed(msg.id);
                              setTimeout(() => setRefreshed(''), 2500);
                            }
                          } finally {
                            setRefreshing(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={'w-3.5 h-3.5 ' + (refreshing ? 'animate-spin' : '')} />
                        {refreshing ? '正在读取网页…' : refreshed === msg.id ? '已同步' : '同步原文'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyMessage(msg)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-teal-400" />
                          <span className="text-teal-400">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}

          {arenaCompare && (
            <div className="space-y-4 pt-2">
              <div className="flex justify-end">
                <div className="max-w-[82%] px-4 py-2.5 rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[15.5px] text-[var(--text-primary)]">
                  {arenaCompare.prompt}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12.5px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <Columns2 className="w-3.5 h-3.5" />
                    双端并排对照 · 择优写入当前对话上下文
                  </span>
                  <button
                    type="button"
                    onClick={() => setArenaCompare(null)}
                    className="hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    放弃
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                        <ProviderGlyph provider="chatgpt-web" />
                        ChatGPT Web
                        {arenaCompare.chatgptModel && (
                          <span className="text-[11.5px] font-normal text-[var(--text-muted)]">
                            · {arenaCompare.chatgptModel}
                          </span>
                        )}
                      </div>
                      <MathMarkdown content={arenaCompare.chatgptReply} />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          await onAdoptArenaReply({
                            prompt: arenaCompare.prompt,
                            chosenContent: arenaCompare.chatgptReply,
                            provider: 'chatgpt-web',
                            model: arenaCompare.chatgptModel,
                          })
                        )
                          setArenaCompare(null);
                      }}
                      className="w-full py-1.5 rounded-lg bg-[var(--bg-hover)] hover:bg-[var(--bg-active)] text-[12.5px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      采纳 ChatGPT 版本
                    </button>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                        <ProviderGlyph provider="gemini-web" />
                        Gemini Web
                        {arenaCompare.geminiModel && (
                          <span className="text-[11.5px] font-normal text-[var(--text-muted)]">
                            · {arenaCompare.geminiModel}
                          </span>
                        )}
                      </div>
                      <MathMarkdown content={arenaCompare.geminiReply} />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          await onAdoptArenaReply({
                            prompt: arenaCompare.prompt,
                            chosenContent: arenaCompare.geminiReply,
                            provider: 'gemini-web',
                            model: arenaCompare.geminiModel,
                          })
                        )
                          setArenaCompare(null);
                      }}
                      className="w-full py-1.5 rounded-lg bg-[var(--bg-hover)] hover:bg-[var(--bg-active)] text-[12.5px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      采纳 Gemini 版本
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                        if (await onAdoptArenaReply({
                      prompt: arenaCompare.prompt,
                      chosenContent: `${arenaCompare.chatgptReply}\n\n${arenaCompare.geminiReply}`,
                      provider: 'merged',
                    })) setArenaCompare(null);
                  }}
                  className="w-full py-2 rounded-xl bg-[var(--text-primary)] text-[var(--bg-canvas)] text-[12.5px] font-medium transition-opacity hover:opacity-90 cursor-pointer"
                >
                  合并两家回答写入主线
                </button>
              </div>
            </div>
          )}

          {stream && <div className="space-y-4" aria-live="polite">
            <div className="text-right whitespace-pre-wrap">{stream.prompt}</div>
            <MathMarkdown content={stream.text || (stream.submitted ? '正在等待网页回复…' : '正在提交到网页…')}/>
          </div>}
          {sending && targetProvider==='dual' && <div>正在等待两端回复…</div>}
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Bottom Floating Pill Composer */}
      <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/95 to-transparent pt-6 pb-4 px-5 sm:px-8 pointer-events-none">
        <div className="max-w-[768px] mx-auto pointer-events-auto">
          <form
            onSubmit={handleSend}
            className="rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] shadow-xl transition-colors"
          >
            {thread.syncStrategy !== 'clean' && thread.messages.length > 0 && (
              <div className="px-4 py-1.5 rounded-t-3xl bg-white/[0.025] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                <span>
                  {thread.syncStrategy === 'implicit_patch'
                    ? '下次提问将同步上一条回复的修订'
                    : '下次提问将使用当前保留的上下文新建网页会话'}
                </span>
                <span className="font-mono-code text-[11.5px] opacity-80 shrink-0">
                  {thread.remoteSessionLabel ?? '网页桥接'}
                </span>
              </div>
            )}

            <div className="p-3">
              <textarea
                rows={1}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend(e);
                  }
                }}
                placeholder="发送消息（输入 /side 可直接开启临时旁路 Side chat）..."
                className="w-full max-h-36 resize-none bg-transparent px-2 py-1 text-[15.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />

              <div className="pt-2 px-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'chatgpt-web', label: 'ChatGPT' },
                      { id: 'gemini-web', label: 'Gemini' },
                      { id: 'claude-web', label: 'Claude' },
                    ] as { id: WebProviderId; label: string }[]
                  ).map((item) => {
                    const active = targetProvider === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTargetProvider(item.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <ProviderGlyph provider={item.id} className="w-3.5 h-3.5" />
                        {item.label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setTargetProvider('dual')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] transition-colors cursor-pointer ${
                      targetProvider === 'dual'
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                    双端并排
                  </button>
                </div>

                {/* Right-aligned Model Picker Pill directly beside Send button */}
                <div className="flex items-center gap-2 ml-auto shrink-0">
                  {targetProvider === 'dual' ? (
                    <div className="inline-flex items-center gap-1.5">
                      <ModelSelector
                        provider="chatgpt-web"
                        prefix="GPT"
                        compact
                        align="right"
                        value={selectedModels['chatgpt-web']}
                        thinkingLevel={selectedThinkingLevels['chatgpt-web']}
                        synced={syncedModels['chatgpt-web']}
                        syncing={syncingModelProvider === 'chatgpt-web'}
                        syncError={modelSyncErrors['chatgpt-web']}
                        onChange={(m) => onSelectModel('chatgpt-web', m)}
                        onChangeThinkingLevel={(l) => onSelectThinkingLevel('chatgpt-web', l)}
                        onSync={onSyncModels}
                      />
                      <ModelSelector
                        provider="gemini-web"
                        prefix="Gemini"
                        compact
                        align="right"
                        value={selectedModels['gemini-web']}
                        thinkingLevel={selectedThinkingLevels['gemini-web']}
                        synced={syncedModels['gemini-web']}
                        syncing={syncingModelProvider === 'gemini-web'}
                        syncError={modelSyncErrors['gemini-web']}
                        onChange={(m) => onSelectModel('gemini-web', m)}
                        onChangeThinkingLevel={(l) => onSelectThinkingLevel('gemini-web', l)}
                        onSync={onSyncModels}
                      />
                    </div>
                  ) : (
                    <ModelSelector
                      provider={targetProvider}
                      align="right"
                      value={selectedModels[targetProvider]}
                      thinkingLevel={selectedThinkingLevels[targetProvider]}
                      synced={syncedModels[targetProvider]}
                      syncing={syncingModelProvider === targetProvider}
                      syncError={modelSyncErrors[targetProvider]}
                      onChange={(m) => onSelectModel(targetProvider, m)}
                      onChangeThinkingLevel={(l) => onSelectThinkingLevel(targetProvider, l)}
                      onSync={onSyncModels}
                    />
                  )}

                  <button
                    type="submit"
                    disabled={!composerText.trim() || sending || !!stream}
                    className="w-8 h-8 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-30 flex items-center justify-center transition-opacity shrink-0 cursor-pointer"
                    title="发送"
                  >
                    <ArrowUp className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
