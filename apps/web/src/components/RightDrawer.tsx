import { usePreferences } from '../preferences';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookmarkPlus, Layers, MessageSquare, RotateCcw, X } from 'lucide-react';
import { AIProviderId, PROVIDER_META, SideChatTurn, VisualWidgetData } from '../types/study';
import { ProviderGlyph } from './Icons';
import { MathMarkdown } from './MathMarkdown';
import { BoundModelSelector, ModelPickerBundle, WebProviderId } from './ModelSelector';
import { ProviderPills, ResizeHandle, SendButton } from './ui';
import { VisualWidgetCard } from './VisualWidgets';

export interface SideChatContextQuote {
  messageId: string;
  text: string;
}

export type RightDrawerTab = 'sidechat' | 'visual';

const SIDE_PROVIDERS: WebProviderId[] = ['chatgpt-web', 'gemini-web'];

interface RightDrawerProps {
  width: number;
  isWinDesktop?: boolean;
  onStartResize: (e: React.MouseEvent) => void;
  onResetWidth: () => void;
  stream?: import('../api').Stream;
  openSideChat: boolean;
  threadId: string | null;
  draft: { threadId: string; text: string } | null;
  sideChatTurns: SideChatTurn[];
  sideChatQuote: SideChatContextQuote | null;
  pinnedWidget: VisualWidgetData | null;
  activeTab: RightDrawerTab;
  modelPicker: ModelPickerBundle;
  onChangeTab: (tab: RightDrawerTab) => void;
  onSendSideChat: (params: { content: string; provider: AIProviderId; model?: string; thinkingLevel?: string; quote?: SideChatContextQuote | null }) => Promise<unknown>;
  onClearSideChat: () => void;
  onClearQuote: () => void;
  onPromoteSideChatToThread: () => void;
  onPinTurnAsAnnotation: (messageId: string, anchorText: string, noteText: string) => void;
  onCloseSideChat: () => void;
  onUnpinWidget: () => void;
}

