import React, { useEffect, useMemo, useState } from 'react';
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
import { api } from '../api';
import type { ChapterNode, ConversationThread, CourseNode, SectionNode, TimeBucket } from '../types/study';
import { ResizeHandle } from './ui';

export type ContextMenuTarget =
  | { kind: 'course'; course: CourseNode }
  | { kind: 'chapter'; course: CourseNode; chapter: ChapterNode }
  | { kind: 'section'; course: CourseNode; chapter: ChapterNode; section: SectionNode }
  | { kind: 'thread'; thread: ConversationThread };

export interface SidebarActions {
  selectSection: (courseId: string, sectionId: string) => void;
  selectThread: (threadId: string) => void;
  newQuickChat: () => void;
  pin: (kind: 'thread' | 'section', id: string) => void;
  editFolder: (level: 'course' | 'chapter' | 'section', parentId?: string, item?: CourseNode | ChapterNode | SectionNode, initialCode?: string) => void;
  deleteNode: (kind: 'course' | 'chapter' | 'section' | 'thread', id: string) => void;
  moveNode: (kind: 'chapter' | 'section' | 'thread', id: string, targetParentId: string | null) => void;
  renameThread: (thread: ConversationThread) => void;
  openMcpModal: () => void;
  collapse: () => void;
}

