import { useMemo, useState } from 'react';
import {
  ArrowUpRight, BookMarked, BookOpen, ChevronDown, ChevronRight, Folder, History,
  Layers, MessageSquare, MoreHorizontal, Plus, SquarePen,
} from 'lucide-react';
import type { ConversationThread, CourseNode } from '../types/study';
import type { ShowNodeMenu } from './nodeMenu';
import type { SidebarActions } from './Sidebar';

interface CourseHubProps {
  courses: CourseNode[];
  threads: ConversationThread[];
  actions: Pick<SidebarActions, 'selectSection' | 'selectThread' | 'editFolder' | 'newQuickChat'>;
  openMenu: ShowNodeMenu;
}

const row = 'w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--bg-hover)] cursor-pointer transition-colors';
const more = 'shrink-0 p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer';
const meta = 'shrink-0 text-[12.5px] text-[var(--text-muted)] tabular-nums';

export function CourseHubView({ courses, threads, actions, openMenu }: CourseHubProps) {
  // Keep the server's most-recent-first order, independent of sidebar pins and filters.
  const { byCourse, byParent } = useMemo(() => {
    const byCourse = new Map<string, ConversationThread[]>();
    const byParent = new Map<string, ConversationThread[]>();
    for (const thread of threads) {
      if (!thread.courseId || !thread.parentId) continue;
      if (!byCourse.has(thread.courseId)) byCourse.set(thread.courseId, []);
      if (!byParent.has(thread.parentId)) byParent.set(thread.parentId, []);
      byCourse.get(thread.courseId)!.push(thread);
      byParent.get(thread.parentId)!.push(thread);
    }
    return { byCourse, byParent };
  }, [threads]);

  const create = (
    <button type="button" onClick={() => actions.editFolder('course')}
      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--text-primary)] text-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium hover:opacity-85 cursor-pointer">
      <Plus size={16} />新建课程
    </button>
  );

  return (
    <div className="h-full overflow-y-auto px-4 py-8 sm:px-6 sm:py-12">
      <div className="max-w-[var(--chat-width)] mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <Layers size={24} strokeWidth={1.6} className="text-[var(--text-secondary)]" />
            <h1 className="text-[24px] font-semibold tracking-tight">全部课程</h1>
            {courses.length > 0 && <span className="text-sm text-[var(--text-muted)]">{courses.length} 门</span>}
          </div>
          {courses.length > 0 && create}
        </div>
        {courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] py-12 text-center space-y-4">
            <BookOpen className="mx-auto text-[var(--text-muted)]" size={32} strokeWidth={1.5} />
            <p className="text-sm text-[var(--text-secondary)]">还没有课程</p>
            {create}
          </div>
        ) : (
          <div className="space-y-4">
            {courses.map((course) => (
              <CourseCard key={course.id} course={course} threads={byCourse.get(course.id) ?? []}
                byParent={byParent} actions={actions} openMenu={openMenu} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CourseCard({ course, threads, byParent, actions, openMenu }: Omit<CourseHubProps, 'courses'> & {
  course: CourseNode;
  byParent: Map<string, ConversationThread[]>;
}) {
  const [expanded, setExpanded] = useState(false);
  const sections = course.chapters.reduce((total, chapter) => total + chapter.sections.length, 0);
  const latest = threads[0];
  const Book = expanded ? BookOpen : BookMarked;
  const newChapter = () => actions.editFolder('chapter', course.id, undefined, '第' + (course.chapters.length + 1) + '章');

  const threadRow = (thread: ConversationThread, recent = false) => (
    <button type="button" key={thread.id} className={row} title={thread.title}
      onContextMenu={(e) => openMenu(e, { kind: 'thread', thread })} onClick={() => actions.selectThread(thread.id)}>
      {recent ? (
        <span className="inline-flex items-center gap-2 shrink-0 text-[13px] text-[var(--text-muted)]">
          <History size={15} />最近对话
        </span>
      ) : <MessageSquare size={15} className="shrink-0 text-[var(--text-muted)]" />}
      <span className="flex-1 truncate">{thread.title}</span>
      <span className={meta}>{thread.updatedAt}</span>
      {recent && <ArrowUpRight size={15} className="shrink-0 text-[var(--text-muted)]" />}
    </button>
  );

  return (
    <article className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
      <div className="flex items-center pr-3 hover:bg-[var(--bg-hover)] transition-colors"
        onContextMenu={(e) => openMenu(e, { kind: 'course', course })}>
        <h2 className="flex-1 min-w-0">
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
            className="flex w-full items-center gap-3.5 p-5 pr-2 text-left cursor-pointer focus-visible:-outline-offset-2">
            <span className="grid place-items-center size-10 shrink-0 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-line)]">
              <Book size={21} strokeWidth={1.7} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold [overflow-wrap:anywhere]">{course.title}</span>
              {course.subtitle && <span title={course.subtitle}
                className={'block text-sm text-[var(--text-secondary)] mt-0.5 ' + (expanded ? '[overflow-wrap:anywhere]' : 'truncate')}>{course.subtitle}</span>}
              <span className="block mt-1 text-[13px] text-[var(--text-secondary)]">
                {course.chapters.length} 章 · {sections} 小节 · {threads.length} 个对话
              </span>
            </span>
            <ChevronDown size={17} className={'shrink-0 text-[var(--text-muted)] motion-safe:transition-transform ' + (expanded ? 'rotate-180' : '')} />
          </button>
        </h2>
        <button type="button" className={more} aria-label={course.title + '的课程操作'} aria-haspopup="menu"
          onClick={(e) => openMenu(e, { kind: 'course', course })}><MoreHorizontal size={18} /></button>
      </div>
      <div className="mx-2 border-t border-[var(--border-subtle)] py-1.5">
        {expanded ? (
          <>
            {byParent.get(course.id)?.map((thread) => threadRow(thread))}
            {course.chapters.map((chapter) => (
              <div key={chapter.id} className="py-1">
                <div className="flex items-center gap-2 pl-3 pr-1" onContextMenu={(e) => openMenu(e, { kind: 'chapter', course, chapter })}>
                  <h3 className="flex-1 text-sm font-medium text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                    {chapter.code && chapter.code + ' · '}{chapter.title}
                  </h3>
                  <button type="button" className={more} aria-label={chapter.title + '的章节操作'} aria-haspopup="menu"
                    onClick={(e) => openMenu(e, { kind: 'chapter', course, chapter })}><MoreHorizontal size={16} /></button>
                </div>
                <div className="ml-3.5 pl-1 border-l border-[var(--border-subtle)]">
                  {byParent.get(chapter.id)?.map((thread) => threadRow(thread))}
                  {chapter.sections.map((section) => (
                    <button type="button" key={section.id} className={row}
                      onContextMenu={(e) => openMenu(e, { kind: 'section', course, chapter, section })}
                      onClick={() => actions.selectSection(section.id)}>
                      <Folder size={16} className="shrink-0 text-[var(--text-muted)]" />
                      <span className="flex-1 [overflow-wrap:anywhere]">{section.code} {section.title}</span>
                      <span className={meta}>{byParent.get(section.id)?.length ?? 0} 个对话</span>
                      <ChevronRight size={15} className="shrink-0 text-[var(--text-muted)]" />
                    </button>
                  ))}
                  {!chapter.sections.length && (
                    <button type="button" className={row + ' text-[var(--text-secondary)]'}
                      onClick={() => actions.editFolder('section', chapter.id, undefined, '1')}><Plus size={16} />新建小节</button>
                  )}
                </div>
              </div>
            ))}
            <button type="button" className={row + ' text-[var(--text-secondary)]'} onClick={newChapter}>
              <Plus size={16} />新建章节
            </button>
          </>
        ) : latest ? threadRow(latest, true) : (
          <button type="button" className={row + ' text-[var(--text-secondary)]'} onClick={() => actions.newQuickChat(course.id)}>
            <SquarePen size={15} />在本课程新建对话
          </button>
        )}
      </div>
    </article>
  );
}
