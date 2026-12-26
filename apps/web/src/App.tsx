import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, Layers, MessageSquarePlus, Moon, PanelLeft, Plus, Sun } from 'lucide-react';
import { PROVIDER_META } from './types/study';
import { useKnowledgeBase } from './api';
import { ConversationView } from './components/ConversationView';
import { HierarchyDialog, HierarchyModalConfig } from './components/HierarchyDialog';
import { McpModal } from './components/McpModal';
import { useModelPicker, WebProviderId } from './components/ModelSelector';
import { RightDrawer, SideChatContextQuote } from './components/RightDrawer';
import { SectionHubView } from './components/SectionHubView';
import { Sidebar, SidebarActions } from './components/Sidebar';
import type { AIProviderId, ChapterNode, ConversationThread, CourseNode, SectionNode } from './types/study';

function usePanelWidth(storageKey: string, defaultWidth: number, min: number, max: number, side: 'left' | 'right') {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return saved >= min && saved <= max ? saved : defaultWidth;
  });
  const widthRef = useRef(width);
  widthRef.current = width;
  const dragging = useRef(false);

  const clamp = useCallback(
    (v: number) => Math.min(side === 'right' ? Math.min(max, Math.max(min, window.innerWidth - 360)) : max, Math.max(min, v)),
    [max, min, side]
  );

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const resetWidth = useCallback(() => {
    setWidth(defaultWidth);
    localStorage.setItem(storageKey, String(defaultWidth));
  }, [defaultWidth, storageKey]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragging.current) setWidth(clamp(side === 'left' ? e.clientX : window.innerWidth - e.clientX));
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      localStorage.setItem(storageKey, String(widthRef.current));
    };
    const onResize = () => { if (side === 'right') setWidth((w) => clamp(w)); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    if (side === 'right') window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (side === 'right') window.removeEventListener('resize', onResize);
    };
  }, [clamp, side, storageKey]);

  return { width, startResize, resetWidth };
}

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const leftPanel = usePanelWidth('chatbase-sidebar-width', 280, 216, 480, 'left');
  const rightPanel = usePanelWidth('chatbase-right-drawer-width', 420, 320, 820, 'right');
  const modelPicker = useModelPicker();

  const { loaded, courses, threads, materials = [], run, streams, online, bridgeVersion, error, setError } = useKnowledgeBase();
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => localStorage.getItem('chatbase-thread')
  );
  const [viewMode, setViewMode] = useState<'thread' | 'section'>('thread');
  const [siblingDropdownOpen, setSiblingDropdownOpen] = useState(false);
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const [sideChatQuote, setSideChatQuote] = useState<SideChatContextQuote | null>(null);
  const [pinnedWidgetId, setPinnedWidgetId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'sidechat' | 'visual'>('sidechat');
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [hierarchyModal, setHierarchyModal] = useState<HierarchyModalConfig | null>(null);
  const [failedDraft, setFailedDraft] = useState<{ id: string; text: string } | null>(null);

  const activeThread = useMemo(() => threads.find((t) => t.id === activeThreadId) ?? null, [threads, activeThreadId]);

  const restored = useRef(false);
  useEffect(() => {
    if (!loaded || restored.current) return;
    restored.current = true;
    if (!activeThread) {
      localStorage.removeItem('chatbase-thread');
      setActiveThreadId(threads[0]?.id ?? null);
    }
  }, [loaded, activeThread, threads]);

  useEffect(() => {
    if (!activeThread) return;
    localStorage.setItem('chatbase-thread', activeThread.id);
    if (activeThread.courseId) setActiveCourseId(activeThread.courseId);
  }, [activeThread?.id, activeThread?.courseId]);

  const activeLocation = useMemo(() => {
    const targetSecId = viewMode === 'section' ? activeSectionId : activeThread?.sectionId;
    for (const c of courses) {
      for (const ch of c.chapters) {
        for (const sec of ch.sections) {
          if (sec.id === targetSecId) return { course: c, chapter: ch, section: sec };
        }
      }
    }
    return null;
  }, [courses, activeSectionId, activeThread, viewMode]);

  const siblingThreads = useMemo(() => {
    const secId = activeLocation?.section.id;
    return secId ? threads.filter((t) => t.sectionId === secId) : [];
  }, [threads, activeLocation, activeThread, viewMode]);

  const pinnedWidgetData = useMemo(
    () => (pinnedWidgetId && activeThread ? activeThread.messages.find((m) => m.visualWidget?.id === pinnedWidgetId)?.visualWidget ?? null : null),
    [pinnedWidgetId, activeThread]
  );

  const selectSection = useCallback((courseId: string, sectionId: string) => {
    setActiveCourseId(courseId);
    setActiveSectionId(sectionId);
    setViewMode('section');
    setSiblingDropdownOpen(false);
    setPinnedWidgetId(null);
    setSideChatOpen(false);
    setSideChatQuote(null);
  }, []);

  const selectThread = useCallback(
    (id: string) => {
      const target = threads.find((t) => t.id === id);
      if (!target) return;
      setActiveThreadId(id);
      if (target.courseId) setActiveCourseId(target.courseId);
      if (target.sectionId) setActiveSectionId(target.sectionId);
      setViewMode('thread');
      setSiblingDropdownOpen(false);
      setPinnedWidgetId(null);
      setSideChatQuote(null);
    },
    [threads]
  );

  const openNew = (id: string) => {
    setFailedDraft(null);
    setSiblingDropdownOpen(false);
    setActiveThreadId(id);
    setViewMode('thread');
    setSideChatOpen(false);
    setSideChatQuote(null);
    setPinnedWidgetId(null);
  };

  const temporary = () => localStorage.getItem('chatbase-temporary') === 'true';
  const threadId = activeThreadId;

  const sidebarActions = useMemo<SidebarActions>(
    () => ({
      selectSection,
      selectThread,
      newQuickChat: async (parentId = null) => {
        const res = await run('create_thread', { parentId, title: '新聊天' });
        if (res) openNew(res.id);
      },
      pin: (kind, id) => void run('pin', { kind, id }),
      editFolder: (level, parentId, item, initialCode = '') => {
        const label = { course: '课程', chapter: '章节', section: '小节' }[level];
        setHierarchyModal({
          title: (item ? '编辑' : '新建') + label,
          nameLabel: label + '名称',
          initialName: item?.title ?? '',
          codeLabel: level === 'course' ? undefined : label + '编号',
          initialCode: item && 'code' in item ? item.code : initialCode,
          descLabel: level === 'chapter' ? undefined : label + '说明（选填）',
          initialDesc: item && 'subtitle' in item ? item.subtitle : item && 'description' in item ? item.description : '',
          onConfirm: async ({ name, code, desc }) => {
            const input = { level, parentId, id: item?.id, title: name, code, description: desc };
            if (!item && level !== 'section') {
              const created = await run<{ courseId: string; sectionId: string }>('create_folder', input);
              if (created) selectSection(created.courseId, created.sectionId);
            } else {
              const result = await run('create_or_update_hierarchy', input);
              const course = courses.find((c) => c.chapters.some((ch) => ch.id === parentId));
              if (!item && result && course) selectSection(course.id, result.id);
            }
          },
        });
      },
      deleteNode: async (kind, id) => {
        if ((await run('delete', { kind, id })) && kind === 'thread' && id === activeThreadId) {
          setActiveThreadId(threads.find((t) => t.id !== id)?.id ?? null);
          setSideChatQuote(null);
          setSideChatOpen(false);
        }
      },
      moveNode: async (kind, id, targetParentId) => !!(await run('move_node', { kind, id, targetParentId })),
      renameThread: (t: ConversationThread) =>
        setHierarchyModal({
          title: '编辑对话标题',
          nameLabel: '对话标题',
          initialName: t.title,
          onConfirm: ({ name }) => void run('rename', { threadId: t.id, title: name }),
        }),
      openOriginal: (id, { provider, url }) => {
        if (provider === 'chatgpt-web' && bridgeVersion !== null) {
          void run<{ opened: true }>('open_chatgpt', { threadId: id });
        } else {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      },
      openMcpModal: () => setMcpModalOpen(true),
      collapse: () => setSidebarOpen(false),
    }),
    [selectSection, selectThread, run, courses, activeThreadId, threads, bridgeVersion]
  );

  type Question = { content: string; provider: AIProviderId; model?: string; thinkingLevel?: string; materialIds?: string[]; quote?: SideChatContextQuote | null };
  const sendMain = (params: Question) => run('send', { threadId, ...params, temporary: temporary() });
  const sendSide = (params: Question) => run('send', { threadId, ...params, side: true, temporary: temporary() });

  const createSectionThread = async ({ sectionId, provider, model, thinkingLevel, prompt }: { sectionId: string; provider: WebProviderId; model?: string; thinkingLevel?: string; prompt: string }) => {
    const res = await run('create_thread', { sectionId, title: prompt.slice(0, 26) });
    if (!res) return;
    openNew(res.id);
    if (!(await run('send', { threadId: res.id, provider, model, thinkingLevel, content: prompt, temporary: temporary() }))) {
      setFailedDraft({ id: res.id, text: prompt });
    }
  };

  const openSideWithQuote = (messageId: string | null, selectedText: string, initialPrompt?: string) => {
    const quote = messageId ? { messageId, text: selectedText } : null;
    setSideChatQuote(quote);
    setSideChatOpen(true);
    setRightTab('sidechat');
    if (initialPrompt) {
      return sendSide({
        content: initialPrompt,
        provider: 'chatgpt-web',
        model: modelPicker.selectedModels['chatgpt-web'],
        thinkingLevel: modelPicker.selectedThinkingLevels['chatgpt-web'],
        quote,
      });
    }
  };

  if (!loaded) {
    return <div className="p-4 text-sm">{error || (online ? '正在载入知识库…' : '正在连接本地服务 127.0.0.1:4318…')}</div>;
  }

  return (
    <div className="h-screen w-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {(!online || error) && (
        <button role="alert" onClick={() => setError('')} className="fixed top-12 left-1/2 -translate-x-1/2 z-[80] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-xl rounded-xl p-3 text-sm">
          {online ? error : '本地服务已断开，正在重连…'}
        </button>
      )}

      {sidebarOpen && (
        <Sidebar
          bridgeVersion={bridgeVersion}
          width={leftPanel.width}
          onStartResize={leftPanel.startResize}
          onResetWidth={leftPanel.resetWidth}
          courses={courses}
          activeCourseId={activeCourseId}
          threads={threads}
          activeSectionId={activeSectionId}
          activeThreadId={activeThreadId}
          viewMode={viewMode}
          actions={sidebarActions}
        />
      )}

      <main className="flex-1 min-w-0 h-full flex flex-col bg-[var(--bg-canvas)]">
        <header className="h-12 px-4 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] shrink-0 select-none">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            {!sidebarOpen && (
              <button type="button" onClick={() => setSidebarOpen(true)} className="p-2 -ml-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer" title="展开侧边栏">
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            {viewMode === 'thread' && activeThread && activeLocation ? (
              <div className="flex items-center gap-1.5 flex-1 min-w-0 text-[14px]">
                <button
                  type="button"
                  onClick={() => selectSection(activeLocation.course.id, activeLocation.section.id)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors truncate max-w-[45%] min-w-0 cursor-pointer"
                  title="查看本小节下的全部对话"
                >
                  {activeLocation.section.code} {activeLocation.section.title}
                </button>
                <span className="text-[var(--text-muted)] opacity-45 shrink-0">/</span>
                <div className="relative min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSiblingDropdownOpen((v) => !v)}
                    className="px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] max-w-full min-w-0 overflow-hidden cursor-pointer"
                  >
                    <span className="truncate min-w-0">{activeThread.title}</span>
                    {siblingThreads.length > 1 && (
                      <span className="text-[12px] text-[var(--text-muted)] font-normal shrink-0">
                        ({siblingThreads.findIndex((t) => t.id === activeThread.id) + 1}/{siblingThreads.length})
                      </span>
                    )}
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </button>

                  {siblingDropdownOpen && (
                    <div className="absolute left-0 top-full mt-1.5 w-[340px] z-40 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5">
                      <div className="px-2.5 py-1 text-[12px] text-[var(--text-muted)]">
                        {activeLocation.section.code} {activeLocation.section.title} · 本节对话
                      </div>
                      {siblingThreads.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => selectThread(st.id)}
                          className={`w-full px-2.5 py-2 rounded-lg text-left text-[13.5px] truncate cursor-pointer ${
                            st.id === activeThread.id ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {st.title}
                        </button>
                      ))}
                      <div className="pt-1 mt-1 border-t border-[var(--border-subtle)]">
                        <button type="button" onClick={() => selectSection(activeLocation.course.id, activeLocation.section.id)} className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer">
                          <Plus className="w-3.5 h-3.5" />在本节新建对话...
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : viewMode === 'section' && activeLocation ? (
              <div className="text-[14px] text-[var(--text-secondary)] font-medium truncate">
                {activeLocation.chapter.code} · {activeLocation.section.code} {activeLocation.section.title}
              </div>
            ) : (
              <span className="text-[14px] font-medium truncate">{activeThread?.title ?? 'Chatbase'}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {viewMode === 'thread' && activeThread?.originals?.map(({ provider, url }) => (
              <a key={provider} href={url} target="_blank" rel="noopener noreferrer"
                onClick={(event) => {
                  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  sidebarActions.openOriginal(activeThread.id, { provider, url });
                }}
                title={`打开 ${PROVIDER_META[provider].shortLabel} 原对话`}
                aria-label={`打开 ${PROVIDER_META[provider].shortLabel} 原对话`}
                className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
                <ExternalLink size={15} />
                <span className="hidden sm:inline">{activeThread.originals?.length === 1 ? '原对话' : PROVIDER_META[provider].shortLabel}</span>
              </a>
            ))}
            {viewMode === 'thread' && activeThread && (
              <button
                type="button"
                onClick={() => {
                  if (sideChatOpen && rightTab === 'sidechat') setSideChatOpen(false);
                  else { setSideChatOpen(true); setRightTab('sidechat'); }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                  sideChatOpen && rightTab === 'sidechat' ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
                title="开启旁路对话 (Side chat)"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Side chat</span>
                {(activeThread.sideChatMessages?.length ?? 0) > 0 && <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />}
              </button>
            )}

            {viewMode === 'thread' && activeThread?.messages.some((m) => !!m.visualWidget?.kind) && !pinnedWidgetId && (
              <button
                type="button"
                onClick={() => {
                  const w = activeThread.messages.find((m) => !!m.visualWidget?.kind)?.visualWidget;
                  if (w) { setPinnedWidgetId(w.id); setRightTab('visual'); }
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                title="将交互示意图钉选在右侧伴读"
              >
                <Layers className="w-3.5 h-3.5 text-teal-400" />伴读示意图
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !darkMode;
                setDarkMode(next);
                document.documentElement.classList.toggle('dark', next);
              }}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              title={darkMode ? '切换浅色外观' : '切换深色外观'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0">
          {viewMode === 'section' && activeLocation ? (
            <SectionHubView
              course={activeLocation.course}
              chapter={activeLocation.chapter}
              section={activeLocation.section}
              threads={threads.filter((t) => t.sectionId === activeLocation.section.id)}
              modelPicker={modelPicker}
              onSelectThread={selectThread}
              onCreateThreadWithMessage={createSectionThread}
            />
          ) : activeThread ? (
            <ConversationView
              key={activeThread.id}
              thread={activeThread}
              courses={courses}
              materials={materials.filter((file) => file.courseId === activeThread.courseId)}
              onMove={(parentId) => sidebarActions.moveNode('thread', activeThread.id, parentId)}
              stream={streams[threadId + '/main']}
              failedDraft={failedDraft?.id === threadId && !activeThread.messages.length ? failedDraft.text : undefined}
              modelPicker={modelPicker}
              onRecapture={(messageId) => run('recapture', { threadId, messageId })}
              onCompare={(content, models) => run('compare', { threadId, content, temporary: temporary(), ...models })}
              pinnedWidgetId={pinnedWidgetId}
              onTogglePinWidget={(wId) => {
                if (pinnedWidgetId === wId) setPinnedWidgetId(null);
                else { setPinnedWidgetId(wId); setRightTab('visual'); }
              }}
              onSaveMessageEdit={(messageId, editedContent) => run('update_message_content', { threadId, messageId, editedContent })}
              onResetMessageEdit={(messageId) => void run('update_message_content', { threadId, messageId, editedContent: null })}
              onToggleMessageContext={(messageId) =>
                void run('set_message_context_flag', {
                  threadId,
                  messageId,
                  includedInContext: !activeThread.messages.find((m) => m.id === messageId)?.includedInContext,
                })
              }
              onSetMessagesContext={(messageIds, includedInContext) => run('set_message_context_flag', { threadId, messageIds, includedInContext })}
              onOpenSideChatWithQuote={openSideWithQuote}
              onSendMessage={sendMain}
              onAdoptArenaReply={(params) => run('adopt', { threadId, ...params })}
            />
          ) : (
            <button className="p-5" onClick={() => sidebarActions.newQuickChat()}>新聊天</button>
          )}
        </div>
      </main>

      <RightDrawer
        key={activeThreadId}
        width={rightPanel.width}
        onStartResize={rightPanel.startResize}
        onResetWidth={rightPanel.resetWidth}
        stream={streams[threadId + '/side']}
        openSideChat={sideChatOpen}
        sideChatTurns={activeThread?.sideChatMessages ?? []}
        sideChatQuote={sideChatQuote}
        pinnedWidget={pinnedWidgetData}
        activeTab={rightTab}
        modelPicker={modelPicker}
        onChangeTab={setRightTab}
        onSendSideChat={sendSide}
        onClearSideChat={async () => { if (await run('clear_side', { threadId })) setSideChatQuote(null); }}
        onClearQuote={() => setSideChatQuote(null)}
        onPromoteSideChatToThread={async () => { const res = await run('promote_side', { threadId }); if (res) openNew(res.id); }}
        onPinTurnAsAnnotation={(messageId, anchorText, note) => void run('upsert_inline_annotation', { threadId, messageId, anchorText, note })}
        onCloseSideChat={() => setSideChatOpen(false)}
        onUnpinWidget={() => setPinnedWidgetId(null)}
      />

      <HierarchyDialog config={hierarchyModal} onClose={() => setHierarchyModal(null)} />
      <McpModal open={mcpModalOpen} onClose={() => setMcpModalOpen(false)} />
    </div>
  );
}