export function RightDrawer({
  width,
  isWinDesktop = false,
  onStartResize,
  onResetWidth,
  openSideChat,
  threadId,
  draft,
  stream,
  sideChatTurns,
  sideChatQuote,
  pinnedWidget,
  activeTab,
  modelPicker,
  onChangeTab,
  onSendSideChat,
  onClearSideChat,
  onClearQuote,
  onPromoteSideChatToThread,
  onPinTurnAsAnnotation,
  onCloseSideChat,
  onUnpinWidget,
}: RightDrawerProps) {
  const { prefs, isSendKey } = usePreferences();
  const [input, setInput] = useState('');
  const [provider, setProvider] = useState<WebProviderId>('chatgpt-web');
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setInput('');
    setSavedToast(null);
  }, [threadId]);

  useEffect(() => {
    if (draft && draft.threadId === threadId) {
      setInput((prev) => [prev, draft.text].filter(Boolean).join('\n\n'));
    }
  }, [draft]);

  useEffect(() => {
    if (prefs.autoScroll) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sideChatTurns.length, stream, prefs.autoScroll]);

  if (!openSideChat && !pinnedWidget) return null;
  const currentTab = pinnedWidget && (activeTab === 'visual' || !openSideChat) ? 'visual' : 'sidechat';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || stream) return;
    setInput('');
    if (
      !(await onSendSideChat({
        content: trimmed,
        provider,
        model: modelPicker.selectedModels[provider],
        thinkingLevel: modelPicker.selectedThinkingLevels[provider],
        quote: sideChatQuote,
      }))
    ) {
      setInput((t) => t || trimmed);
    }
  };

  const tabCls = (active: boolean) =>
    `app-no-drag inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[13px] transition-colors cursor-pointer ${
      active ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
    }`;

  return (
    <aside style={{ width: `${width}px` }} className="relative shrink-0 h-full bg-[var(--bg-panel)] border-l border-[var(--border-subtle)] flex flex-col">
      <ResizeHandle edge="left" onMouseDown={onStartResize} onDoubleClick={onResetWidth} />

      <div
        className={`h-12 pl-3.5 ${isWinDesktop ? 'pr-[142px]' : 'pr-3.5'} border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 select-none app-drag`}
      >
        <div className="flex items-center gap-1 min-w-0">
          {openSideChat && (
            <button type="button" onClick={() => onChangeTab('sidechat')} className={tabCls(currentTab === 'sidechat')}>
              <MessageSquare className="w-3.5 h-3.5" />Side chat
            </button>
          )}
          {pinnedWidget && (
            <button type="button" onClick={() => onChangeTab('visual')} className={tabCls(currentTab === 'visual')}>
              <Layers className="w-3.5 h-3.5 text-teal-400" />伴读示意图
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 app-no-drag">
          {currentTab === 'sidechat' && sideChatTurns.length > 0 && (
            <>
              <button
                type="button"
                onClick={onPromoteSideChatToThread}
                className="px-2 py-1 rounded-md text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                title="将当前 Side chat 升级保存为本小节下的一条独立对话"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />转为对话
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
            onClick={() => (currentTab === 'visual' ? onUnpinWidget() : onCloseSideChat())}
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
          <VisualWidgetCard widget={pinnedWidget} isPinned onTogglePin={onUnpinWidget} compact />
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-2 border-b border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
            单会话续聊 · 内容自动折叠归档至主对话下方（不污染主上下文）
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
            {sideChatTurns.length === 0 ? (
              <div className="py-12 px-3 text-center space-y-2">
                <div className="text-[14px] font-medium text-[var(--text-secondary)]">开启临时旁路追问 (Side chat)</div>
                <div className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  遇到卡壳的符号、前置定理或临时想法，直接在这里随手问，主对话保持干净连贯。也可在主输入框使用{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[var(--bg-hover)] font-mono-code">/side</code> 快捷唤起。
                </div>
              </div>
            ) : (
              sideChatTurns.map((turn) =>
                turn.role === 'user' ? (
                  <div key={turn.id} className="flex justify-end">
                    <div className="max-w-[88%] px-3.5 py-2 rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] text-[length:var(--chat-font)] leading-relaxed text-[var(--text-primary)]">
                      {turn.quote && <blockquote>「{turn.quote.text}」</blockquote>}
                      {turn.content}
                    </div>
                  </div>
                ) : (
                  <div key={turn.id} className="group space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                        <ProviderGlyph provider={turn.provider ?? 'chatgpt-web'} className="w-3 h-3" />
                        {PROVIDER_META[turn.provider ?? 'chatgpt-web'].shortLabel}
                        {turn.model && <span className="text-[11px] text-[var(--text-muted)]">· {turn.model}</span>}
                      </span>
                      {sideChatQuote && (
                        <button
                          type="button"
                          onClick={() => {
                            onPinTurnAsAnnotation(sideChatQuote.messageId, sideChatQuote.text, turn.content.replace(/\$\$[\s\S]*?\$\$/g, '').slice(0, 90));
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
            {stream && (
              <div className="space-y-3 text-sm">
                <div className="text-right">{stream.prompt}</div>
                <MathMarkdown content={stream.text || (stream.submitted ? '正在等待网页回复…' : '正在提交到网页…')} />
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={handleSubmit} className="p-3 border-t border-[var(--border-subtle)] shrink-0 space-y-2">
            {sideChatQuote && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-hover)] border-l-2 border-teal-400 flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
                <span className="truncate">引用：{sideChatQuote.text}</span>
                <button type="button" onClick={onClearQuote} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="rounded-2xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] p-2 transition-colors">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (isSendKey(e)) { e.preventDefault(); handleSubmit(e); } }}
                placeholder="在 Side chat 中临时追问..."
                className="w-full resize-none bg-transparent px-2 py-1 text-[length:var(--chat-font)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <div className="pt-1 px-1 flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  <ProviderPills providers={SIDE_PROVIDERS} active={provider} onSelect={setProvider} compact />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <BoundModelSelector picker={modelPicker} provider={provider} compact align="right" />
                  <SendButton disabled={!input.trim() || !!stream} compact />
                </div>
              </div>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
}
