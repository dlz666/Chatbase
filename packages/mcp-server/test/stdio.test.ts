import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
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
});
