import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  BookmarkPlus,
  Layers,
  MessageSquare,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  AIProviderId,
  PROVIDER_META,
  SideChatTurn,
  VisualWidgetData,
} from '../types/study';
import { ProviderGlyph } from './Icons';
import { MathMarkdown } from './MathMarkdown';
import {
  ModelSelector,
  SelectedModelsMap,
  SelectedThinkingLevelsMap,
  SyncedModelsMap,
  WebProviderId,
} from './ModelSelector';
import { VisualWidgetCard } from './VisualWidgets';

export interface SideChatContextQuote {
  messageId: string;
  text: string;
}

interface RightDrawerProps {
  width: number;
  onStartResize: (e: React.MouseEvent) => void;
  onResetWidth: () => void;
  stream?: import('../api').Stream;
  openSideChat: boolean;
  sideChatTurns: SideChatTurn[];
  sideChatQuote: SideChatContextQuote | null;
  pinnedWidget: VisualWidgetData | null;
  activeTab: 'sidechat' | 'visual';
  selectedModels: SelectedModelsMap;
  selectedThinkingLevels: SelectedThinkingLevelsMap;
  syncedModels: SyncedModelsMap;
  syncingModelProvider: WebProviderId | null;
  modelSyncErrors: Partial<Record<WebProviderId, string>>;
  onSelectModel: (provider: WebProviderId, model?: string) => void;
  onSelectThinkingLevel: (provider: WebProviderId, level?: string) => void;
  onSyncModels: (provider: WebProviderId) => Promise<void>;
  onChangeTab: (tab: 'sidechat' | 'visual') => void;
  onSendSideChat: (params: {
    content: string;
    provider: AIProviderId;
    model?: string;
    thinkingLevel?: string;
    quote?: SideChatContextQuote | null;
  }) => Promise<unknown>;
  onClearSideChat: () => void;
  onClearQuote: () => void;
  onPromoteSideChatToThread: () => void;
  onPinTurnAsAnnotation: (
    messageId: string,
    anchorText: string,
    noteText: string
  ) => void;
  onCloseSideChat: () => void;
  onUnpinWidget: () => void;
}

