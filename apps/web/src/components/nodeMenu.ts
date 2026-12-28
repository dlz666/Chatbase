import { ExternalLink, FolderInput, FolderOpen, Inbox, Layers, Pencil, Pin, PinOff, Plus, SquarePen, Trash2 } from 'lucide-react';
import type { MouseEvent } from 'react';
import { PROVIDER_META, type CourseNode } from '../types/study';
import type { ContextMenuTarget, SidebarActions } from './Sidebar';
import type { MenuItem } from './ActionMenu';

export type ShowNodeMenu = (event: MouseEvent<HTMLElement>, target: ContextMenuTarget) => void;

export function menuNode(target: ContextMenuTarget) {
  return target.kind === 'thread' ? target.thread : target.kind === 'section' ? target.section
    : target.kind === 'chapter' ? target.chapter : target.course;
}

export function nodeMenu(target: ContextMenuTarget, courses: CourseNode[], actions: SidebarActions): MenuItem[] {
  const label = { course: '课程', chapter: '章节', section: '小节', thread: '对话' }[target.kind];
  const item = menuNode(target);
  const remove: MenuItem = {
    icon: Trash2, label: '删除' + label, danger: true, divider: true,
    run: () => {
      const details = target.kind === 'thread' ? '本地消息将被删除，网页原对话会保留。'
        : '下级目录会一并删除，对话和磁盘上的资料会保留。';
      if (window.confirm('删除' + label + '「' + item.title + '」？\n' + details + '此操作无法撤销。'))
        actions.deleteNode(target.kind, item.id);
    },
  };
  const create: MenuItem = { icon: SquarePen, label: '在此新建对话', run: () => actions.newQuickChat(item.id) };
  if (target.kind === 'course') {
    const { course } = target;
    return [
      create,
      { icon: Plus, label: '新建章节', run: () => actions.editFolder('chapter', course.id, undefined, '第' + (course.chapters.length + 1) + '章') },
      { icon: Pencil, label: '编辑课程', run: () => actions.editFolder('course', undefined, course) },
      { icon: FolderOpen, label: course.folder ? '管理资料文件夹' : '关联资料文件夹', run: () => actions.manageFolder(course) },
      { icon: Layers, label: '新建课程', run: () => actions.editFolder('course') },
      remove,
    ];
  }

  const kind = target.kind;
  function move(label: string, destinations: { id: string | null; title: string }[], parent: string | null): MenuItem {
    return {
      label, icon: FolderInput, disabled: !destinations.some((d) => d.id !== parent),
      choices: destinations.map(({ id, title }) => ({
        label: title, disabled: id === parent, icon: !id ? Inbox : undefined,
        run: () => actions.moveNode(kind, item.id, id),
      })),
    };
  }
  if (target.kind === 'chapter') {
    const { chapter, course } = target;
    return [
      create,
      { icon: Plus, label: '新建小节', run: () => actions.editFolder('section', chapter.id, undefined, String(chapter.sections.length + 1)) },
      { icon: Pencil, label: '编辑章节', run: () => actions.editFolder('chapter', course.id, chapter) },
      move('移至课程', courses, course.id),
      remove,
    ];
  }
  const destinations = courses.flatMap((course) => {
    const rows = target.kind === 'thread' ? [{ id: course.id, title: course.title }] : [];
    for (const chapter of course.chapters) {
      const path = course.title + ' / ' + (chapter.code + ' ' + chapter.title).trim();
      rows.push({ id: chapter.id, title: path });
      if (target.kind === 'thread') {
        for (const section of chapter.sections) {
          rows.push({ id: section.id, title: path + ' / ' + (section.code + ' ' + section.title).trim() });
        }
      }
    }
    return rows;
  });
  if (target.kind === 'section') {
    const { section, chapter } = target;
    return [
      create,
      { icon: section.pinned ? PinOff : Pin, label: section.pinned ? '取消置顶小节' : '置顶小节', run: () => actions.pin('section', section.id) },
      { icon: Pencil, label: '编辑小节', run: () => actions.editFolder('section', chapter.id, section) },
      move('移至章节', destinations, chapter.id),
      remove,
    ];
  }
  const { thread } = target;
  return [
    { icon: thread.pinned ? PinOff : Pin, label: thread.pinned ? '取消置顶' : '置顶对话', run: () => actions.pin('thread', thread.id) },
    { icon: Pencil, label: '编辑标题', run: () => actions.renameThread(thread) },
    move('移动对话', [{ id: null, title: '移至未归档' }, ...destinations], thread.parentId),
    ...(thread.originals ?? []).map((link) => ({
      icon: ExternalLink, label: '打开 ' + PROVIDER_META[link.provider].shortLabel + ' 原对话',
      run: () => actions.openOriginal(thread.id, link),
    })),
    remove,
  ];
}
