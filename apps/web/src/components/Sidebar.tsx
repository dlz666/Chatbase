import { api } from '../api';
import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Layers,
  List,
  ListFilter,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  SquarePen,
  Terminal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  ChapterNode,
  ConversationThread,
  CourseNode,
  SectionNode,
  TimeBucket,
} from '../types/study';

export type ContextMenuTarget =
  | { kind: 'course'; course: CourseNode }
  | { kind: 'chapter'; course: CourseNode; chapter: ChapterNode }
  | {
      kind: 'section';
      course: CourseNode;
      chapter: ChapterNode;
      section: SectionNode;
    }
  | { kind: 'thread'; thread: ConversationThread };

interface FloatingMenuState {
  target: ContextMenuTarget;
  x: number;
  y: number;
}

interface SidebarProps {
  bridgeVersion:string|null;
  width: number;
  onStartResize: (e: React.MouseEvent) => void;
  onResetWidth: () => void;
  courses: CourseNode[];
  activeCourseId: string;
  threads: ConversationThread[];
  activeSectionId: string | null;
  activeThreadId: string | null;
  viewMode: 'thread' | 'section';
  onSelectSection: (courseId: string, sectionId: string) => void;
  onSelectThread: (threadId: string) => void;
  onNewQuickChat: () => void;
  onNewSectionThread: (courseId: string, sectionId: string) => void;
  // Hierarchy & CRUD operations from ··· menus
  onTogglePinThread: (threadId: string) => void;
  onTogglePinSection: (sectionId: string) => void;
  onCreateCourse: () => void;
  onEditCourse: (course: CourseNode) => void;
  onDeleteCourse: (courseId: string) => void;
  onCreateChapter: (course: CourseNode) => void;
  onEditChapter: (course: CourseNode, chapter: ChapterNode) => void;
  onMoveChapterToCourse: (
    chapterId: string,
    fromCourseId: string,
    toCourseId: string
  ) => void;
  onDeleteChapter: (courseId: string, chapterId: string) => void;
  onCreateSection: (course: CourseNode, chapter: ChapterNode) => void;
  onEditSection: (
    course: CourseNode,
    chapter: ChapterNode,
    section: SectionNode
  ) => void;
  onMoveSectionToChapter: (
    sectionId: string,
    fromChapterId: string,
    toCourseId: string,
    toChapterId: string
  ) => void;
  onDeleteSection: (chapterId: string, sectionId: string) => void;
  onRenameThread: (thread: ConversationThread) => void;
  onMoveThreadToSection: (
    threadId: string,
    courseId: string | null,
    sectionId: string | null
  ) => void;
  onDeleteThread: (threadId: string) => void;
  onOpenMcpModal: () => void;
  onCollapse: () => void;
}

const TIME_BUCKETS: TimeBucket[] = ['今天', '昨天', '本周早些时候'];

