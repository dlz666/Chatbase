import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { tools } from '../../../shared/tools.ts';

test('stdio exposes only tools and writes through the HTTP API', async (t) => {
  process.env.CHATBASE_DB = ':memory:';
  process.env.CHATBASE_PORT = '0';
  const { server } = await import('../../../apps/server/src/index.ts');
  if (!server.listening) await once(server, 'listening');
  t.after(() => server.close());
  const port = String((server.address() as AddressInfo).port);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
      env: { CHATBASE_PORT: port },
    })
  );
  t.after(() => client.close());
  const listed = await client.listTools();
  assert.deepEqual(listed.tools.map((t) => t.name).sort(), Object.keys(tools).sort());
  assert.ok(!client.getServerCapabilities()?.prompts);
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  }
  const { createThread, addMessage } = await import('../../../apps/server/src/db.ts');
  const threadId = createThread(null, 'stdio');
  const messageId = addMessage(threadId, { role: 'user', rawContent: 'first message' });
  const tree = await call('list_course_tree', { includeUnfiled: true });
  assert.equal(tree.unfiled[0].id, threadId);
  assert.deepEqual(tree.courses, []);
  const course = await call('create_or_update_hierarchy', { level: 'course', title: 'Course' });
  const chapter = await call('create_or_update_hierarchy', { level: 'chapter', parentId: course.id, title: 'Chapter' });
  const { id } = await call('create_or_update_hierarchy', {
    level: 'section',
    parentId: chapter.id,
    title: 'Test',
  });
  await call('move_node', { kind: 'thread', id: threadId, targetParentId: id });
  const msg = { threadId, messageId };
  await call('update_message_content', { ...msg, editedContent: 'stdio test' });
  await call('upsert_inline_annotation', { ...msg, anchorText: 'stdio', note: 'annotation' });
  await call('set_message_context_flag', { ...msg, includedInContext: false });
  const [first] = await call('get_thread_messages', { threadId });
  assert.equal(first.annotations[0].note, 'annotation');
  assert.equal(first.includedInContext, false);
  assert.equal(
    (await call('search_knowledge_base', { query: 'stdio test' }))[0].messageId,
    messageId
  );

  // Verify newly added thread & course material MCP tools
  const created = await call('create_thread', { parentId: id, title: 'MCP 新建对话' });
  assert.ok(created.id);
  await call('rename_thread', { threadId: created.id, title: 'MCP 重命名对话' });
  const mat = await call('save_text_material', {
    courseId: course.id,
    name: 'notes.md',
    content: '# 核心公式\n$\\vec{\\mu} = IS\\hat{n}$',
  });
  assert.ok(mat.id);
  const mats = await call('list_materials', { courseId: course.id });
  assert.equal(mats.length, 1);
  assert.equal(mats[0].name, 'notes.md');
  const read = await call('read_material', { id: mat.id });
  assert.equal(read.isText, true);
  assert.match(read.content, /核心公式/);
  const moved = await call('organize_material', { id: mat.id, name: 'revision.md', courseId: null });
  assert.equal(moved.courseId, null);
  assert.equal((await call('read_material', { id: mat.id })).content, read.content);
  const proposal = await call('propose_thread_organization', {
    changes: [{ threadId, title: '批量归档' }, { threadId: created.id, targetParentId: null }],
  });
  assert.equal(proposal.status, 'pending');
  assert.equal(proposal.changes.length, 2);
  assert.ok(!listed.tools.some((t) => t.name === 'review_thread_organization'));
  assert.ok(!listed.tools.some((t) => t.name === 'set_library_settings'));
  const directory = mkdtempSync(join(tmpdir(), 'chatbase-library-mcp-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'notes.md'), '本地讲义');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6iAAAALRE9AAAAAElFTkSuQmCC';
  writeFileSync(join(directory, 'figure.png'), Buffer.from(png, 'base64'));
  const set = (enabled: boolean) => fetch('http://127.0.0.1:' + port + '/api/set_library_settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ directory, enabled }),
  });
  assert.ok((await set(true)).ok);
  const files = await call('list_library_files', { query: 'notes' });
  assert.equal(files.entries[0].path, 'notes.md');
  assert.equal((await call('read_library_file', { path: files.entries[0].path })).content, '本地讲义');
  const image = await client.callTool({ name: 'read_library_file', arguments: { path: 'figure.png' } });
  assert.deepEqual((image.content as unknown[])[1], { type: 'image', data: png, mimeType: 'image/png' });
  assert.ok((await set(false)).ok);
  assert.equal((await client.callTool({ name: 'list_library_files', arguments: {} })).isError, true);
});