interface SidebarProps {
  bridgeVersion: string | null;
  width: number;
  onStartResize: (e: React.MouseEvent) => void;
  onResetWidth: () => void;
  courses: CourseNode[];
  activeCourseId: string;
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
  const [collapsedCourses, setCollapsedCourses] = useState<Record<string, boolean>>({ 'course-la': false });
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({ 'ch-4': true });
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({ 'sec-5-2': true, 'sec-la-6-2': true });
  const [floatingMenu, setFloatingMenu] = useState<{ target: ContextMenuTarget; x: number; y: number } | null>(null);
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);
  const [hits, setHits] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!floatingMenu) return setMoveSubmenuOpen(false);
    const close = () => setFloatingMenu(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [floatingMenu]);

  const q = searchQuery.trim().toLowerCase();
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

  const { pinnedThreads, unfiledThreads, threadsBySection } = useMemo(() => {
    const pinned: ConversationThread[] = [];
    const unfiled: ConversationThread[] = [];
    const bySec = new Map<string, ConversationThread[]>();
    for (const t of threads) {
      if (t.pinned) pinned.push(t);
      if (t.sectionId === null) unfiled.push(t);
      else (bySec.get(t.sectionId) ?? bySec.set(t.sectionId, []).get(t.sectionId)!).push(t);
    }
    return { pinnedThreads: pinned, unfiledThreads: unfiled, threadsBySection: bySec };
  }, [threads]);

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

  const openMenu = (e: React.MouseEvent<HTMLButtonElement>, target: ContextMenuTarget) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMoveSubmenuOpen(false);
    setFloatingMenu({
      target,
      x: Math.min(window.innerWidth - 220, rect.left - 4),
      y: Math.min(window.innerHeight - 230, rect.bottom + 6),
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

  const renderChatRow = (th: ConversationThread, indent = 'pl-3', keyPrefix = 'row') => {
    const active = viewMode === 'thread' && activeThreadId === th.id;
    const menuOpen = isMenuOpen('thread', th.id);
    return (
      <div
        key={`${keyPrefix}-${th.id}`}
        className={`relative group rounded-[10px] flex items-center transition-colors ${
          active ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]' : menuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
        }`}
      >
        <button type="button" onClick={() => actions.selectThread(th.id)} className={`flex-1 min-w-0 ${indent} pr-2 py-[7px] text-left text-[14px] leading-[20px] font-normal cursor-pointer`}>
          <span className="sidebar-fade-text block w-full">{th.title}</span>
        </button>
        <div className={`${menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} pr-1.5 shrink-0 flex items-center transition-opacity`}>
          <MoreBtn active={menuOpen} title="更多操作" target={{ kind: 'thread', thread: th }} />
        </div>
      </div>
    );
  };

  const renderSection = (course: CourseNode, chapter: ChapterNode, section: SectionNode, keyPrefix = 'sec') => {
    const secThreads = threadsBySection.get(section.id) ?? [];
    if (q && !section.title.toLowerCase().includes(q) && !section.code.toLowerCase().includes(q) && !secThreads.some(matchesThread)) return null;
    const selected = viewMode === 'section' && activeSectionId === section.id;
    const hasActive = secThreads.some((t) => viewMode === 'thread' && t.id === activeThreadId);
    const expanded = !!q || !!expandedSections[section.id] || selected || hasActive;
    const menuOpen = isMenuOpen('section', section.id);

    return (
      <div key={`${keyPrefix}-${section.id}`} className="space-y-0.5">
        <div
          className={`group flex items-center justify-between pl-4 pr-1.5 py-[7px] rounded-[10px] text-[14px] leading-[20px] transition-colors ${
            selected ? 'bg-[var(--bg-sidebar-active)] text-[var(--text-primary)]' : menuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)]'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setExpandedSections((p) => ({ ...p, [section.id]: selected ? !expanded : true }));
              actions.selectSection(course.id, section.id);
            }}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
          >
            {expanded && secThreads.length > 0 ? (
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
                actions.selectSection(course.id, section.id);
              }}
              className={CIRCLE_BTN}
              title="在本节新建对话"
            >
              <SquarePen className="w-3.5 h-3.5 stroke-[1.75]" />
            </button>
          </div>
        </div>
        {expanded && secThreads.filter(matchesThread).map((th) => renderChatRow(th, 'pl-10', `${keyPrefix}-th`))}
      </div>
    );
  };

  // Declarative floating context menu config for all 4 entity kinds
  const menuSpec = useMemo(() => {
    const t = floatingMenu?.target;
    if (!t) return null;
    if (t.kind === 'section') {
      const { course, chapter, section } = t;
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
        _c: course,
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
      ],
      move: {
        label: '移至分区',
        options: [
          ...allSectionsFlat.map((i) => ({ key: i.section.id, label: `${i.section.code} ${i.section.title}`, disabled: i.section.id === thread.sectionId, run: () => actions.moveNode('thread', thread.id, i.section.id) })),
          ...(thread.sectionId !== null ? [{ key: '__unfiled__', label: '移至未归档', disabled: false, muted: true, run: () => actions.moveNode('thread', thread.id, null) }] : []),
        ],
      },
      del: { label: '删除对话', run: () => actions.deleteNode('thread', thread.id) },
    };
  }, [floatingMenu, actions, allChaptersFlat, allSectionsFlat, courses]);

  const activeCourse = courses.find((c) => c.id === activeCourseId) ?? courses[0];

  return (
    <aside style={{ width: `${width}px` }} className="relative shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none">
      <ResizeHandle edge="right" onMouseDown={onStartResize} onDoubleClick={onResetWidth} />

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
            <button type="button" onClick={() => { setAppMenuOpen(false); actions.editFolder('course'); }} className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer">
              新建课程...
            </button>
            <button type="button" onClick={() => { setAppMenuOpen(false); actions.collapse(); }} className="w-full px-2.5 py-1.5 rounded-lg text-left text-[var(--text-sidebar)] hover:bg-[var(--bg-sidebar-hover)] cursor-pointer">
              收起侧边栏
            </button>
          </div>
        )}

        <div className="flex items-center gap-1">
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
        <button type="button" onClick={actions.newQuickChat} className={ROW_BTN}>
          <SquarePen className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>新聊天</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const sec = activeCourse?.chapters[1]?.sections[1] ?? activeCourse?.chapters[0]?.sections[0];
            if (sec && activeCourse) actions.selectSection(activeCourse.id, sec.id);
          }}
          className={ROW_BTN}
        >
          <Layers className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>课程空间</span>
        </button>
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
        <button type="button" onClick={actions.openMcpModal} className={ROW_BTN}>
          <Terminal className="w-[17px] h-[17px] stroke-[1.65] text-[var(--text-secondary)] shrink-0" />
          <span>Pi MCP</span>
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
                {pinnedThreads.filter(matchesThread).map((th) => renderChatRow(th, 'pl-3', 'pin-tl'))}
              </div>
            )}
            {TIME_BUCKETS.map((bucket) => {
              const items = threads.filter((t) => !t.pinned && t.timeBucket === bucket && matchesThread(t));
              if (!items.length) return null;
              return (
                <div key={bucket} className="space-y-0.5 pt-1">
                  <div className="px-3 pb-1 text-[13px] font-medium text-[var(--text-muted)]">{bucket}</div>
                  {items.map((th) => renderChatRow(th, 'pl-3', 'tl'))}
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
                {pinnedThreads.map((th) => renderChatRow(th, 'pl-3', 'pin'))}
              </div>
            )}

            {courses.map((course) => {
              const courseCollapsed = !!collapsedCourses[course.id] && !q;
              const courseMenuOpen = isMenuOpen('course', course.id);
              return (
                <div key={course.id} className="space-y-1 pt-1.5">
                  <div className={`group flex items-center justify-between pl-3 pr-1.5 py-[6px] rounded-[10px] transition-colors ${courseMenuOpen ? 'bg-[var(--bg-sidebar-hover)]' : 'hover:bg-[var(--bg-sidebar-hover)]'}`}>
                    <button
                      type="button"
                      onClick={() => setCollapsedCourses((p) => ({ ...p, [course.id]: !p[course.id] }))}
                      className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary)]/95 group-hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {courseCollapsed && <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />}
                      <span className="sidebar-fade-text block w-full">{course.title}</span>
                    </button>
                    <div className={`${courseMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} flex items-center gap-0.5 shrink-0 transition-opacity`}>
                      <MoreBtn active={courseMenuOpen} title="课程操作" target={{ kind: 'course', course }} />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollapsedCourses((p) => ({ ...p, [course.id]: false }));
                          actions.editFolder('chapter', course.id, undefined, `第${course.chapters.length + 1}章`);
                        }}
                        className={CIRCLE_BTN}
                        title="新建章节"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {!courseCollapsed && (
                    <div className="space-y-1">
                      {course.chapters.map((chapter) => {
                        const chapCollapsed = !!collapsedChapters[chapter.id] && !q;
                        const chapMenuOpen = isMenuOpen('chapter', chapter.id);
                        return (
                          <div key={chapter.id} className="space-y-0.5">
                            <div
                              className={`group flex items-center justify-between pl-2.5 pr-1.5 py-[6.5px] rounded-[10px] transition-colors ${
                                chapMenuOpen ? 'bg-[var(--bg-sidebar-hover)] text-[var(--text-primary)]' : 'text-[var(--text-sidebar)]/90 hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setCollapsedChapters((p) => ({ ...p, [chapter.id]: !p[chapter.id] }))}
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
                                    actions.editFolder('section', chapter.id, undefined, String(chapter.sections.length + 1));
                                  }}
                                  className={CIRCLE_BTN}
                                  title="在本章新建小节"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            {!chapCollapsed && (
                              <div className="space-y-0.5">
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

            {unfiledThreads.length > 0 && (
              <div className="space-y-0.5 pt-1.5">
                <div className="px-3 pb-1 text-[13.5px] font-medium text-[var(--text-muted)]">未归档</div>
                {unfiledThreads.filter(matchesThread).map((th) => renderChatRow(th, 'pl-3', 'unfiled'))}
              </div>
            )}
          </>
        )}
      </div>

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
