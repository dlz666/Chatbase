import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_MATERIAL_BYTES, MAX_MATERIALS, type Attachment, type CourseMaterial } from '../../../shared/bridge.ts';
import { id, tools } from '../../../shared/tools.ts';
import { db } from './db.ts';
import { checkFolderFile, folderFileId, readFolderAttachment } from './courseFolders.ts';

const filename = z.string().trim().min(1).max(255).regex(/^[^/\\\x00-\x1f]+$/);
export const attachmentNames = z.array(filename).max(MAX_MATERIALS).optional();
export const materialIds = z.array(z.union([z.uuid(), folderFileId])).max(MAX_MATERIALS).optional();

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.tex', '.csv', '.tsv', '.json', '.yaml', '.yml',
  '.xml', '.html', '.htm', '.css', '.js', '.jsx', '.ts', '.tsx', '.py', '.c',
  '.cpp', '.h', '.hpp', '.java', '.rs', '.go', '.sh', '.ps1', '.sql', '.svg',
]);

export function isTextMaterial(mime: string, name: string): boolean {
  if (/^(text\/|application\/(json|xml|javascript|typescript|x-tex|x-yaml))/i.test(mime)) return true;
  return TEXT_EXTS.has(extname(name).toLowerCase());
}

export function listMaterials(courseId?: string | null) {
  if (courseId === undefined) {
    return db.all<CourseMaterial>(sql`SELECT id,course_id courseId,name,length(content) size FROM course_materials ORDER BY rowid DESC`);
  }
  return db.all<CourseMaterial>(
    sql`SELECT id,course_id courseId,name,length(content) size FROM course_materials WHERE course_id IS ${courseId} ORDER BY rowid DESC`
  );
}

export function saveMaterial(input: unknown) {
  const { courseId, name, type, base64 } = z.object({
    courseId: id.nullable(),
    name: filename,
    type: z.string().max(128).regex(/^[\x20-\x7e]*$/),
    base64: z.string().min(1),
  }).parse(input);
  const content = Buffer.from(base64, 'base64');
  if (content.length > MAX_MATERIAL_BYTES || !content.length || content.toString('base64') !== base64)
    throw Error('文件内容无效或超过 20 MB');
  const key = crypto.randomUUID();
  db.run(sql`INSERT INTO course_materials(id,course_id,name,mime,content)
    VALUES (${key},${courseId},${name},${type},${content})`);
  return { id: key };
}

export function organizeMaterial(data: unknown) {
  const { id: key, name, courseId } = tools.organize_material.inputSchema.parse(data);
  if (name === undefined && courseId === undefined) throw Error('请指定新文件名或目标课程');
  const row = db.get<{ name: string; courseId: string | null }>(sql`
    SELECT name, course_id courseId FROM course_materials WHERE id=${key}`);
  if (!row) throw Error('资料不存在');
  const next = { id: key, name: name ? filename.parse(name) : row.name, courseId: courseId === undefined ? row.courseId : courseId };
  db.run(sql`UPDATE course_materials SET course_id=${next.courseId}, name=${next.name} WHERE id=${key}`);
  return next;
}

export function saveTextMaterial(input: unknown) {
  const { courseId, name, content, mime } = z.object({
    courseId: id.nullable(),
    name: filename,
    content: z.string().min(1),
    mime: z.string().max(128).regex(/^[\x20-\x7e]*$/).optional(),
  }).parse(input);
  const buf = Buffer.from(content, 'utf8');
  if (buf.length > MAX_MATERIAL_BYTES) throw Error('文件内容超过 20 MB');
  const key = crypto.randomUUID();
  db.run(sql`INSERT INTO course_materials(id,course_id,name,mime,content)
    VALUES (${key},${courseId},${name},${mime || 'text/markdown'},${buf})`);
  return { id: key, name, size: buf.length };
}

export function readMaterial(input: unknown) {
  const { id: materialId, maxChars = 40_000 } = z.object({
    id: z.uuid(),
    maxChars: z.number().int().min(100).max(200_000).optional(),
  }).parse(input);
  const row = db.get<{ id: string; courseId: string | null; name: string; mime: string; content: Buffer }>(
    sql`SELECT id,course_id courseId,name,mime,content FROM course_materials WHERE id=${materialId}`
  );
  if (!row) throw Error('资料不存在');
  const size = row.content.length;
  if (isTextMaterial(row.mime, row.name)) {
    const full = row.content.toString('utf8');
    const truncated = full.length > maxChars;
    return {
      id: row.id,
      courseId: row.courseId,
      name: row.name,
      mime: row.mime,
      size,
      isText: true,
      truncated,
      content: truncated ? full.slice(0, maxChars) : full,
    };
  }
  const exportDir = join(tmpdir(), 'chatbase-materials');
  mkdirSync(exportDir, { recursive: true });
  const safeName = row.name.replace(/[^\w.\-\u4e00-\u9fff]+/g, '_');
  const tempFilePath = join(exportDir, `${row.id.slice(0, 8)}-${safeName}`);
  writeFileSync(tempFilePath, row.content);
  return {
    id: row.id,
    courseId: row.courseId,
    name: row.name,
    mime: row.mime,
    size,
    isText: false,
    tempFilePath,
  };
}

export async function loadAttachments(threadId: string, ids?: string[]): Promise<Attachment[] | undefined> {
  if (!ids?.length) return;
  const names = new Set<string>();
  const result: Attachment[] = [];
  let total = 0;
  const fromDisk = new Map<string, Awaited<ReturnType<typeof readFolderAttachment>>>();
  for (const key of ids) {
    if (!key.startsWith('folder:')) continue;
    const file = await readFolderAttachment(threadId, key, MAX_MATERIAL_BYTES - total);
    fromDisk.set(key, file);
    total += file.content.length;
  }
  // Recheck all bindings after asynchronous disk I/O, before dispatching any file.
  for (const key of ids) {
    if (fromDisk.has(key)) checkFolderFile(threadId, key);
    const file = fromDisk.get(key) ?? db.get<{ name: string; mime: string; content: Buffer }>(sql`
      SELECT f.name,f.mime,f.content FROM course_materials f
      JOIN threads t ON t.course_id IS f.course_id WHERE t.id=${threadId} AND f.id=${key}`);
    if (!file) throw Error('资料已移除或不属于当前课程，请重新选择');
    if (names.has(file.name)) throw Error('一次只能发送一份同名资料');
    names.add(file.name);
    if (!fromDisk.has(key)) total += file.content.length;
    if (total > MAX_MATERIAL_BYTES) throw Error('单次发送的附件合计不能超过 20 MB');
    result.push({ name: file.name, type: file.mime, base64: file.content.toString('base64') });
  }
  return result;
}