export function Sidebar({
  width,
  onStartResize,
  onResetWidth,
  courses,
  bridgeVersion,
  activeCourseId,
  threads,
  activeSectionId,
  activeThreadId,
  viewMode,
  onSelectSection,
  onSelectThread,
  onNewQuickChat,
  onNewSectionThread,
  onTogglePinThread,
  onTogglePinSection,
  onCreateCourse,
  onEditCourse,
  onDeleteCourse,
  onCreateChapter,
  onEditChapter,
  onMoveChapterToCourse,
  onDeleteChapter,
  onCreateSection,
  onEditSection,
  onMoveSectionToChapter,
  onDeleteSection,
  onRenameThread,
  onMoveThreadToSection,
  onDeleteThread,
  onOpenMcpModal,
  onCollapse,
}: SidebarProps) {
  const [timelineMode, setTimelineMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [bridgeInfoOpen, setBridgeInfoOpen] = useState(false);

  const [collapsedCourses, setCollapsedCourses] = useState<
    Record<string, boolean>
  >({
    'course-la': false,
  });
  const [collapsedChapters, setCollapsedChapters] = useState<
    Record<string, boolean>
  >({
    'ch-4': true,
  });
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({
    'sec-5-2': true,
    'sec-la-6-2': true,
  });

  const [floatingMenu, setFloatingMenu] = useState<FloatingMenuState | null>(
    null
  );
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);

  useEffect(() => {
    if (!floatingMenu) {
      setMoveSubmenuOpen(false);
      return;
    }
    const closeMenu = () => setFloatingMenu(null);
    window.addEventListener('mousedown', closeMenu);
    return () => window.removeEventListener('mousedown', closeMenu);
  }, [floatingMenu]);

  const openContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    target: ContextMenuTarget
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMoveSubmenuOpen(false);
    setFloatingMenu({
      target,
      x: Math.min(window.innerWidth - 220, rect.left - 4),
      y: Math.min(window.innerHeight - 230, rect.bottom + 6),
    });
  };

  const isMenuOpenFor = (kind: ContextMenuTarget['kind'], id: string) => {
    if (!floatingMenu || floatingMenu.target.kind !== kind) return false;
    if (floatingMenu.target.kind === 'course')
      return floatingMenu.target.course.id === id;
    if (floatingMenu.target.kind === 'chapter')
      return floatingMenu.target.chapter.id === id;
    if (floatingMenu.target.kind === 'section')
      return floatingMenu.target.section.id === id;
    if (floatingMenu.target.kind === 'thread')
      return floatingMenu.target.thread.id === id;
    return false;
  };

  const q = searchQuery.trim().toLowerCase();
  const [hits,setHits] = useState<Set<string>>(new Set());
  useEffect(() => {
    let current = true;
    setHits(new Set());
    if (!q) return;
    const timer = window.setTimeout(() => {
      api<{threadId:string}[]>('search_knowledge_base',{query:q,limit:200}).then(rows => {
        if (current) setHits(new Set(rows.map(r => r.threadId)));
      }).catch(() => {});
    },150);
    return () => {current=false;clearTimeout(timer);};
  },[q,threads]);
  const matchesThread = (t:ConversationThread) => !q || hits.has(t.id) || t.title.toLowerCase().includes(q);
  const pinnedThreads = threads.filter((t) => t.pinned);
  const pinnedSections: {
    course: CourseNode;
    chapter: ChapterNode;
    section: SectionNode;
  }[] = courses.flatMap((course) =>
    course.chapters.flatMap((chapter) =>
      chapter.sections
        .filter((s) => s.pinned)
        .map((section) => ({ course, chapter, section }))
    )
  );
  const unfiledThreads = threads.filter((t) => t.sectionId === null);

  const activeCourse =
    courses.find((c) => c.id === activeCourseId) ?? courses[0];

  const allChaptersFlat = courses.flatMap((c) =>
    c.chapters.map((ch) => ({ course: c, chapter: ch }))
  );
  const allSectionsFlat = courses.flatMap((c) =>
    c.chapters.flatMap((ch) =>
      ch.sections.map((sec) => ({ course: c, chapter: ch, section: sec }))
    )
  );

  const renderChatRow = (
    th: ConversationThread,
    options?: { indentClass?: string; keyPrefix?: string }
  ) => {
    const isActive = viewMode === 'thread' && activeThreadId === th.id;
    const menuOpen = isMenuOpenFor('thread', th.id);
    const indent = options?.indentClass ?? 'pl-3';

    return (
      <div
        key={`${options?.keyPrefix ?? 'row'}-${th.id}`}
        className={`relative group rounded-[10px] flex items-center transition-colors ${
          isActive
            ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]'
            : menuOpen
              ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectThread(th.id)}
          className={`flex-1 min-w-0 ${indent} pr-2 py-[7px] text-left text-[14px] leading-[20px] font-normal cursor-pointer`}
        >
          <span className="sidebar-fade-text block w-full">{th.title}</span>
        </button>

        <div
          className={`${
            menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          } pr-1.5 shrink-0 flex items-center transition-opacity`}
        >
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => openContextMenu(e, { kind: 'thread', thread: th })}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              menuOpen
                ? 'bg-white/[0.14] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]'
            }`}
            title="更多操作"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  const renderSectionFolder = (
    course: CourseNode,
    chapter: ChapterNode,
    section: SectionNode,
    keyPrefix = 'sec'
  ) => {
    const sectionThreads = threads.filter((t) => t.sectionId === section.id);
    const matches =
      !q ||
      section.title.toLowerCase().includes(q) ||
      section.code.toLowerCase().includes(q) ||
      sectionThreads.some(matchesThread);
    if (!matches) return null;

    const isSecSelected =
      viewMode === 'section' && activeSectionId === section.id;
    const hasActiveThread = sectionThreads.some(
      (t) => viewMode === 'thread' && t.id === activeThreadId
    );
    const isExpanded =
      !!q ||
      !!expandedSections[section.id] ||
      isSecSelected ||
      hasActiveThread;
    const menuOpen = isMenuOpenFor('section', section.id);

    return (
      <div key={`${keyPrefix}-${section.id}`} className="space-y-0.5">
        {/* Codex "📂 ADS   (···) 📝" Folder Row */}
        <div
          className={`group flex items-center justify-between pl-4 pr-1.5 py-[7px] rounded-[10px] text-[14px] leading-[20px] transition-colors ${
            isSecSelected
              ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]'
              : menuOpen
                ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setExpandedSections((prev) => ({
                ...prev,
                [section.id]: isSecSelected ? !isExpanded : true,
              }));
              onSelectSection(course.id, section.id);
            }}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
          >
            {isExpanded && sectionThreads.length > 0 ? (
              <FolderOpen className="w-[16px] h-[16px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
            ) : (
              <Folder className="w-[16px] h-[16px] stroke-[1.65] text-[var(--text-muted)] shrink-0" />
            )}
            <span className="sidebar-fade-text block w-full">
              {section.code} {section.title}
            </span>
          </button>

          {/* Right action buttons matching Codex screenshot: (···) + [SquarePen] */}
          <div
            className={`${
              menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            } flex items-center gap-0.5 shrink-0 transition-opacity`}
          >
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) =>
                openContextMenu(e, {
                  kind: 'section',
                  course,
                  chapter,
                  section,
                })
              }
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                menuOpen
                  ? 'bg-white/[0.14] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]'
              }`}
              title="小节操作"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedSections((prev) => ({
                  ...prev,
                  [section.id]: true,
                }));
                onNewSectionThread(course.id, section.id);
              }}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1] transition-colors cursor-pointer"
              title="在本节新建对话"
            >
              <SquarePen className="w-3.5 h-3.5 stroke-[1.75]" />
            </button>
          </div>
        </div>

        {/* Indented Conversations inside Section */}
        {isExpanded &&
          sectionThreads.filter(matchesThread).map((th) =>
            renderChatRow(th, {
              indentClass: 'pl-10',
              keyPrefix: `${keyPrefix}-th`,
            })
          )}
      </div>
    );
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className="relative shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none"
    >
      {/* Drag-to-resize vertical handle on right edge */}
      <div
        onMouseDown={onStartResize}
        onDoubleClick={onResetWidth}
        title="左右拖拽调整侧栏宽度（双击恢复默认）"
        className="absolute top-0 -right-[3px] bottom-0 w-[6px] z-30 cursor-col-resize group flex justify-center"
      >
        <div className="w-[2px] h-full bg-transparent group-hover:bg-white/20 group-active:bg-blue-400/60 transition-colors" />
      </div>

      {/* Codex-style Top Header Bar */}
      <div className="pt-3 pb-2 px-3 flex items-center justify-between shrink-0 relative">
        <button
          type="button"
          onClick={() => setAppMenuOpen((v) => !v)}
          className="px-2.5 py-1 -ml-1 rounded-[10px] bg-white/[0.04] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-1.5 text-[16.5px] font-semibold tracking-tight text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span>Chatbase</span>
          <ChevronDown className="w-4 h-4 text-[var(--text-muted)] stroke-[1.8]" />
        </button>

        {appMenuOpen && (
          <div className="absolute left-3 top-12 w-48 z-40 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 text-[13.5px]">
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                onCreateCourse();
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer"
            >
              新建课程...
            </button>
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                onCollapse();
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer"
            >
              收起侧边栏
            </button>
          </div>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTimelineMode((v) => !v)}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              timelineMode
                ? 'bg-[#1e2942] text-[#60a5fa]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
            }`}
            title={timelineMode ? '切回课程章节目录视图' : '按最近时间流筛选查看'}
          >
            <ListFilter className="w-[17px] h-[17px] stroke-[1.7]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery('');
            }}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
            }`}
            title="搜索对话与章节"
          >
            <Search className="w-[17px] h-[17px] stroke-[1.7]" />
          </button>
        </div>
      </div>

      {/* Expandable Search Input */}
      {searchOpen && (
        <div className="px-3 pb-2 shrink-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 pointer-events-none" />
            <input
              autoFocus
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索标题、正文、公式或小节..."
              className="w-full pl-8 pr-7 py-1.5 text-[13.5px] rounded-[10px] bg-[var(--bg-sidebar-hover)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Codex-style Primary Action Entries */}
      <div className="px-2 pb-2 space-y-0.5 shrink-0">
        <button
          type="button"
          onClick={onNewQuickChat}
          className="w-full px-3 py-[7px] rounded-[10px] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-3 text-[14px] text-[var(--text-sidebar)] transition-colors cursor-pointer"
        >
          <SquarePen className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>新聊天</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const sec =
              activeCourse.chapters[1]?.sections[1] ??
              activeCourse.chapters[0]?.sections[0];
            if (sec) onSelectSection(activeCourse.id, sec.id);
          }}
          className="w-full px-3 py-[7px] rounded-[10px] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-3 text-[14px] text-[var(--text-sidebar)] transition-colors cursor-pointer"
        >
          <Layers className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>课程空间</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setBridgeInfoOpen((v) => !v)}
            className="w-full px-3 py-[7px] rounded-[10px] hover:bg-[var(--bg-sidebar-hover)] flex items-center justify-between text-[14px] text-[var(--text-sidebar)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Wifi className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
              <span>网页桥接</span>
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">{bridgeVersion === null ? '未连接' : bridgeVersion ? '已连接' : '需重载'}</span>
          </button>

          {bridgeInfoOpen && (
            <div className="mx-2 mt-1 mb-1.5 px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-secondary)] space-y-1">
              <p>{bridgeVersion === null ? '请在 Chrome 或 Edge 中加载 apps/extension/dist。' : bridgeVersion ? '扩展 v'+bridgeVersion+' 已连接，发送时检查网页登录状态。' : '请在浏览器扩展管理页重新加载 Chatbase Web Bridge。'}</p>
              <label className="flex gap-2 mt-2">
                <input type="checkbox" defaultChecked={localStorage.getItem('chatbase-temporary')==='true'}
                  onChange={e=>localStorage.setItem('chatbase-temporary',String(e.target.checked))}/>
                新建 ChatGPT 会话时使用临时聊天
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenMcpModal}
          className="w-full px-3 py-[7px] rounded-[10px] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-3 text-[14px] text-[var(--text-sidebar)] transition-colors cursor-pointer"
        >
          <Terminal className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>Pi MCP</span>
        </button>
      </div>

      {/* Main Scrollable Knowledge Tree / Timeline */}
      <div className="flex-1 overflow-y-auto px-2 pb-6 space-y-4">
        {timelineMode ? (
          <>
            {(pinnedThreads.length > 0 || pinnedSections.length > 0) && (
              <div className="space-y-0.5 pt-2">
                <div className="px-3 pb-1 flex items-center justify-between text-[13px] font-medium text-[var(--text-muted)]">
                  <span>置顶</span>
                  <div className="flex items-center gap-2 opacity-80">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <Pin className="w-3.5 h-3.5 text-blue-400" />
                  </div>
                </div>
                {pinnedSections.map(({ course, chapter, section }) =>
                  renderSectionFolder(course, chapter, section, 'pin-tl-sec')
                )}
                {pinnedThreads
                  .filter(matchesThread)
                  .map((th) => renderChatRow(th, { keyPrefix: 'pin-tl' }))}
              </div>
            )}

            {TIME_BUCKETS.map((bucket) => {
              const items = threads.filter(
                (t) =>
                  !t.pinned &&
                  t.timeBucket === bucket &&
                  matchesThread(t)
              );
              if (items.length === 0) return null;
              return (
                <div key={bucket} className="space-y-0.5 pt-1">
                  <div className="px-3 pb-1 text-[13px] font-medium text-[var(--text-muted)]">
                    {bucket}
                  </div>
                  {items.map((th) => renderChatRow(th, { keyPrefix: 'tl' }))}
                </div>
              );
            })}
          </>
        ) : (
          <>
            {/* Pinned sections & threads */}
            {(pinnedThreads.length > 0 || pinnedSections.length > 0) && !q && (
              <div className="space-y-0.5 pt-2">
                <div className="px-3 pb-1 text-[13px] font-medium text-[var(--text-muted)]">
                  置顶
                </div>
                {pinnedSections.map(({ course, chapter, section }) =>
                  renderSectionFolder(course, chapter, section, 'pin-sec')
                )}
                {pinnedThreads.map((th) =>
                  renderChatRow(th, { keyPrefix: 'pin' })
                )}
              </div>
            )}

            {/* Courses -> Chapters -> Section Folders -> Conversations */}
            {courses.map((course) => {
              const isCourseCollapsed = !!collapsedCourses[course.id] && !q;
              const courseMenuOpen = isMenuOpenFor('course', course.id);

              return (
                <div key={course.id} className="space-y-1 pt-1.5">
                  {/* Larger, clearer Course Header (14.5px font-semibold) + (···) & (+) */}
                  <div
                    className={`group flex items-center justify-between pl-3 pr-1.5 py-[6px] rounded-[10px] transition-colors ${
                      courseMenuOpen
                        ? 'bg-[var(--bg-sidebar-hover)]'
                        : 'hover:bg-[var(--bg-sidebar-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCourses((prev) => ({
                          ...prev,
                          [course.id]: !prev[course.id],
                        }))
                      }
                      className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary)]/95 group-hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {isCourseCollapsed && (
                        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      )}
                      <span className="sidebar-fade-text block w-full">
                        {course.title}
                      </span>
                    </button>

                    <div
                      className={`${
                        courseMenuOpen
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      } flex items-center gap-0.5 shrink-0 transition-opacity`}
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) =>
                          openContextMenu(e, { kind: 'course', course })
                        }
                        className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          courseMenuOpen
                            ? 'bg-white/[0.14] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]'
                        }`}
                        title="课程操作"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollapsedCourses((prev) => ({
                            ...prev,
                            [course.id]: false,
                          }));
                          onCreateChapter(course);
                        }}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1] transition-colors cursor-pointer"
                        title="新建章节"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {!isCourseCollapsed && (
                    <div className="space-y-1">
                      {course.chapters.map((chapter) => {
                        const isChapCollapsed =
                          !!collapsedChapters[chapter.id] && !q;
                        const chapMenuOpen = isMenuOpenFor(
                          'chapter',
                          chapter.id
                        );

                        return (
                          <div key={chapter.id} className="space-y-0.5">
                            {/* Larger, clearer Chapter Row (14px font-medium) + (···) & (+) */}
                            <div
                              className={`group flex items-center justify-between pl-2.5 pr-1.5 py-[6.5px] rounded-[10px] transition-colors ${
                                chapMenuOpen
                                  ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]'
                                  : 'text-[var(--text-sidebar)]/90 hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedChapters((prev) => ({
                                    ...prev,
                                    [chapter.id]: !prev[chapter.id],
                                  }))
                                }
                                className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-[14px] leading-[20px] font-medium cursor-pointer"
                              >
                                {isChapCollapsed ? (
                                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                                )}
                                <span className="sidebar-fade-text block w-full">
                                  {chapter.code} · {chapter.title}
                                </span>
                              </button>

                              <div
                                className={`${
                                  chapMenuOpen
                                    ? 'opacity-100'
                                    : 'opacity-0 group-hover:opacity-100'
                                } flex items-center gap-0.5 shrink-0 transition-opacity`}
                              >
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) =>
                                    openContextMenu(e, {
                                      kind: 'chapter',
                                      course,
                                      chapter,
                                    })
                                  }
                                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    chapMenuOpen
                                      ? 'bg-white/[0.14] text-[var(--text-primary)]'
                                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]'
                                  }`}
                                  title="章节操作"
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCollapsedChapters((prev) => ({
                                      ...prev,
                                      [chapter.id]: false,
                                    }));
                                    onCreateSection(course, chapter);
                                  }}
                                  className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1] transition-colors cursor-pointer"
                                  title="在本章新建小节"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {!isChapCollapsed && (
                              <div className="space-y-0.5">
                                {chapter.sections.map((section) =>
                                  renderSectionFolder(course, chapter, section)
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Unfiled Conversations */}
            {unfiledThreads.length > 0 && (
              <div className="space-y-0.5 pt-1.5">
                <div className="px-3 pb-1 text-[13.5px] font-medium text-[var(--text-muted)]">
                  未归档
                </div>
                {unfiledThreads
                  .filter(matchesThread)
                  .map((th) => renderChatRow(th, { keyPrefix: 'unfiled' }))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Codex-style Fixed Floating ··· Context Popover (floats over sidebar boundary without clipping) */}
      {floatingMenu && (
        <div
          style={{
            left: `${floatingMenu.x}px`,
            top: `${floatingMenu.y}px`,
          }}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-50 min-w-[196px] rounded-[16px] bg-[var(--bg-elevated)]/96 backdrop-blur-xl border border-[var(--border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.55)] p-1.5 text-[14px] text-[var(--text-primary)]"
        >
          {floatingMenu.target.kind === 'section' && (() => {
            const { course, chapter, section } = floatingMenu.target;
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinSection(section.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Pin className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>{section.pinned ? '取消置顶小节' : '置顶小节'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onEditSection(course, chapter, section);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>编辑小节</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <div className="relative">
                  <button
                    type="button"
                    onMouseEnter={() => setMoveSubmenuOpen(true)}
                    onClick={() => setMoveSubmenuOpen((v) => !v)}
                    className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <List className="w-4 h-4 text-[var(--text-secondary)]" />
                      <span>移至章节</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </button>

                  {moveSubmenuOpen && (
                    <div className="absolute left-full top-0 ml-1.5 w-[220px] max-h-64 overflow-y-auto rounded-[16px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5">
                      {allChaptersFlat.map((item) => (
                        <button
                          key={item.chapter.id}
                          type="button"
                          disabled={item.chapter.id === chapter.id}
                          onClick={() => {
                            onMoveSectionToChapter(
                              section.id,
                              chapter.id,
                              item.course.id,
                              item.chapter.id
                            );
                            setFloatingMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-[9px] text-left text-[13px] hover:bg-[var(--bg-active)] disabled:opacity-35 truncate cursor-pointer"
                        >
                          {item.chapter.code} · {item.chapter.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  onClick={() => {
                    onDeleteSection(chapter.id, section.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-red-500/12 text-[#f87171] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>删除小节</span>
                </button>
              </>
            );
          })()}

          {floatingMenu.target.kind === 'chapter' && (() => {
            const { course, chapter } = floatingMenu.target;
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onCreateSection(course, chapter);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>新建小节</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onEditChapter(course, chapter);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>编辑章节</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <div className="relative">
                  <button
                    type="button"
                    onMouseEnter={() => setMoveSubmenuOpen(true)}
                    onClick={() => setMoveSubmenuOpen((v) => !v)}
                    className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <List className="w-4 h-4 text-[var(--text-secondary)]" />
                      <span>移至课程</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </button>

                  {moveSubmenuOpen && (
                    <div className="absolute left-full top-0 ml-1.5 w-[200px] rounded-[16px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5">
                      {courses.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={c.id === course.id}
                          onClick={() => {
                            onMoveChapterToCourse(chapter.id, course.id, c.id);
                            setFloatingMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-[9px] text-left text-[13px] hover:bg-[var(--bg-active)] disabled:opacity-35 truncate cursor-pointer"
                        >
                          {c.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  onClick={() => {
                    onDeleteChapter(course.id, chapter.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-red-500/12 text-[#f87171] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>删除章节</span>
                </button>
              </>
            );
          })()}

          {floatingMenu.target.kind === 'course' && (() => {
            const { course } = floatingMenu.target;
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onCreateChapter(course);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>新建章节</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onEditCourse(course);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>编辑课程</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onCreateCourse();
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>新建课程</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  onClick={() => {
                    onDeleteCourse(course.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-red-500/12 text-[#f87171] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>删除课程</span>
                </button>
              </>
            );
          })()}

          {floatingMenu.target.kind === 'thread' && (() => {
            const { thread } = floatingMenu.target;
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinThread(thread.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Pin className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>{thread.pinned ? '取消置顶' : '置顶对话'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onRenameThread(thread);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>编辑标题</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <div className="relative">
                  <button
                    type="button"
                    onMouseEnter={() => setMoveSubmenuOpen(true)}
                    onClick={() => setMoveSubmenuOpen((v) => !v)}
                    className="w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <List className="w-4 h-4 text-[var(--text-secondary)]" />
                      <span>移至分区</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </button>

                  {moveSubmenuOpen && (
                    <div className="absolute left-full top-0 ml-1.5 w-[225px] max-h-64 overflow-y-auto rounded-[16px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5">
                      {allSectionsFlat.map((item) => (
                        <button
                          key={item.section.id}
                          type="button"
                          disabled={item.section.id === thread.sectionId}
                          onClick={() => {
                            onMoveThreadToSection(
                              thread.id,
                              item.course.id,
                              item.section.id
                            );
                            setFloatingMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-[9px] text-left text-[13px] hover:bg-[var(--bg-active)] disabled:opacity-35 truncate cursor-pointer"
                        >
                          {item.section.code} {item.section.title}
                        </button>
                      ))}
                      {thread.sectionId !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            onMoveThreadToSection(thread.id, null, null);
                            setFloatingMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-[9px] text-left text-[13px] text-[var(--text-muted)] hover:bg-[var(--bg-active)] cursor-pointer"
                        >
                          移至未归档
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  onClick={() => {
                    onDeleteThread(thread.id);
                    setFloatingMenu(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] hover:bg-red-500/12 text-[#f87171] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>删除对话</span>
                </button>
              </>
            );
          })()}
        </div>
      )}
    </aside>
  );
}
