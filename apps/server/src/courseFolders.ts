import { lstat, opendir } from 'node:fs/promises';
import type { BigIntStats } from 'node:fs';
import { basename, isAbsolute, join, relative } from 'node:path';
import { sql } from 'drizzle-orm';
import mime from 'mime';
import { z } from 'zod';
import type { CourseFolder, CourseListing } from '../../../shared/bridge.ts';
import { id, tools } from '../../../shared/tools.ts';
import { db } from './db.ts';
import { browseDirectory, checkedPath, libraryRoot, openCheckedFile } from './library.ts';

type Binding = CourseFolder & { courseId: string; root: string };
const current = sql`SELECT f.course_id courseId, f.id, f.path, f.library_root root
  FROM course_folders f JOIN library_settings l ON f.library_root=l.directory`;
const stale = '课程资料文件夹已变更，请重新选择文件';

export function courseFolders() {
  const rows = db.all<Binding>(current);
  return new Map(rows.map(({ courseId, id, path }) => [courseId, { id, path }]));
}

function binding(courseId: string, folderId: string) {
  const row = db.get<Binding>(sql`${current} WHERE f.course_id=${courseId} AND f.id=${folderId}`);
  if (!row) throw Error(stale);
  return row;
}

export async function setCourseFolder(input: unknown) {
  const { courseId, directory } = z.object({
    courseId: id, directory: z.string().trim().min(1).max(4096).nullable(),
  }).parse(input);
  if (!db.get(sql`SELECT 1 FROM courses WHERE id=${courseId}`)) throw Error('课程不存在');
  if (!directory) {
    db.run(sql`DELETE FROM course_folders WHERE course_id=${courseId}`);
    return { id: courseId, folder: null };
  }
  const root = libraryRoot();
  const path = isAbsolute(directory) ? relative(root, directory) : directory;
  const full = await checkedPath(root, path);
  const handle = await opendir(full).catch(() => null);
  if (!handle) throw Error('请选择可读取的文件夹');
  await handle.close();
  if (root !== libraryRoot()) throw Error(stale);
  const previous = db.get<Binding>(sql`${current} WHERE f.course_id=${courseId}`);
  const folder = { id: crypto.randomUUID(), path: relative(root, full).replaceAll('\\', '/') };
  if (previous?.path === folder.path) return { id: courseId, folder: { id: previous.id, path: previous.path } };
  db.run(sql`INSERT INTO course_folders(course_id,id,library_root,path)
    VALUES (${courseId},${folder.id},${root},${folder.path})
    ON CONFLICT(course_id) DO UPDATE SET id=excluded.id, library_root=excluded.library_root, path=excluded.path`);
  return { id: courseId, folder };
}

const listRequest = tools.list_library_files.inputSchema.omit({ recursive: true }).extend({
  courseId: id, folderId: z.uuid(),
});

// A reference is only good for the selected version of the file and the current binding.
function stamp(stat: BigIntStats) {
  return [stat.ino, stat.size, stat.mtimeNs].join('_');
}

export async function listCourseFiles(input: unknown, signal?: AbortSignal): Promise<CourseListing> {
  const { courseId, folderId, ...options } = listRequest.parse(input);
  const folder = binding(courseId, folderId);
  const root = await checkedPath(folder.root, folder.path);
  const validate = () => {
    signal?.throwIfAborted();
    binding(courseId, folderId);
  };
  const page = await browseDirectory(root, options, validate);
  const rows = await Promise.all(page.entries.map(async ({ type, path }) => {
    if (type === 'directory') return { type, path };
    const stat = await lstat(join(root, path), { bigint: true }).catch(() => null);
    if (!stat?.isFile()) return;
    return { type, path, file: {
      id: `folder:${folderId}:${stamp(stat)}:${path}`, name: basename(path),
      size: Number(stat.size), path, folderId, courseId,
    } };
  }));
  validate();
  const entries = rows.filter((item) => item !== undefined);
  return { entries, nextOffset: page.nextOffset, skipped: page.skipped + rows.length - entries.length };
}

export const folderFileId = z.string().max(4300).regex(/^folder:[\da-f-]{36}:\d+_\d+_-?\d+:[^:\0]+$/i);

export function checkFolderFile(threadId: string, key: string) {
  const [, folderId] = key.split(':');
  const folder = db.get<Binding>(sql`${current} JOIN threads t ON t.course_id=f.course_id
    WHERE t.id=${threadId} AND f.id=${folderId}`);
  if (!folder) throw Error('文件夹已变更或资料不属于当前课程，请重新选择');
  return folder;
}

export async function readFolderAttachment(threadId: string, key: string, remaining: number) {
  const [, , expected, path] = key.split(':');
  const folder = checkFolderFile(threadId, key);
  const root = await checkedPath(folder.root, folder.path);
  const { file, fullPath, opened } = await openCheckedFile(root, path);
  try {
    const size = Number(opened.size);
    if (!size) throw Error('无法发送空文件');
    if (size > remaining) throw Error('单次发送的附件合计不能超过 20 MB');
    if (stamp(opened) !== expected) throw Error('文件已更新，请重新选择');
    const content = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(content, offset, size - offset, offset);
      if (!bytesRead) throw Error('文件读取不完整，请重新选择');
      offset += bytesRead;
    }
    if (stamp(await file.stat({ bigint: true })) !== expected) throw Error('读取期间文件已变化，请重新选择');
    return { name: basename(fullPath), mime: mime.getType(fullPath) ?? 'application/octet-stream', content };
  } finally { await file.close(); }
}
