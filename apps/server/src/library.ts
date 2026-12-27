import { isUtf8 } from 'node:buffer';
import { readSync } from 'node:fs';
import { lstat, open, readdir, realpath, type FileHandle } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { LibrarySettings } from '../../../shared/pi.ts';
import { tools } from '../../../shared/tools.ts';
import { db } from './db.ts';

const settingsInput = z.object({
  directory: z.string().trim().min(1).max(4096).nullable(),
  enabled: z.boolean(),
});
const unavailable = '无法访问资料库，请检查目录是否存在以及是否有读取权限';
const outside = '仅支持资料库内的相对路径，不能使用上级目录或链接';

function config() {
  return db.get<{ directory: string; enabled: number }>(
    sql`SELECT directory,enabled FROM library_settings WHERE id=1`);
}

async function inspect(directory: string) {
  if (!isAbsolute(directory) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(directory)))
    throw Error('请输入本机文件夹的绝对路径');
  try {
    const canonical = await realpath(directory);
    const entries = await readdir(canonical, { withFileTypes: true });
    return {
      directory: canonical, available: true,
      folders: entries.filter((e) => e.isDirectory()).length,
      files: entries.filter((e) => e.isFile()).length,
    };
  } catch {
    throw Error(unavailable);
  }
}

export async function librarySettings(): Promise<LibrarySettings> {
  const row = config();
  const empty = { directory: row?.directory ?? null, enabled: !!row?.enabled, available: false, folders: 0, files: 0 };
  if (!row) return empty;
  try {
    const details = await inspect(row.directory);
    return details.directory === row.directory ? { ...details, enabled: !!row.enabled } : empty;
  } catch { return empty; }
}

// Only the app settings endpoint can change the root. MCP gets read-only tools.
export async function saveLibrarySettings(input: unknown): Promise<LibrarySettings> {
  const { directory, enabled } = settingsInput.parse(input);
  if (!directory) {
    db.run(sql`DELETE FROM library_settings WHERE id=1`);
    return librarySettings();
  }
  if (!enabled && directory === config()?.directory) {
    // Revocation must work even when the drive is offline.
    db.run(sql`UPDATE library_settings SET enabled=0 WHERE id=1`);
    return librarySettings();
  }
  const details = await inspect(directory);
  db.run(sql`INSERT INTO library_settings(id,directory,enabled) VALUES (1,${details.directory},${+enabled})
    ON CONFLICT(id) DO UPDATE SET directory=excluded.directory,enabled=excluded.enabled`);
  return { ...details, enabled };
}

export function libraryRoot(requireMcp = false) {
  const row = config();
  if (!row) throw Error('请在 Chatbase 左下角的设置中选择资料库目录');
  if (requireMcp && !row.enabled) throw Error('资料库的 Pi MCP 读取权限已关闭');
  return row.directory;
}

function ensureActive(root: string) {
  if (root !== libraryRoot(true)) throw Error('资料库目录已切换，请重新列出文件');
}

export async function checkedPath(root: string, path: string) {
  const parts = path.replaceAll('\\', '/').split('/');
  if ((path && parts[0] === '') || parts.some((p) => p === '..' || /[:\0]/.test(p) ||
    (process.platform === 'win32' && p !== '.' && /[. ]$/.test(p)))) throw Error(outside);
  let full = root;
  for (const part of parts) {
    if (!part || part === '.') continue;
    full = join(full, part);
    const stat = await lstat(full).catch(() => null);
    if (!stat) throw Error('找不到资料库中的文件或目录');
    if (stat.isSymbolicLink()) throw Error(outside);
  }
  const canonical = await realpath(full).catch(() => null);
  if (!canonical || relative(canonical, full)) throw Error(outside);
  return canonical;
}

type Entry = { path: string; type: 'directory' | 'file' };
const byName = new Intl.Collator('zh-CN', { numeric: true });

export async function listLibraryFiles(input: unknown) {
  const root = libraryRoot(true);
  return browseDirectory(root, tools.list_library_files.inputSchema.parse(input), () => ensureActive(root));
}

export async function browseDirectory(root: string, options: z.infer<typeof tools.list_library_files.inputSchema>, validate: () => void) {
  const { path = '', query, recursive = !!query, offset = 0, limit = 80 } = options;
  const start = await checkedPath(root, path);
  const pending = [start];
  const entries: Entry[] = [];
  const term = query?.toLowerCase();
  let skipped = 0, matched = 0, scanned = 0;
  // Breadth first, with a stable order for pagination. Only inspect names, never file contents.
  scan: for (const dir of pending) {
    if (scanned++ % 64 === 0) validate();
    if (dir !== start) {
      const canonical = await realpath(dir).catch(() => null);
      if (!canonical || relative(canonical, dir)) { skipped++; continue; }
    }
    const names = await readdir(dir, { withFileTypes: true }).catch(() => null);
    if (!names) {
      if (dir === start) throw Error('目录无法读取，请确认传入的是文件夹路径');
      skipped++;
      continue;
    }
    names.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || byName.compare(a.name, b.name));
    for (const name of names) {
      if (!name.isDirectory() && !name.isFile()) { skipped++; continue; }
      const full = join(dir, name.name);
      if (recursive && name.isDirectory()) pending.push(full);
      if (term && !name.name.toLowerCase().includes(term)) continue;
      if (matched++ < offset) continue;
      if (entries.length >= limit) break scan;
      entries.push({ path: relative(root, full).replaceAll('\\', '/'), type: name.isDirectory() ? 'directory' : 'file' });
    }
  }
  validate();
  return { root, entries, skipped, nextOffset: matched > offset + limit ? offset + limit : null };
}

