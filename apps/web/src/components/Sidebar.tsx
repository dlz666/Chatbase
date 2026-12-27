import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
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
import { api } from '../api';
import { PROVIDER_META } from '../types/study';
import type { ChapterNode, ConversationThread, CourseNode, SectionNode, TimeBucket } from '../types/study';
import { ResizeHandle } from './ui';
import { HistoryDialog } from './HistoryDialog';
import { SettingsDialog } from './SettingsDialog';
import { CourseFolderDialog } from './CourseFolder';
import { groupKey, PINNED, sortThreads, useThreadDrag } from './useThreadDrag';

export type ContextMenuTarget =
  | { kind: 'course'; course: CourseNode }
  | { kind: 'chapter'; course: CourseNode; chapter: ChapterNode }
  | { kind: 'section'; course: CourseNode; chapter: ChapterNode; section: SectionNode }
  | { kind: 'thread'; thread: ConversationThread };

export interface SidebarActions {
  selectSection: (courseId: string, sectionId: string) => void;
  selectThread: (threadId: string) => void;
  newQuickChat: (parentId?: string | null) => void;
  pin: (kind: 'thread' | 'section', id: string) => void;
  editFolder: (level: 'course' | 'chapter' | 'section', parentId?: string, item?: CourseNode | ChapterNode | SectionNode, initialCode?: string) => void;
  deleteNode: (kind: 'course' | 'chapter' | 'section' | 'thread', id: string) => void;
  moveNode: (kind: 'chapter' | 'section' | 'thread', id: string, targetParentId: string | null) => Promise<boolean>;
  renameThread: (thread: ConversationThread) => void;
  openOriginal: (threadId: string, link: NonNullable<ConversationThread['originals']>[number]) => void;
  openPiPanel: () => void;
  openMcpModal: () => void;
  collapse: () => void;
}

interface SidebarProps {
  bridgeVersion: string | null;
  piMcpReady?: boolean;
  pendingPlans?: number;
  width: number;
  onStartResize: (e: React.MouseEvent) => void;
  onResetWidth: () => void;
  courses: CourseNode[];
  activeCourseId: string | null;
  threads: ConversationThread[];
  activeSectionId: string | null;
  activeThreadId: string | null;
  viewMode: 'thread' | 'section';
  actions: SidebarActions;
}

const TIME_BUCKETS: TimeBucket[] = ['今天', '昨天', '本周早些时候'];
const ROW_BTN = 'w-full px-3 py-[7px] rounded-[10px] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-3 text-[14px] text-[var(--text-sidebar)] transition-colors cursor-pointer';
const CIRCLE_BTN = 'w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1] transition-colors cursor-pointer';
const MENU_ITEM = 'w-full px-3 py-2 rounded-[10px] hover:bg-[var(--bg-active)] flex items-center gap-2.5 text-left transition-colors cursor-pointer';