export function RightDrawer({
  width,
  onStartResize,
  onResetWidth,
  openSideChat,
  stream,
  sideChatTurns,
  sideChatQuote,
  pinnedWidget,
  activeTab,
  selectedModels,
  selectedThinkingLevels,
  syncedModels,
  syncingModelProvider,
  modelSyncErrors,
  onSelectModel,
  onSelectThinkingLevel,
  onSyncModels,
  onChangeTab,
  onSendSideChat,
  onClearSideChat,
  onClearQuote,
  onPromoteSideChatToThread,
  onPinTurnAsAnnotation,
  onCloseSideChat,
  onUnpinWidget,
}: RightDrawerProps) {
  const [input, setInput] = useState('');
  const [provider, setProvider] = useState<WebProviderId>('chatgpt-web');
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sideChatTurns.length,stream]);

  if (!openSideChat && !pinnedWidget) {
    return null;
  }

  const currentTab =
    activeTab === 'visual' && pinnedWidget
      ? 'visual'
      : openSideChat
        ? 'sidechat'
        : 'visual';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || stream) return;
    setInput('');
    if (
      !(await onSendSideChat({
        content: trimmed,
        provider,
        model: selectedModels[provider],
        thinkingLevel: selectedThinkingLevels[provider],
        quote: sideChatQuote,
      }))
    )
      setInput((text) => text || trimmed);
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className="relative shrink-0 h-full bg-[var(--bg-panel)] border-l border-[var(--border-subtle)] flex flex-col"
    >
      {/* Drag-to-resize vertical handle on left edge */}
      <div
        onMouseDown={onStartResize}
        onDoubleClick={onResetWidth}
        title="左右拖拽调整侧栏宽度（双击恢复默认）"
        className="absolute top-0 -left-[3px] bottom-0 w-[6px] z-30 cursor-col-resize group flex justify-center"
      >
        <div className="w-[2px] h-full bg-transparent group-hover:bg-white/20 group-active:bg-blue-400/60 transition-colors" />
      </div>
      {/* Official Codex / ChatGPT Desktop style Side chat header */}
      <div className="h-12 px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-1">
          {openSideChat && (
            <button
              type="button"
              onClick={() => onChangeTab('sidechat')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[13px] transition-colors cursor-pointer ${
                currentTab === 'sidechat'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Side chat</span>
            </button>
          )}

          {pinnedWidget && (
            <button
              type="button"
              onClick={() => onChangeTab('visual')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[13px] transition-colors cursor-pointer ${
                currentTab === 'visual'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-teal-400" />
              <span>伴读示意图</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          {currentTab === 'sidechat' && sideChatTurns.length > 0 && (
            <>
              <button
                type="button"
                onClick={onPromoteSideChatToThread}
                className="px-2 py-1 rounded-md text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                title="将当前 Side chat 升级保存为本小节下的一条独立对话"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>转为本节对话</span>
              </button>

              <button
                type="button"
                onClick={onClearSideChat}
                className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                title="开启新的旁路话题（当前记录已折叠保存在主对话下方）"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (currentTab === 'visual') {
                onUnpinWidget();
              } else {
                onCloseSideChat();
              }
            }}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            title="关闭面板"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {currentTab === 'visual' && pinnedWidget ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="text-[12.5px] text-[var(--text-muted)] leading-relaxed">
            固定伴读模式：可在此实时拖动参数滑块观察变化，同时在左侧滚动阅读推导过程。
          </div>
          <VisualWidgetCard
            widget={pinnedWidget}
            isPinned={true}
            onTogglePin={onUnpinWidget}
            compact={true}
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Subtle context & persistence notice */}
          <div className="px-4 py-2 border-b border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)] flex items-center justify-between">
            <span>单会话续聊 · 内容自动折叠归档至主对话下方（不污染主上下文）</span>
          </div>

          {/* Side chat conversation stream */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
            {sideChatTurns.length === 0 ? (
              <div className="py-12 px-3 text-center space-y-2">
                <div className="text-[14px] font-medium text-[var(--text-secondary)]">
                  开启临时旁路追问 (Side chat)
                </div>
                <div className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  遇到卡壳的符号、前置定理或临时岔开的想法，直接在这里随手问，主对话保持干净连贯。也可在主输入框使用{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[var(--bg-hover)] font-mono-code">
                    /side
                  </code>{' '}
                  快捷唤起。
                </div>
              </div>
            ) : (
              sideChatTurns.map((turn) =>
                turn.role === 'user' ? (
                  <div key={turn.id} className="flex justify-end">
                    <div className="max-w-[88%] px-3.5 py-2 rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[14px] leading-relaxed text-[var(--text-primary)]">
                      {turn.quote && <blockquote>「{turn.quote.text}」</blockquote>}
                      {turn.content}
                    </div>
                  </div>
                ) : (
                  <div key={turn.id} className="group space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                        <ProviderGlyph
                          provider={turn.provider ?? 'chatgpt-web'}
                          className="w-3 h-3"
                        />
                        {PROVIDER_META[turn.provider ?? 'chatgpt-web'].shortLabel}
                        {turn.model && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            · {turn.model}
                          </span>
                        )}
                      </span>

                      {sideChatQuote && (
                        <button
                          type="button"
                          onClick={() => {
                            onPinTurnAsAnnotation(
                              sideChatQuote.messageId,
                              sideChatQuote.text,
                              turn.content.replace(/\$\$[\s\S]*?\$\$/g, '').slice(0, 90)
                            );
                            setSavedToast(turn.id);
                            setTimeout(() => setSavedToast(null), 1600);
                          }}
                          className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-1 text-[11.5px] text-teal-400 hover:underline transition-opacity cursor-pointer"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          {savedToast === turn.id ? '已记为批注' : '记为正文批注'}
                        </button>
                      )}
                    </div>

                    <div className="text-[14px]">
                      <MathMarkdown content={turn.content} />
                    </div>
                  </div>
                )
              )
            )}
            {stream && <div className="space-y-3 text-sm">
              <div className="text-right">{stream.prompt}</div>
              <MathMarkdown content={stream.text || (stream.submitted ? '正在等待网页回复…' : '正在提交到网页…')}/>
            </div>}
            <div ref={endRef} />
          </div>

          {/* Bottom Side Chat Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-[var(--border-subtle)] shrink-0 space-y-2"
          >
            {sideChatQuote && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-hover)] border-l-2 border-teal-400 flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
                <span className="truncate">引用：{sideChatQuote.text}</span>
                <button
                  type="button"
                  onClick={onClearQuote}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] p-2 transition-colors">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder="在 Side chat 中临时追问..."
                className="w-full resize-none bg-transparent px-2 py-1 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />

              <div className="pt-1 px-1 flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  {(['chatgpt-web', 'gemini-web'] as WebProviderId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setProvider(id)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] transition-colors cursor-pointer ${
                        provider === id
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
                    >
                      <ProviderGlyph provider={id} className="w-3 h-3" />
                      {PROVIDER_META[id].shortLabel}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <ModelSelector
                    provider={provider}
                    compact
                    align="right"
                    value={selectedModels[provider]}
                    thinkingLevel={selectedThinkingLevels[provider]}
                    synced={syncedModels[provider]}
                    syncing={syncingModelProvider === provider}
                    syncError={modelSyncErrors[provider]}
                    onChange={(m) => onSelectModel(provider, m)}
                    onChangeThinkingLevel={(l) => onSelectThinkingLevel(provider, l)}
                    onSync={onSyncModels}
                  />

                  <button
                    type="submit"
                    disabled={!input.trim() || !!stream}
                    className="w-7 h-7 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5 stroke-[2.2]" />
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
}