const images = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif']]);

async function pdfPages(file: FileHandle, size: number, page: number, pageCount: number) {
  const { getDocumentProxy, getResolvedPDFJS, extractText } = await import('unpdf');
  const { PDFDataRangeTransport } = await getResolvedPDFJS();
  // Read only the ranges requested by PDF.js, including for large textbooks.
  const range = new PDFDataRangeTransport(size, null);
  range.requestDataRange = (begin, end) => {
    const bytes = new Uint8Array(end - begin);
    const n = readSync(file.fd, bytes, 0, bytes.length, begin);
    range.onDataRange(begin, bytes.subarray(0, n));
  };
  const doc = await getDocumentProxy({ range, length: size, disableAutoFetch: true, disableStream: true });
  try {
    if (page > doc.numPages) throw Error(`PDF 共 ${doc.numPages} 页`);
    const count = Math.min(pageCount, doc.numPages - page + 1);
    const pages = Array.from({ length: count }, (_, i) => page + i);
    const { text, totalPages } = await extractText(doc, { pages });
    return {
      page, totalPages, nextPage: page + count <= totalPages ? page + count : null,
      content: text.map((line, i) => `[第 ${page + i} 页]\n${line.trim() || '本页没有可提取的文字'}`).join('\n\n'),
    };
  } finally { await doc.loadingTask.destroy(); }
}

function textChunk(bytes: Buffer, offset: number, maxBytes: number, size: number) {
  let end = Math.min(maxBytes, bytes.length);
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  const chunk = bytes.subarray(0, end);
  if ((!end && bytes.length) || chunk.includes(0) || !isUtf8(chunk)) return null;
  return { content: chunk.toString('utf8'), nextOffset: offset + end < size ? offset + end : null };
}

export async function openCheckedFile(root: string, path: string) {
  const fullPath = await checkedPath(root, path);
  const info = await lstat(fullPath, { bigint: true });
  if (!info.isFile()) throw Error('请指定普通文件');
  const file = await open(fullPath, 'r');
  try {
    const opened = await file.stat({ bigint: true });
    // Electron's Windows Node 22 may report dev=0 for a path and the actual
    // volume serial for its handle. Keep full 64-bit file IDs in both cases.
    const changedVolume = info.dev !== 0n && opened.dev !== info.dev;
    if (changedVolume || opened.ino !== info.ino || relative(await realpath(fullPath), fullPath)) throw Error(outside);
    return { file, fullPath, opened };
  } catch (error) {
    await file.close();
    throw error;
  }
}

export async function readLibraryFile(input: unknown) {
  const { path, format, page = 1, pageCount = 4, offset = 0, maxBytes = 32_000 } = tools.read_library_file.inputSchema.parse(input);
  const root = libraryRoot(true);
  const { file, fullPath, opened } = await openCheckedFile(root, path);
  try {
    const size = Number(opened.size);
    ensureActive(root);
    const meta = { path, fullPath, size };
    const ext = extname(path).toLowerCase();
    const mimeType = images.get(ext);
    if (format !== 'bytes' && ext === '.pdf') {
      const { content, ...pages } = await pdfPages(file, size, page, pageCount);
      const bytes = Buffer.from(content);
      ensureActive(root);
      return { ...meta, ...pages, type: 'pdf', ...textChunk(bytes.subarray(offset), offset, maxBytes, bytes.length) };
    }
    if (format !== 'bytes' && mimeType && size <= 4 * 1024 * 1024) {
      const data = await file.readFile({ encoding: 'base64' });
      ensureActive(root);
      return { ...meta, type: 'image', image: { data, mimeType } };
    }
    const buf = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await file.read(buf, 0, buf.length, offset);
    ensureActive(root);
    const data = buf.subarray(0, bytesRead);
    if (format === 'bytes') {
      return { ...meta, type: 'bytes', base64: data.subarray(0, maxBytes).toString('base64'),
        nextOffset: offset + maxBytes < size ? offset + maxBytes : null };
    }
    const chunk = textChunk(data, offset, maxBytes, size);
    if (chunk) return { ...meta, type: 'text', ...chunk };
    return { ...meta, type: 'binary', hint: '可通过本机路径使用相应工具，或以 format=bytes 分块读取原文件。' };
  } finally { await file.close(); }
}
