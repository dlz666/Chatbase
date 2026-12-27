import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';

process.env.CHATBASE_DB = ':memory:';
const { saveLibrarySettings, librarySettings, listLibraryFiles, readLibraryFile } = await import('../src/library.ts');
const base = mkdtempSync(join(tmpdir(), 'chatbase-library-'));
const root = join(base, '课程 笔记'), other = join(base, '其他');
const nested = join(root, 'Course', '统计');
mkdirSync(nested, { recursive: true });
mkdirSync(other);
const text = '中文分块读取测试，UTF-8。'.repeat(4);
writeFileSync(join(nested, '第一讲.md'), text);
writeFileSync(join(root, 'hello.txt'), 'hello');
writeFileSync(join(root, 'data.bin'), Buffer.from([0, 255, 1, 3]));
writeFileSync(join(other, 'outside.txt'), 'not selected');
after(() => rmSync(base, { recursive: true, force: true }));

// A small, local, two-page PDF with a valid cross-reference table.
function pdf() {
  const stream = (label: string) => {
    const body = 'BT /F1 12 Tf 30 60 Td (' + label + ') Tj ET';
    return '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
  };
  const page = (id: number) => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 5 0 R >> >> /Contents ' + id + ' 0 R >>';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    page(6), page(7), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', stream('chapter one'), stream('chapter two')];
  let data = '%PDF-1.4\n';
  const offsets = objects.map((obj, index) => {
    const offset = data.length;
    data += (index + 1) + ' 0 obj\n' + obj + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return data + 'xref\n0 8\n0000000000 65535 f \n' + offsets.join('') + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + data.length + '\n%%EOF\n';
}

test('library lists, searches nested names, pages UTF-8 and reads binary ranges and PDF pages', { timeout: 12000 }, async () => {
  await assert.rejects(listLibraryFiles({}), /选择资料库/);
  const settings = await saveLibrarySettings({ directory: root, enabled: true });
  assert.equal(settings.folders, 1);
  assert.equal(settings.files, 2);
  assert.deepEqual(await librarySettings(), settings);
  await assert.rejects(saveLibrarySettings({ directory: join(root, 'hello.txt'), enabled: true }), /无法访问/);
  assert.deepEqual(await librarySettings(), settings);
  const page = await listLibraryFiles({ limit: 1 });
  assert.deepEqual(page.entries, [{ path: 'Course', type: 'directory' }]);
  assert.equal(page.nextOffset, 1);
  assert.equal((await listLibraryFiles({ offset: page.nextOffset })).entries.length, 2);
  const found = await listLibraryFiles({ query: '第一讲' });
  assert.deepEqual(found.entries, [{ path: 'Course/统计/第一讲.md', type: 'file' }]);
  let content = '';
  let offset: number | null = 0;
  while (offset !== null) {
    const part = await readLibraryFile({ path: found.entries[0].path, offset, maxBytes: 16 });
    assert.ok('content' in part && 'nextOffset' in part);
    content += part.content;
    assert.notEqual(part.nextOffset, undefined);
    offset = part.nextOffset ?? null;
  }
  assert.equal(content, text);
  const binary = await readLibraryFile({ path: 'data.bin', format: 'bytes', offset: 1 });
  assert.ok('base64' in binary);
  assert.equal(binary.base64, Buffer.from([255, 1, 3]).toString('base64'));
  writeFileSync(join(nested, 'lecture.pdf'), pdf());
  const result = await readLibraryFile({ path: 'Course/统计/lecture.pdf', page: 2, pageCount: 1 });
  assert.ok('content' in result && 'totalPages' in result);
  assert.equal(result.totalPages, 2);
  assert.match(result.content!, /chapter two/);
  assert.doesNotMatch(result.content!, /chapter one/);
});

test('library rejects escape paths, junctions, revoked access and files from a previous root', async () => {
  await saveLibrarySettings({ directory: root, enabled: true });
  symlinkSync(other, join(root, 'jump'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const path of ['../其他/outside.txt', '..\\其他\\outside.txt', join(other, 'outside.txt'), 'jump/outside.txt', 'hello.txt:stream']) {
    await assert.rejects(readLibraryFile({ path }), /相对路径/);
  }
  await assert.rejects(listLibraryFiles({ path: 'jump' }), /相对路径/);
  assert.equal((await listLibraryFiles({ query: 'outside' })).entries.length, 0);
  await saveLibrarySettings({ directory: other, enabled: true });
  await assert.rejects(readLibraryFile({ path: 'hello.txt' }), /找不到/);
  assert.equal((await listLibraryFiles({})).entries[0].path, 'outside.txt');
  await saveLibrarySettings({ directory: other, enabled: false });
  await assert.rejects(readLibraryFile({ path: 'outside.txt' }), /关闭/);
  await assert.rejects(listLibraryFiles({}), /关闭/);
  await saveLibrarySettings({ directory: null, enabled: false });
  assert.equal((await librarySettings()).directory, null);
});
