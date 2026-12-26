import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_MATERIAL_BYTES, MAX_MATERIALS, type Attachment, type CourseMaterial } from '../../../shared/bridge.ts';
import { id } from '../../../shared/tools.ts';
import { db } from './db.ts';

const filename = z.string().trim().min(1).max(255).regex(/^[^/\\\x00-\x1f]+$/);
export const attachmentNames = z.array(filename).max(MAX_MATERIALS).optional();
export const materialIds = z.array(z.uuid()).max(MAX_MATERIALS).optional();

export function listMaterials() {
  return db.all<CourseMaterial>(sql`SELECT id,course_id courseId,name,length(content) size FROM course_materials ORDER BY rowid DESC`);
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

export function loadAttachments(threadId: string, ids?: string[]): Attachment[] | undefined {
  if (!ids?.length) return;
  const names = new Set<string>();
  let total = 0;
  return ids.map((key) => {
    const file = db.get<{ name: string; mime: string; content: Buffer }>(sql`
      SELECT f.name,f.mime,f.content FROM course_materials f
      JOIN threads t ON t.course_id IS f.course_id WHERE t.id=${threadId} AND f.id=${key}`);
    if (!file) throw Error('资料已移除或不属于当前课程，请重新选择');
    if (names.has(file.name)) throw Error('一次只能发送一份同名资料');
    names.add(file.name);
    total += file.content.length;
    if (total > MAX_MATERIAL_BYTES) throw Error('单次发送的附件合计不能超过 20 MB');
    return { name: file.name, type: file.mime, base64: file.content.toString('base64') };
  });
}
