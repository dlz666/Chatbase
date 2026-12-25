import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Layers, MessageSquarePlus, Moon, PanelLeft, Plus, Sun } from 'lucide-react';
import { ConversationView } from './components/ConversationView';
import { HierarchyDialog, HierarchyModalConfig } from './components/HierarchyDialog';
import { McpModal } from './components/McpModal';
import {
  SelectedModelsMap,
  SelectedThinkingLevelsMap,
  SyncedModelsMap,
  WebProviderId,
} from './components/ModelSelector';
import { RightDrawer, SideChatContextQuote } from './components/RightDrawer';
import { SectionHubView } from './components/SectionHubView';
import { Sidebar } from './components/Sidebar';
import { api, useKnowledgeBase } from './api';
import type { ModelListResult } from '../../../shared/bridge';
import {
  AIProviderId,
  ChapterNode,
  ConversationThread,
  CourseNode,
  SectionNode,
} from './types/study';

const DEFAULT_SIDEBAR_WIDTH = 280;
const MIN_SIDEBAR_WIDTH = 216;
const MAX_SIDEBAR_WIDTH = 480;

const DEFAULT_RIGHT_DRAWER_WIDTH = 420;
const MIN_RIGHT_DRAWER_WIDTH = 320;
const MAX_RIGHT_DRAWER_WIDTH = 820;

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('chatbase-sidebar-width'));
    return saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH ? saved : DEFAULT_SIDEBAR_WIDTH;
  });
  const [rightDrawerWidth, setRightDrawerWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('chatbase-right-drawer-width'));
    return saved >= MIN_RIGHT_DRAWER_WIDTH && saved <= MAX_RIGHT_DRAWER_WIDTH
      ? saved
      : DEFAULT_RIGHT_DRAWER_WIDTH;
  });
  const isResizingRef = useRef(false);
  const isResizingRightRef = useRef(false);

  const { courses, threads, run, streams, online, bridgeVersion, error, setError } =
    useKnowledgeBase();
  const [activeCourseId, setActiveCourseId] = useState<string>('course-em');
  const [activeSectionId, setActiveSectionId] = useState<string | null>('sec-5-2');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => localStorage.getItem('chatbase-thread') ?? 'th-5-2-concept'
  );
  const [viewMode, setViewMode] = useState<'thread' | 'section'>('thread');
  const [siblingDropdownOpen, setSiblingDropdownOpen] = useState(false);

  // Side chat + Pinned Diagram right panel states
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const [sideChatQuote, setSideChatQuote] = useState<SideChatContextQuote | null>(null);
  const [pinnedWidgetId, setPinnedWidgetId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'sidechat' | 'visual'>('sidechat');
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [hierarchyModal, setHierarchyModal] = useState<HierarchyModalConfig | null>(null);

  // Per-provider conversation model & thinking-level selection + synced live webpage models
  const [selectedModels, setSelectedModels] = useState<SelectedModelsMap>(() => {
    try {
      return JSON.parse(localStorage.getItem('chatbase-selected-models') || '{}');
    } catch {
      return {};
    }
  });
  const [selectedThinkingLevels, setSelectedThinkingLevels] = useState<SelectedThinkingLevelsMap>(
    () => {
      try {
        return JSON.parse(localStorage.getItem('chatbase-thinking-levels') || '{}');
      } catch {
        return {};
      }
    }
  );
  const [syncedModels, setSyncedModels] = useState<SyncedModelsMap>(() => {
    try {
      return JSON.parse(localStorage.getItem('chatbase-synced-models') || '{}');
    } catch {
      return {};
    }
  });
  const [syncingModelProvider, setSyncingModelProvider] = useState<WebProviderId | null>(null);
  const [modelSyncErrors, setModelSyncErrors] = useState<Partial<Record<WebProviderId, string>>>(
    {}
  );

  useEffect(() => {
    localStorage.setItem('chatbase-selected-models', JSON.stringify(selectedModels));
  }, [selectedModels]);

  useEffect(() => {
    localStorage.setItem('chatbase-thinking-levels', JSON.stringify(selectedThinkingLevels));
  }, [selectedThinkingLevels]);

  useEffect(() => {
    localStorage.setItem('chatbase-synced-models', JSON.stringify(syncedModels));
  }, [syncedModels]);

  const handleSelectModel = useCallback((provider: WebProviderId, model?: string) => {
    setSelectedModels((prev) => {
      const next = { ...prev };
      if (model) next[provider] = model;
      else delete next[provider];
      return next;
    });
  }, []);

  const handleSelectThinkingLevel = useCallback((provider: WebProviderId, level?: string) => {
    setSelectedThinkingLevels((prev) => {
      const next = { ...prev };
      if (level) next[provider] = level;
      else delete next[provider];
      return next;
    });
  }, []);

  const handleSyncModels = useCallback(async (provider: WebProviderId) => {
    setSyncingModelProvider(provider);
    setModelSyncErrors((prev) => ({ ...prev, [provider]: undefined }));
    try {
      const result = await api<ModelListResult>('models', { provider });
      setSyncedModels((prev) => ({
        ...prev,
        [provider]: {
          current: result.current,
          currentThinkingLevel: result.currentThinkingLevel,
          models: result.models,
          thinkingLevels: result.thinkingLevels,
          syncedAt: Date.now(),
        },
      }));
      if (!result.models.length) {
        setModelSyncErrors((prev) => ({
          ...prev,
          [provider]: '未在网页读取到下拉模型项，请确认对应网页标签已加载并登录',
        }));
      }
    } catch (e) {
      setModelSyncErrors((prev) => ({
        ...prev,
        [provider]: e instanceof Error ? e.message : '同步模型列表失败',
      }));
    } finally {
      setSyncingModelProvider((cur) => (cur === provider ? null : cur));
    }
  }, []);

  // Left-right drag resize handlers for Sidebar & RightDrawer (Side chat)
  const handleStartResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const handleStartRightResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRightRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (isResizingRef.current) {
        const clamped = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, e.clientX));
        setSidebarWidth(clamped);
      } else if (isResizingRightRef.current) {
        const dynamicMax = Math.min(
          MAX_RIGHT_DRAWER_WIDTH,
          Math.max(MIN_RIGHT_DRAWER_WIDTH, window.innerWidth - 360)
        );
        const clamped = Math.min(
          dynamicMax,
          Math.max(MIN_RIGHT_DRAWER_WIDTH, window.innerWidth - e.clientX)
        );
        setRightDrawerWidth(clamped);
      }
    };
    const onMouseUp = () => {
      if (!isResizingRef.current && !isResizingRightRef.current) return;
      isResizingRef.current = false;
      isResizingRightRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    const onWindowResize = () => {
      const dynamicMax = Math.min(
        MAX_RIGHT_DRAWER_WIDTH,
        Math.max(MIN_RIGHT_DRAWER_WIDTH, window.innerWidth - 360)
      );
      setRightDrawerWidth((w) => Math.min(dynamicMax, Math.max(MIN_RIGHT_DRAWER_WIDTH, w)));
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('resize', onWindowResize);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('resize', onWindowResize);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('chatbase-sidebar-width', String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem('chatbase-right-drawer-width', String(rightDrawerWidth));
  }, [rightDrawerWidth]);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
  };

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  useEffect(() => {
    if (activeThread) {
      localStorage.setItem('chatbase-thread', activeThread.id);
      if (activeThread.courseId) setActiveCourseId(activeThread.courseId);
    }
  }, [activeThread?.id, activeThread?.courseId]);

  const activeLocation = useMemo(() => {
    const targetSecId =
      viewMode === 'section' ? activeSectionId : (activeThread?.sectionId ?? activeSectionId);

    for (const c of courses) {
      for (const ch of c.chapters) {
        for (const sec of ch.sections) {
          if (sec.id === targetSecId) {
            return { course: c, chapter: ch, section: sec };
          }
        }
      }
    }
    const fallbackCourse = courses.find((c) => c.id === activeCourseId) ?? courses[0];
    const fallbackChapter = fallbackCourse?.chapters[0] ?? {
      id: 'ch-empty',
      code: '第一章',
      title: '未命名章节',
      sections: [],
    };
    const fallbackSection = fallbackChapter.sections[0] ?? {
      id: 'sec-empty',
      code: '1.1',
      title: '未命名小节',
      description: '',
    };
    return {
      course: fallbackCourse,
      chapter: fallbackChapter,
      section: fallbackSection,
    };
  }, [courses, activeCourseId, activeSectionId, activeThread, viewMode]);

  const siblingThreads = useMemo(() => {
    const secId = viewMode === 'section' ? activeLocation.section.id : activeThread?.sectionId;
    if (!secId) return [];
    return threads.filter((t) => t.sectionId === secId);
  }, [threads, activeLocation, activeThread, viewMode]);

  const pinnedWidgetData = useMemo(() => {
    if (!pinnedWidgetId || !activeThread) return null;
    for (const m of activeThread.messages) {
      if (m.visualWidget?.id === pinnedWidgetId) {
        return m.visualWidget;
      }
    }
    return null;
  }, [pinnedWidgetId, activeThread]);

  const handleSelectSection = (courseId: string, sectionId: string) => {
    setActiveCourseId(courseId);
    setActiveSectionId(sectionId);
    setViewMode('section');
    setSiblingDropdownOpen(false);
    setPinnedWidgetId(null);
    setSideChatOpen(false);
    setSideChatQuote(null);
  };

  const handleSelectThread = (threadId: string) => {
    const target = threads.find((t) => t.id === threadId);
    if (!target) return;
    setActiveThreadId(threadId);
    if (target.courseId) setActiveCourseId(target.courseId);
    if (target.sectionId) setActiveSectionId(target.sectionId);
    setViewMode('thread');
    setSiblingDropdownOpen(false);
    setPinnedWidgetId(null);
    setSideChatQuote(null);
  };

  const handleTogglePinThread = (id: string) => run('pin', { kind: 'thread', id });
  const handleTogglePinSection = (id: string) => run('pin', { kind: 'section', id });
  function folder(
    level: 'course' | 'chapter' | 'section',
    parentId?: string,
    item?: CourseNode | ChapterNode | SectionNode,
    initialCode = ''
  ) {
    const label = { course: '课程', chapter: '章节', section: '小节' }[level];
    setHierarchyModal({
      title: (item ? '编辑' : '新建') + label,
      nameLabel: label + '名称',
      initialName: item?.title ?? '',
      codeLabel: level === 'course' ? undefined : label + '编号',
      initialCode: item && 'code' in item ? item.code : initialCode,
      descLabel: level === 'chapter' ? undefined : label + '说明（选填）',
      initialDesc:
        item && 'subtitle' in item
          ? item.subtitle
          : item && 'description' in item
            ? item.description
            : '',
      onConfirm: async ({ name, code, desc }) => {
        const input = { level, parentId, id: item?.id, title: name, code, description: desc };
        if (!item && level !== 'section') {
          const created = await run<{ courseId: string; sectionId: string }>(
            'create_folder',
            input
          );
          if (created) handleSelectSection(created.courseId, created.sectionId);
        } else {
          const result = await run('create_or_update_hierarchy', input);
          const course = courses.find((c) => c.chapters.some((ch) => ch.id === parentId));
          if (!item && result && course) handleSelectSection(course.id, result.id);
        }
      },
    });
  }
  const handleCreateCourse = () => folder('course');
  const handleEditCourse = (c: CourseNode) => folder('course', undefined, c);
  const handleCreateChapter = (c: CourseNode) =>
    folder('chapter', c.id, undefined, '第' + (c.chapters.length + 1) + '章');
  const handleEditChapter = (c: CourseNode, ch: ChapterNode) => folder('chapter', c.id, ch);
  const handleCreateSection = (_: CourseNode, ch: ChapterNode) =>
    folder('section', ch.id, undefined, String(ch.sections.length + 1));
  const handleEditSection = (_: CourseNode, ch: ChapterNode, s: SectionNode) =>
    folder('section', ch.id, s);
  const handleDeleteCourse = (id: string) => run('delete', { kind: 'course', id });
  const handleDeleteChapter = (_: string, id: string) => run('delete', { kind: 'chapter', id });
  const handleDeleteSection = (_: string, id: string) => run('delete', { kind: 'section', id });
  const handleDeleteThread = async (id: string) => {
    if ((await run('delete', { kind: 'thread', id })) && id === activeThreadId) {
      setActiveThreadId(threads.find((t) => t.id !== id)?.id ?? null);
      setSideChatQuote(null);
      setSideChatOpen(false);
    }
  };
  const handleMoveChapterToCourse = (id: string, _: string, targetParentId: string) =>
    run('move_node', { kind: 'chapter', id, targetParentId });
  const handleMoveSectionToChapter = (id: string, _: string, __: string, targetParentId: string) =>
    run('move_node', { kind: 'section', id, targetParentId });
  const handleMoveThreadToSection = (id: string, _: string | null, targetParentId: string | null) =>
    run('move_node', { kind: 'thread', id, targetParentId });
  const handleRenameThread = (t: ConversationThread) =>
    setHierarchyModal({
      title: '编辑对话标题',
      nameLabel: '对话标题',
      initialName: t.title,
      onConfirm: ({ name }) => run('rename', { threadId: t.id, title: name }),
    });

  function openNew(id: string) {
    setFailedDraft(null);
    setActiveThreadId(id);
    setViewMode('thread');
    setSideChatOpen(false);
    setSideChatQuote(null);
    setPinnedWidgetId(null);
  }
  const handleCreateQuickChat = async () => {
    const result = await run('create_thread', { sectionId: null, title: '新聊天' });
    if (result) openNew(result.id);
  };
  const temporary = () => localStorage.getItem('chatbase-temporary') === 'true';
  const [failedDraft, setFailedDraft] = useState<{ id: string; text: string } | null>(null);
  const handleCreateSectionThread = async ({
    sectionId,
    provider,
    model,
    thinkingLevel,
    prompt,
  }: {
    sectionId: string;
    provider: WebProviderId;
    model?: string;
    thinkingLevel?: string;
    prompt: string;
  }) => {
    const result = await run('create_thread', { sectionId, title: prompt.slice(0, 26) });
    if (result) {
      openNew(result.id);
      if (
        !(await run('send', {
          threadId: result.id,
          provider,
          model,
          thinkingLevel,
          content: prompt,
          temporary: temporary(),
        }))
      )
        setFailedDraft({ id: result.id, text: prompt });
    }
  };
  const threadId = activeThreadId;
  const handleSaveMessageEdit = (messageId: string, editedContent: string | null) =>
    run('update_message_content', { threadId, messageId, editedContent });
  const handleResetMessageEdit = (messageId: string) => handleSaveMessageEdit(messageId, null);
  const handleToggleMessageContext = (messageId: string) =>
    run('set_message_context_flag', {
      threadId,
      messageId,
      includedInContext: !activeThread?.messages.find((m) => m.id === messageId)?.includedInContext,
    });
  const handleSetMessagesContext = async (messageIds: string[], includedInContext: boolean) => {
    for (const messageId of messageIds) {
      await run('set_message_context_flag', { threadId, messageId, includedInContext });
    }
  };
  type Question = {
    content: string;
    provider: AIProviderId;
    model?: string;
    thinkingLevel?: string;
    quote?: SideChatContextQuote | null;
  };
  const handleSendMessageInThread = (params: Question) =>
    run('send', { threadId, ...params, temporary: temporary() });
  const handleSendSideChat = (params: Question) =>
    run('send', { threadId, ...params, side: true, temporary: temporary() });
  const handleAdoptArenaReply = (params: {
    prompt: string;
    chosenContent: string;
    provider: AIProviderId;
    model?: string;
  }) => run('adopt', { threadId, ...params });

  const handleOpenSideChatWithQuote = (
    messageId: string,
    selectedText: string,
    initialPrompt?: string
  ) => {
    const quoteObj = selectedText === '当前主对话上下文' ? null : { messageId, text: selectedText };
    setSideChatQuote(quoteObj);
    setSideChatOpen(true);
    setRightTab('sidechat');

    if (initialPrompt) {
      return handleSendSideChat({
        content: initialPrompt,
        provider: 'chatgpt-web',
        model: selectedModels['chatgpt-web'],
        thinkingLevel: selectedThinkingLevels['chatgpt-web'],
        quote: quoteObj,
      });
    }
  };

  const handleClearSideChat = async () => {
    if (await run('clear_side', { threadId })) setSideChatQuote(null);
  };
  const handlePromoteSideChatToThread = async () => {
    const result = await run('promote_side', { threadId });
    if (result) openNew(result.id);
  };
  const handlePinTurnAsAnnotation = (messageId: string, anchorText: string, note: string) =>
    run('upsert_inline_annotation', { threadId, messageId, anchorText, note });

  if (!courses.length)
    return (
      <div className="p-4 text-sm">
        {error || (online ? '正在载入知识库…' : '正在连接本地服务 127.0.0.1:4318…')}
      </div>
    );
  return (
    <div className="h-screen w-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {(!online || error) && (
        <button
          role="alert"
          onClick={() => setError('')}
          className="fixed top-12 left-1/2 -translate-x-1/2 z-[80] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-xl rounded-xl p-3 text-sm"
        >
          {online ? error : '本地服务已断开，正在重连…'}
        </button>
      )}
      {/* Left Resizable Codex-style Sidebar */}
      {sidebarOpen && (
        <Sidebar
          bridgeVersion={bridgeVersion}
          width={sidebarWidth}
          onStartResize={handleStartResize}
          onResetWidth={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
          courses={courses}
          activeCourseId={activeCourseId}
          threads={threads}
          activeSectionId={activeSectionId}
          activeThreadId={activeThreadId}
          viewMode={viewMode}
          onSelectSection={handleSelectSection}
          onSelectThread={handleSelectThread}
          onNewQuickChat={handleCreateQuickChat}
          onNewSectionThread={handleSelectSection}
          onTogglePinThread={handleTogglePinThread}
          onTogglePinSection={handleTogglePinSection}
          onCreateCourse={handleCreateCourse}
          onEditCourse={handleEditCourse}
          onDeleteCourse={handleDeleteCourse}
          onCreateChapter={handleCreateChapter}
          onEditChapter={handleEditChapter}
          onMoveChapterToCourse={handleMoveChapterToCourse}
          onDeleteChapter={handleDeleteChapter}
          onCreateSection={handleCreateSection}
          onEditSection={handleEditSection}
          onMoveSectionToChapter={handleMoveSectionToChapter}
          onDeleteSection={handleDeleteSection}
          onRenameThread={handleRenameThread}
          onMoveThreadToSection={handleMoveThreadToSection}
          onDeleteThread={handleDeleteThread}
          onOpenMcpModal={() => setMcpModalOpen(true)}
          onCollapse={() => setSidebarOpen(false)}
        />
      )}

      {/* Center Main Workspace */}
      <main className="flex-1 min-w-0 h-full flex flex-col bg-[var(--bg-canvas)]">
        <header className="h-12 px-4 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] shrink-0 select-none">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="p-2 -ml-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                title="展开侧边栏"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            {viewMode === 'thread' && activeThread?.sectionId ? (
              <div className="flex items-center gap-1.5 flex-1 min-w-0 text-[14px]">
                <button
                  type="button"
                  onClick={() =>
                    handleSelectSection(activeLocation.course.id, activeLocation.section.id)
                  }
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
                    className="px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] max-w-full min-w-0 overflow-hidden transition-colors cursor-pointer"
                  >
                    <span className="truncate min-w-0">{activeThread.title}</span>
                    {siblingThreads.length > 1 && (
                      <span className="text-[12px] text-[var(--text-muted)] font-normal shrink-0">
                        ({siblingThreads.findIndex((t) => t.id === activeThread.id) + 1}/
                        {siblingThreads.length})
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
                          onClick={() => handleSelectThread(st.id)}
                          className={`w-full px-2.5 py-2 rounded-lg text-left text-[13.5px] truncate transition-colors cursor-pointer ${
                            st.id === activeThread.id
                              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {st.title}
                        </button>
                      ))}

                      <div className="pt-1 mt-1 border-t border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectSection(activeLocation.course.id, activeLocation.section.id)
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          在本节新建对话...
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : viewMode === 'thread' && activeThread ? (
              <div className="flex items-center gap-2 text-[14px] min-w-0">
                <span className="font-medium truncate">{activeThread.title}</span>
              </div>
            ) : (
              <div className="text-[14px] text-[var(--text-secondary)] font-medium truncate">
                {activeLocation.chapter.code} · {activeLocation.section.code}{' '}
                {activeLocation.section.title}
              </div>
            )}
          </div>

          {/* Top-right Controls: Side chat (sole button entrance) + Pin Diagram + Theme */}
          <div className="flex items-center gap-1.5 shrink-0">
            {viewMode === 'thread' && activeThread && (
              <button
                type="button"
                onClick={() => {
                  if (sideChatOpen && rightTab === 'sidechat') {
                    setSideChatOpen(false);
                  } else {
                    setSideChatOpen(true);
                    setRightTab('sidechat');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                  sideChatOpen && rightTab === 'sidechat'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
                title="开启临时旁路对话 (Side chat)"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Side chat</span>
                {(activeThread.sideChatMessages?.length ?? 0) > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
                )}
              </button>
            )}

            {viewMode === 'thread' &&
              activeThread?.messages.some((m) => !!m.visualWidget) &&
              !pinnedWidgetId && (
                <button
                  type="button"
                  onClick={() => {
                    const msgWithVis = activeThread.messages.find((m) => !!m.visualWidget);
                    if (msgWithVis?.visualWidget) {
                      setPinnedWidgetId(msgWithVis.visualWidget.id);
                      setRightTab('visual');
                    }
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  title="将交互示意图钉选在右侧伴读"
                >
                  <Layers className="w-3.5 h-3.5 text-teal-400" />
                  <span>伴读示意图</span>
                </button>
              )}

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              title={darkMode ? '切换浅色外观' : '切换深色外观'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0">
          {viewMode === 'section' && activeLocation.section.id !== 'sec-empty' ? (
            <SectionHubView
              course={activeLocation.course}
              chapter={activeLocation.chapter}
              section={activeLocation.section}
              threads={threads.filter((t) => t.sectionId === activeLocation.section.id)}
              selectedModels={selectedModels}
              selectedThinkingLevels={selectedThinkingLevels}
              syncedModels={syncedModels}
              syncingModelProvider={syncingModelProvider}
              modelSyncErrors={modelSyncErrors}
              onSelectModel={handleSelectModel}
              onSelectThinkingLevel={handleSelectThinkingLevel}
              onSyncModels={handleSyncModels}
              onSelectThread={handleSelectThread}
              onCreateThreadWithMessage={handleCreateSectionThread}
            />
          ) : activeThread ? (
            <ConversationView
              key={activeThread.id}
              thread={activeThread}
              stream={streams[threadId + '/main']}
              failedDraft={
                failedDraft?.id === threadId && !activeThread.messages.length
                  ? failedDraft?.text
                  : undefined
              }
              selectedModels={selectedModels}
              selectedThinkingLevels={selectedThinkingLevels}
              syncedModels={syncedModels}
              syncingModelProvider={syncingModelProvider}
              modelSyncErrors={modelSyncErrors}
              onSelectModel={handleSelectModel}
              onSelectThinkingLevel={handleSelectThinkingLevel}
              onSyncModels={handleSyncModels}
              onRecapture={(messageId) => run('recapture', { threadId, messageId })}
              onCompare={(content, models) =>
                run('compare', {
                  threadId,
                  content,
                  temporary: temporary(),
                  chatgptModel: models?.chatgptModel,
                  geminiModel: models?.geminiModel,
                  chatgptThinkingLevel: models?.chatgptThinkingLevel,
                  geminiThinkingLevel: models?.geminiThinkingLevel,
                })
              }
              pinnedWidgetId={pinnedWidgetId}
              onTogglePinWidget={(wId) => {
                if (pinnedWidgetId === wId) {
                  setPinnedWidgetId(null);
                } else {
                  setPinnedWidgetId(wId);
                  setRightTab('visual');
                }
              }}
              onSaveMessageEdit={handleSaveMessageEdit}
              onResetMessageEdit={handleResetMessageEdit}
              onToggleMessageContext={handleToggleMessageContext}
              onSetMessagesContext={handleSetMessagesContext}
              onOpenSideChatWithQuote={handleOpenSideChatWithQuote}
              onSendMessage={handleSendMessageInThread}
              onAdoptArenaReply={handleAdoptArenaReply}
            />
          ) : (
            <button className="p-5" onClick={handleCreateQuickChat}>
              新聊天
            </button>
          )}
        </div>
      </main>

      {/* Right Side Chat & Pinned Visual Panel */}
      <RightDrawer
        key={activeThreadId}
        width={rightDrawerWidth}
        onStartResize={handleStartRightResize}
        onResetWidth={() => setRightDrawerWidth(DEFAULT_RIGHT_DRAWER_WIDTH)}
        stream={streams[threadId + '/side']}
        openSideChat={sideChatOpen}
        sideChatTurns={activeThread?.sideChatMessages ?? []}
        sideChatQuote={sideChatQuote}
        pinnedWidget={pinnedWidgetData}
        activeTab={rightTab}
        selectedModels={selectedModels}
        selectedThinkingLevels={selectedThinkingLevels}
        syncedModels={syncedModels}
        syncingModelProvider={syncingModelProvider}
        modelSyncErrors={modelSyncErrors}
        onSelectModel={handleSelectModel}
        onSelectThinkingLevel={handleSelectThinkingLevel}
        onSyncModels={handleSyncModels}
        onChangeTab={setRightTab}
        onSendSideChat={handleSendSideChat}
        onClearSideChat={handleClearSideChat}
        onClearQuote={() => setSideChatQuote(null)}
        onPromoteSideChatToThread={handlePromoteSideChatToThread}
        onPinTurnAsAnnotation={handlePinTurnAsAnnotation}
        onCloseSideChat={() => setSideChatOpen(false)}
        onUnpinWidget={() => setPinnedWidgetId(null)}
      />

      {/* Hierarchy Edit / Create Modal */}
      <HierarchyDialog config={hierarchyModal} onClose={() => setHierarchyModal(null)} />

      {/* Pi MCP Config Sheet */}
      <McpModal open={mcpModalOpen} onClose={() => setMcpModalOpen(false)} />
    </div>
  );
}