export const Sidebar = React.memo(function Sidebar({
  width,
  onStartResize,
  onResetWidth,
  courses,
  bridgeVersion,
  piMcpReady,
  pendingPlans,
  activeCourseId,
  threads,
  activeSectionId,
  activeThreadId,
  viewMode,
  actions,
}: SidebarProps) {
  const [timelineMode, setTimelineMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [bridgeInfoOpen, setBridgeInfoOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [folderCourse, setFolderCourse] = useState<CourseNode | null>(null);
  const [collapsedCourses, setCollapsedCourses] = useState<Record<string, boolean>>({});
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [collapsedResults, setCollapsedResults] = useState<Record<string, boolean>>({});
  const [floatingMenu, setFloatingMenu] = useState<{ target: ContextMenuTarget; x: number; y: number } | null>(null);
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);
  const [hits, setHits] = useState<Set<string>>(new Set());
  const drag = useThreadDrag(async (id, parentId) => {
    const moved = await actions.moveNode('thread', id, parentId);
    if (moved && parentId && allSectionsFlat.some(({ section }) => section.id === parentId))
      setExpandedSections((prev) => ({ ...prev, [parentId]: true }));
    return moved;
  });

  useEffect(() => {
    const onFocusSearch = () => setSearchOpen(true);
    window.addEventListener('chatbase:focus-search', onFocusSearch);
    return () => window.removeEventListener('chatbase:focus-search', onFocusSearch);
  }, []);

  useEffect(() => {
    if (!floatingMenu) return setMoveSubmenuOpen(false);
    const close = () => setFloatingMenu(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [floatingMenu]);

  const q = searchQuery.trim().toLowerCase();
  useEffect(() => setCollapsedResults({}), [q]);

  // Search opens matching paths without changing the normal tree's expansion state.
  const setSearchCollapsed = (id: string, collapsed: boolean) =>
    setCollapsedResults((p) => ({ ...p, [id]: collapsed }));

  useEffect(() => {
    let active = true;
    setHits(new Set());
    if (!q) return;
    const timer = window.setTimeout(() => {
      api<{ threadId: string }[]>('search_knowledge_base', { query: q, limit: 200 })
        .then((rows) => active && setHits(new Set(rows.map((r) => r.threadId))))
        .catch(() => {});
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [q, threads]);

  const matchesThread = (t: ConversationThread) => !q || hits.has(t.id) || t.title.toLowerCase().includes(q);
  const matchesSection = (section: SectionNode) =>
    section.title.toLowerCase().includes(q) ||
    section.code.toLowerCase().includes(q) ||
    children(section.id).some(matchesThread);
  const matchesChapter = (chapter: ChapterNode) =>
    chapter.title.toLowerCase().includes(q) ||
    chapter.code.toLowerCase().includes(q) ||
    children(chapter.id).some(matchesThread) || chapter.sections.some(matchesSection);
  const matchesCourse = (course: CourseNode) =>
    course.title.toLowerCase().includes(q) || children(course.id).some(matchesThread) || course.chapters.some(matchesChapter);

  const { pinnedThreads, threadsByParent } = useMemo(() => {
    const pinnedThreads = threads.filter((t) => t.pinned);
    const threadsByParent = new Map<string | null, ConversationThread[]>();
    for (const t of threads) {
      const group = threadsByParent.get(t.parentId);
      if (group) group.push(t);
      else threadsByParent.set(t.parentId, [t]);
    }
    sortThreads(pinnedThreads, drag.order[PINNED]);
    for (const [id, items] of threadsByParent) sortThreads(items, drag.order[groupKey(id)]);
    return { pinnedThreads, threadsByParent };
  }, [threads, drag.order]);

  const children = (id: string | null) => threadsByParent.get(id) ?? [];
  const unfiledThreads = children(null);
  const visibleUnfiled = unfiledThreads.filter(matchesThread);

  const { pinnedSections, allChaptersFlat, allSectionsFlat } = useMemo(() => {
    const pinned: { course: CourseNode; chapter: ChapterNode; section: SectionNode }[] = [];
    const chFlat: { course: CourseNode; chapter: ChapterNode }[] = [];
    const secFlat: { course: CourseNode; chapter: ChapterNode; section: SectionNode }[] = [];
    for (const course of courses) {
      for (const chapter of course.chapters) {
        chFlat.push({ course, chapter });
        for (const section of chapter.sections) {
          secFlat.push({ course, chapter, section });
          if (section.pinned) pinned.push({ course, chapter, section });
        }
      }
    }
    return { pinnedSections: pinned, allChaptersFlat: chFlat, allSectionsFlat: secFlat };
  }, [courses]);

  const current = viewMode === 'thread' ? threads.find((t) => t.id === activeThreadId) : undefined;
  const currentChapter = current?.courseId && current.parentId !== current.courseId
    ? allChaptersFlat.find(({ chapter }) =>
        chapter.id === current.parentId || chapter.sections.some((s) => s.id === current.parentId)
      )?.chapter.id
    : undefined;
  const currentCourse = current?.courseId;
  const currentSection = current?.sectionId;
  useEffect(() => {
    if (currentCourse) setCollapsedCourses((p) => p[currentCourse] ? { ...p, [currentCourse]: false } : p);
    if (currentChapter) setCollapsedChapters((p) => p[currentChapter] ? { ...p, [currentChapter]: false } : p);
    if (currentSection) setExpandedSections((p) => p[currentSection] ? p : { ...p, [currentSection]: true });
  }, [current?.id, currentCourse, currentChapter, currentSection]);

  const revealChat = React.useCallback((row: HTMLDivElement | null) => {
    row?.scrollIntoView({ block: 'nearest' });
  }, []);

  const openMenu = (e: React.MouseEvent<HTMLButtonElement>, target: ContextMenuTarget) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMoveSubmenuOpen(false);
    setFloatingMenu({
      target,
      x: Math.min(window.innerWidth - 220, rect.left - 4),
      y: Math.max(4, Math.min(window.innerHeight - 230 - (target.kind === 'thread' ? (target.thread.originals?.length ?? 0) * 38 : 0), rect.bottom + 6)),
    });
  };

  const isMenuOpen = (kind: ContextMenuTarget['kind'], id: string) => {
    const t = floatingMenu?.target;
    if (!t || t.kind !== kind) return false;
    return (t.kind === 'course' ? t.course.id : t.kind === 'chapter' ? t.chapter.id : t.kind === 'section' ? t.section.id : t.thread.id) === id;
  };

  const MoreBtn = ({ active, title, target }: { active: boolean; title: string; target: ContextMenuTarget }) => (
    <button
      type="button"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => openMenu(e, target)}
      className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
        active ? 'bg-white/[0.14] text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]'
      }`}
      title={title}
    >
      <MoreHorizontal className="w-4 h-4" />
    </button>
  );

  const newChatHere = (parentId: string) => {
    setSearchQuery('');
    setSearchOpen(false);
    actions.newQuickChat(parentId);
  };

  const renderChatRow = (th: ConversationThread, list: 'section' | 'folder' | 'unfiled' | 'pinned' | 'timeline') => {
    const active = viewMode === 'thread' && activeThreadId === th.id;
    const menuOpen = isMenuOpen('thread', th.id);
    const indent = list === 'section' ? 'pl-10' : list === 'folder' ? 'pl-8' : 'pl-3';
    const pinned = list === 'pinned';
    const items = pinned ? pinnedThreads : children(th.parentId);
    return (
      <div
        key={th.id}
        ref={active && list === 'folder' ? revealChat : undefined}
        {...(list !== 'timeline' && drag.dropProps(th.parentId, items, { anchor: th, pinned }))}
        data-dragging={drag.source?.id === th.id || undefined}
        className={`relative group rounded-[10px] flex items-center transition-colors ${
          active ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]' : menuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
        }`}
      >
        <button
          type="button"
          draggable
          onDragStart={(event) => drag.start(event, th)}
          onClick={() => actions.selectThread(th.id)}
          title={`${th.title} · 拖动以整理对话`}
          className={`flex-1 min-w-0 ${indent} pr-2 py-[7px] text-left text-[14px] leading-[20px] font-normal cursor-grab active:cursor-grabbing`}
        >
          <span className="sidebar-fade-text block w-full">{th.title}</span>
        </button>
        <div className={`${menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} pr-1.5 shrink-0 flex items-center transition-opacity`}>
          <MoreBtn active={menuOpen} title="更多操作" target={{ kind: 'thread', thread: th }} />
        </div>
      </div>
    );
  };

  const renderSection = (course: CourseNode, chapter: ChapterNode, section: SectionNode, keyPrefix = 'sec') => {
    const secThreads = children(section.id);
    if (q && !course.title.toLowerCase().includes(q) && !chapter.title.toLowerCase().includes(q) && !chapter.code.toLowerCase().includes(q) && !section.title.toLowerCase().includes(q) && !section.code.toLowerCase().includes(q) && !secThreads.some(matchesThread)) return null;
    const selected = viewMode === 'section' && activeSectionId === section.id;
    const expanded = q ? !collapsedResults[section.id] : !!expandedSections[section.id];
    const menuOpen = isMenuOpen('section', section.id);

    return (
      <div key={`${keyPrefix}-${section.id}`} className="space-y-0.5">
        <div
          {...drag.dropProps(section.id, secThreads)}
          className={`group flex items-center justify-between pr-1.5 rounded-[10px] text-[14px] leading-[20px] transition-colors ${
            selected ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]' : menuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
          }`}
        >
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              const nextExpanded = selected ? !expanded : true;
              if (q) setSearchCollapsed(section.id, !nextExpanded);
              else setExpandedSections((p) => ({ ...p, [section.id]: nextExpanded }));
              actions.selectSection(course.id, section.id);
            }}
            className="flex-1 min-w-0 flex items-center gap-2.5 pl-4 py-[9px] text-left cursor-pointer"
          >
            {expanded ? (
              <FolderOpen className="w-[16px] h-[16px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
            ) : (
              <Folder className="w-[16px] h-[16px] stroke-[1.65] text-[var(--text-muted)] shrink-0" />
            )}
            <span className="sidebar-fade-text block w-full">{section.code} {section.title}</span>
          </button>
          <div className={`${menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} flex items-center gap-0.5 shrink-0 transition-opacity`}>
            <MoreBtn active={menuOpen} title="小节操作" target={{ kind: 'section', course, chapter, section }} />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedSections((p) => ({ ...p, [section.id]: true }));
                newChatHere(section.id);
              }}
              className={CIRCLE_BTN}
              title="在本节新建对话"
            >
              <SquarePen className="w-3.5 h-3.5 stroke-[1.75]" />
            </button>
          </div>
        </div>
        {expanded && secThreads.filter(matchesThread).map((th) => renderChatRow(th, 'section'))}
      </div>
    );
  };

  // Declarative floating context menu config for all 4 entity kinds
  const menuSpec = useMemo(() => {
    const t = floatingMenu?.target;
    if (!t) return null;
    if (t.kind === 'section') {
      const { chapter, section } = t;
      return {
        primary: [
          { icon: <Pin className="w-4 h-4 text-[var(--text-secondary)]" />, label: section.pinned ? '取消置顶小节' : '置顶小节', run: () => actions.pin('section', section.id) },
          { icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, label: '编辑小节', run: () => actions.editFolder('section', chapter.id, section) },
        ],
        move: {
          label: '移至章节',
          options: allChaptersFlat.map((i) => ({ key: i.chapter.id, label: `${i.chapter.code} · ${i.chapter.title}`, disabled: i.chapter.id === chapter.id, run: () => actions.moveNode('section', section.id, i.chapter.id) })),
        },
        del: { label: '删除小节', run: () => actions.deleteNode('section', section.id) },
      };
    }
    if (t.kind === 'chapter') {
      const { course, chapter } = t;
      return {
        primary: [
          { icon: <Plus className="w-4 h-4 text-[var(--text-secondary)]" />, label: '新建小节', run: () => actions.editFolder('section', chapter.id, undefined, String(chapter.sections.length + 1)) },
          { icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, label: '编辑章节', run: () => actions.editFolder('chapter', course.id, chapter) },
        ],
        move: {
          label: '移至课程',
          options: courses.map((c) => ({ key: c.id, label: c.title, disabled: c.id === course.id, run: () => actions.moveNode('chapter', chapter.id, c.id) })),
        },
        del: { label: '删除章节', run: () => actions.deleteNode('chapter', chapter.id) },
      };
    }
    if (t.kind === 'course') {
      const { course } = t;
      return {
        primary: [
          { icon: <Plus className="w-4 h-4 text-[var(--text-secondary)]" />, label: '新建章节', run: () => actions.editFolder('chapter', course.id, undefined, `第${course.chapters.length + 1}章`) },
          { icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, label: '编辑课程', run: () => actions.editFolder('course', undefined, course) },
          { icon: <FolderOpen size={16} className="text-[var(--text-secondary)]" />, label: course.folder ? '管理资料文件夹' : '关联资料文件夹', run: () => setFolderCourse(course) },
          { icon: <Layers className="w-4 h-4 text-[var(--text-secondary)]" />, label: '新建课程', run: () => actions.editFolder('course') },
        ],
        del: { label: '删除课程', run: () => actions.deleteNode('course', course.id) },
      };
    }
    const { thread } = t;
    return {
      primary: [
        { icon: <Pin className="w-4 h-4 text-[var(--text-secondary)]" />, label: thread.pinned ? '取消置顶' : '置顶对话', run: () => actions.pin('thread', thread.id) },
        { icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, label: '编辑标题', run: () => actions.renameThread(thread) },
        ...(thread.originals ?? []).map((link) => ({
          icon: <ExternalLink size={16} className="text-[var(--text-secondary)]" />,
          label: `打开 ${PROVIDER_META[link.provider].shortLabel} 原对话`,
          run: () => actions.openOriginal(thread.id, link),
        })),
      ],
      move: {
        label: '移至分区',
        options: [
          ...allSectionsFlat.map((i) => ({ key: i.section.id, label: `${i.section.code} ${i.section.title}`, disabled: i.section.id === thread.parentId, run: () => actions.moveNode('thread', thread.id, i.section.id) })),
          ...(thread.parentId !== null ? [{ key: '__unfiled__', label: '移至未归档', disabled: false, muted: true, run: () => actions.moveNode('thread', thread.id, null) }] : []),
        ],
      },
      del: { label: '删除对话', run: () => actions.deleteNode('thread', thread.id) },
    };
  }, [floatingMenu, actions, allChaptersFlat, allSectionsFlat, courses]);

  const activeCourse = courses.find((c) => c.id === activeCourseId) ?? courses[0];

  return (
    <aside style={{ width: `${width}px` }} className="relative shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none">
      <ResizeHandle edge="right" onMouseDown={onStartResize} onDoubleClick={onResetWidth} />

      <div className="h-12 px-3 flex items-center justify-between shrink-0 relative app-drag">
        <button
          type="button"
          onClick={() => setAppMenuOpen((v) => !v)}
          className="app-no-drag px-2.5 py-1 -ml-1 rounded-[10px] bg-white/[0.04] hover:bg-[var(--bg-sidebar-hover)] flex items-center gap-1.5 text-[16.5px] font-semibold tracking-tight text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span>Chatbase</span>
          <ChevronDown className="w-4 h-4 text-[var(--text-muted)] stroke-[1.8]" />
        </button>

        {appMenuOpen && (
          <div className="app-no-drag absolute left-3 top-12 w-48 z-40 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 text-[13.5px]">
            <button type="button" onClick={() => { setAppMenuOpen(false); actions.editFolder('course'); }} className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer">
              新建课程...
            </button>
            <button type="button" onClick={() => { setAppMenuOpen(false); actions.collapse(); }} className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer">
              收起侧边栏
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 app-no-drag">
          <button
            type="button"
            onClick={() => setTimelineMode((v) => !v)}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              timelineMode ? 'bg-[#1e2942] text-[#60a5fa]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
            }`}
            title={timelineMode ? '切回课程章节目录视图' : '按最近时间流筛选查看'}
          >
            <ListFilter className="w-[17px] h-[17px] stroke-[1.7]" />
          </button>
          <button
            type="button"
            onClick={() => { setSearchOpen((v) => !v); if (searchOpen) setSearchQuery(''); }}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              searchOpen ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
            }`}
            title="搜索对话与章节"
          >
            <Search className="w-[17px] h-[17px] stroke-[1.7]" />
          </button>
        </div>
      </div>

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
              <button type="button" onClick={() => setSearchQuery('')} className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="px-2 pb-2 space-y-0.5 shrink-0">
        <button type="button" onClick={() => actions.newQuickChat()} className={ROW_BTN}>
          <SquarePen className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>新聊天</span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (!activeCourse) return actions.editFolder('course');
            const sections = activeCourse.chapters.flatMap(ch => ch.sections);
            const sec = sections.find(s => s.id === activeSectionId) ?? sections[0];
            if (sec) actions.selectSection(activeCourse.id, sec.id);
            else actions.editFolder('chapter', activeCourse.id);
          }}
          className={ROW_BTN}
        >
          <Layers className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>{activeCourse ? '课程空间' : '新建课程'}</span>
        </button>
        <button type="button" className={ROW_BTN} onClick={() => setHistoryOpen(true)}>
          <Download className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>导入 ChatGPT 对话</span>
        </button>
        {historyOpen && <HistoryDialog courses={courses} unfiled={unfiledThreads}
          onClose={() => setHistoryOpen(false)} onOpen={actions.selectThread} />}
        <div className="relative">
          <button type="button" onClick={() => setBridgeInfoOpen((v) => !v)} className={`${ROW_BTN} justify-between`}>
            <span className="flex items-center gap-3">
              <Wifi className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
              <span>网页桥接</span>
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">
              {bridgeVersion === null ? '未连接' : bridgeVersion ? '已连接' : '需重载'}
            </span>
          </button>
          {bridgeInfoOpen && (
            <div className="mx-2 mt-1 mb-1.5 px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-secondary)] space-y-1">
              <p>
                {bridgeVersion === null
                  ? '请在 Chrome 或 Edge 中加载 apps/extension/dist。'
                  : bridgeVersion
                    ? `扩展 v${bridgeVersion} 已连接，发送时检查网页登录状态。`
                    : '请在浏览器扩展管理页重新加载 Chatbase Web Bridge。'}
              </p>
              <label className="flex gap-2 mt-2">
                <input
                  type="checkbox"
                  defaultChecked={localStorage.getItem('chatbase-temporary') === 'true'}
                  onChange={(e) => localStorage.setItem('chatbase-temporary', String(e.target.checked))}
                />
                新建 ChatGPT 会话时使用临时聊天
              </label>
            </div>
          )}
        </div>
        {window.chatbaseDesktop?.terminal && <button type="button" onClick={actions.openPiPanel} className={`${ROW_BTN} justify-between`}>
          <span className="flex items-center gap-3">
            <Terminal className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
            <span>Pi 终端</span>
          </span>
          <span className="text-[12px] text-[var(--text-muted)]">
            Ctrl + J
          </span>
        </button>}
        <button type="button" onClick={actions.openMcpModal} className={`${ROW_BTN} justify-between`}>
          <span className="flex items-center gap-3">
            <SlidersHorizontal className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
            <span>Pi MCP</span>
          </span>
          <span className="text-[12px] text-[var(--text-muted)]">
            {pendingPlans ? <span className="text-[var(--accent-line)]">{pendingPlans} 份整理待确认</span> : piMcpReady ? '已注册' : '配置'}
          </span>
        </button>
      </div>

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
                {pinnedSections.map((p) => renderSection(p.course, p.chapter, p.section, 'pin-tl-sec'))}
                {pinnedThreads.filter(matchesThread).map((th) => renderChatRow(th, 'pinned'))}
              </div>
            )}
            {TIME_BUCKETS.map((bucket) => {
              const items = threads.filter((t) => !t.pinned && t.timeBucket === bucket && matchesThread(t));
              if (!items.length) return null;
              return (
                <div key={bucket} className="space-y-0.5 pt-1">
                  <div className="px-3 pb-1 text-[13px] font-medium text-[var(--text-muted)]">{bucket}</div>
                  {items.map((th) => renderChatRow(th, 'timeline'))}
                </div>
              );
            })}
          </>
        ) : (
          <>
            {(pinnedThreads.length > 0 || pinnedSections.length > 0) && !q && (
              <div className="space-y-0.5 pt-2">
                <div className="px-3 pb-1 text-[13px] font-medium text-[var(--text-muted)]">置顶</div>
                {pinnedSections.map((p) => renderSection(p.course, p.chapter, p.section, 'pin-sec'))}
                {pinnedThreads.map((th) => renderChatRow(th, 'pinned'))}
              </div>
            )}

            {courses.filter((course) => !q || matchesCourse(course)).map((course) => {
              const courseCollapsed = !!(q ? collapsedResults : collapsedCourses)[course.id];
              const collapseCourse = (collapsed: boolean) => q
                ? setSearchCollapsed(course.id, collapsed)
                : setCollapsedCourses((p) => ({ ...p, [course.id]: collapsed }));
              const courseMenuOpen = isMenuOpen('course', course.id);

              return (
                <div key={course.id} className="space-y-1 pt-1.5">
                  <div
                    {...drag.dropProps(course.id, children(course.id), {
                      expand: courseCollapsed ? () => collapseCourse(false) : undefined,
                    })}
                    className={`group flex items-center justify-between pl-3 pr-1.5 py-[6px] rounded-[10px] transition-colors ${courseMenuOpen ? 'bg-[var(--bg-sidebar-hover)]' : 'hover:bg-[var(--bg-sidebar-hover)]'}`}
                  >
                    <button
                      type="button"
                      onClick={() => collapseCourse(!courseCollapsed)}
                      aria-expanded={!courseCollapsed}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary)]/95 group-hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {courseCollapsed ? <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" /> : <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />}
                      <span className="sidebar-fade-text block min-w-0 flex-1">{course.title}</span>
                    </button>
                    <div className={`${courseMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} flex items-center gap-0.5 shrink-0 transition-opacity`}>
                      <MoreBtn active={courseMenuOpen} title="课程操作" target={{ kind: 'course', course }} />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollapsedCourses((p) => ({ ...p, [course.id]: false }));
                          newChatHere(course.id);
                        }}
                        className={CIRCLE_BTN}
                        title="在本课程新建对话"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {!courseCollapsed && (
                    <div className="ml-2 border-l border-[var(--border-subtle)] pl-1.5 space-y-1">
                      {children(course.id).filter(matchesThread).map((th) => renderChatRow(th, 'folder'))}
                      {course.chapters.filter((chapter) => !q || course.title.toLowerCase().includes(q) || matchesChapter(chapter)).map((chapter) => {
                        const chapCollapsed = !!(q ? collapsedResults : collapsedChapters)[chapter.id];
                        const collapseChapter = (collapsed: boolean) => q
                          ? setSearchCollapsed(chapter.id, collapsed)
                          : setCollapsedChapters((p) => ({ ...p, [chapter.id]: collapsed }));
                        const chapMenuOpen = isMenuOpen('chapter', chapter.id);
                        return (
                          <div key={chapter.id} className="space-y-0.5">
                            <div
                              {...drag.dropProps(chapter.id, children(chapter.id), {
                                expand: chapCollapsed ? () => collapseChapter(false) : undefined,
                              })}
                              className={`group flex items-center justify-between pl-2.5 pr-1.5 py-[6.5px] rounded-[10px] transition-colors ${
                                chapMenuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)]/90 hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => collapseChapter(!chapCollapsed)}
                                aria-expanded={!chapCollapsed}
                                className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-[14px] leading-[20px] font-medium cursor-pointer"
                              >
                                {chapCollapsed ? <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" /> : <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />}
                                <span className="sidebar-fade-text block w-full">{chapter.code} · {chapter.title}</span>
                              </button>
                              <div className={`${chapMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} flex items-center gap-0.5 shrink-0 transition-opacity`}>
                                <MoreBtn active={chapMenuOpen} title="章节操作" target={{ kind: 'chapter', course, chapter }} />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCollapsedChapters((p) => ({ ...p, [chapter.id]: false }));
                                    setCollapsedCourses((p) => ({ ...p, [course.id]: false }));
                                    newChatHere(chapter.id);
                                  }}
                                  className={CIRCLE_BTN}
                                  title="在本章新建对话"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            {!chapCollapsed && (
                              <div className="ml-[7px] border-l border-[var(--border-subtle)] pl-1 space-y-0.5">
                                {children(chapter.id).filter(matchesThread).map((th) => renderChatRow(th, 'folder'))}
                                {chapter.sections.map((section) => renderSection(course, chapter, section))}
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

            {(visibleUnfiled.length > 0 || (drag.source?.parentId && !q)) && (
              <div className="space-y-0.5 pt-1.5">
                <div
                  {...drag.dropProps(null, unfiledThreads)}
                  className="px-3 py-1.5 rounded-[10px] text-[13.5px] font-medium text-[var(--text-muted)]"
                >
                  未归档
                </div>
                {visibleUnfiled.map((th) => renderChatRow(th, 'unfiled'))}
              </div>
            )}
            {q && !courses.some(matchesCourse) && !visibleUnfiled.length && (
              <div className="mx-2 mt-2 rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-[12.5px] text-[var(--text-muted)]">
                没有找到匹配的课程、章节或对话
              </div>
            )}
          </>
        )}
      </div>

      <div className="shrink-0 p-2 border-t border-[var(--border-subtle)]">
        <button type="button" onClick={() => setSettingsOpen(true)} className={ROW_BTN}>
          <Settings className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)]" />
          <span>设置</span>
        </button>
      </div>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)}
        mcpReady={piMcpReady} openMcp={actions.openMcpModal} />}
      {folderCourse && <CourseFolderDialog course={folderCourse} onClose={() => setFolderCourse(null)} />}

      {drag.source && (timelineMode || q) && (
        <div className="absolute left-full top-14 z-40 w-64 max-h-[80vh] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl text-[13px]">
          <div className="px-2 py-1 text-[var(--text-muted)]">拖到目录以移动对话</div>
          {drag.source.parentId && (
            <div {...drag.dropProps(null, unfiledThreads)} className="rounded-lg px-2 py-2">未归档</div>
          )}
          {courses.map((course) => (
            <div key={course.id}>
              <div {...drag.dropProps(course.id, children(course.id))} className="rounded-lg px-2 py-1.5 font-semibold">{course.title}</div>
              {course.chapters.map((chapter) => (
                <div key={chapter.id}>
                  <div {...drag.dropProps(chapter.id, children(chapter.id))} className="rounded-lg px-2 py-1 text-xs text-[var(--text-muted)]">{chapter.code} · {chapter.title}</div>
                  {chapter.sections.map((section) => (
                    <div
                      key={section.id}
                      {...drag.dropProps(section.id, children(section.id))}
                      className={`rounded-lg px-2 py-2 ${drag.source?.parentId === section.id ? 'opacity-50' : ''}`}
                    >
                      {section.code} {section.title}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {floatingMenu && menuSpec && (
        <div
          style={{ left: `${floatingMenu.x}px`, top: `${floatingMenu.y}px` }}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-50 min-w-[196px] rounded-[16px] bg-[var(--bg-elevated)]/96 backdrop-blur-xl border border-[var(--border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.55)] p-1.5 text-[14px] text-[var(--text-primary)]"
        >
          {menuSpec.primary.map((item) => (
            <button key={item.label} type="button" onClick={() => { item.run(); setFloatingMenu(null); }} className={MENU_ITEM}>
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}

          {menuSpec.move && (
            <>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <div className="relative">
                <button
                  type="button"
                  onMouseEnter={() => setMoveSubmenuOpen(true)}
                  onClick={() => setMoveSubmenuOpen((v) => !v)}
                  className={`${MENU_ITEM} justify-between`}
                >
                  <span className="flex items-center gap-2.5">
                    <List className="w-4 h-4 text-[var(--text-secondary)]" />
                    <span>{menuSpec.move.label}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
                {moveSubmenuOpen && (
                  <div
                    className={`absolute left-full ${floatingMenu.y > window.innerHeight - 300 ? 'bottom-0' : 'top-0'} ml-1.5 w-[224px] max-h-56 overflow-y-auto rounded-[16px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5`}
                  >
                    {menuSpec.move.options.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => { opt.run(); setFloatingMenu(null); }}
                        className={`w-full px-2.5 py-1.5 rounded-[9px] text-left text-[13px] hover:bg-[var(--bg-active)] disabled:opacity-35 truncate cursor-pointer ${
                          'muted' in opt && opt.muted ? 'text-[var(--text-muted)]' : ''
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <div className="my-1 border-t border-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() => { menuSpec.del.run(); setFloatingMenu(null); }}
            className="w-full px-3 py-2 rounded-[10px] hover:bg-red-500/12 text-[#f87171] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{menuSpec.del.label}</span>
          </button>
        </div>
      )}
    </aside>
  );
});
