import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

const dir = mkdtempSync(join(tmpdir(), 'chatbase-agent-'));
const cli = join(dir, 'cli.mjs');
writeFileSync(cli, `
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
for (const flag of ['--no-session', '--no-tools', '--no-mcp', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-approve'])
  assert.ok(process.argv.includes(flag));
const send = (event) => console.log(JSON.stringify(event));
const model = { id:'sample', provider:'mock', input:['text'], headers:{Authorization:'never-share'} };
for await (const line of createInterface({ input: process.stdin })) {
  const {id, type, message} = JSON.parse(line);
  const reply = data => send({ type:'response', success:true, id, data });
  if (type === 'get_state') reply({model});
  if (type === 'get_available_models') reply({models:[model]});
  if (type === 'prompt') {
    assert.ok(!message.startsWith('!'));
    assert.ok(!message.includes('hidden-message'));
    assert.ok(message.includes('lecture notes'));
    reply({});
    send({ type:'message_end', message:{role:'assistant',stopReason:'stop',content:[
      {type:'thinking',text:'hidden'}, {type:'text',text:'suggestion'}
    ]}});
    send({type:'agent_settled'});
  }
}
`);
process.env.CHATBASE_DB = ':memory:';
process.env.CHATBASE_PORT = '0';
process.env.CHATBASE_PI_CLI = cli;
const { server } = await import('../src/index.ts');
const { createThread, addMessage, messages } = await import('../src/db.ts');
if (!server.listening) await once(server, 'listening');
const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/';
after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

async function api(name: string, data: object = {}) {
  const response = await fetch(base + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const body = await response.json();
  if (!response.ok) throw Error(body.error);
  return body;
}

test('local agent uses read-only ephemeral RPC and only explicitly attached course files', async () => {
  const threadId = createThread(null, 'Local agent');
  addMessage(threadId, { role: 'user', rawContent: 'hidden-message', includedInContext: false });
  const messageId = addMessage(threadId, { role: 'assistant', rawContent: 'current' });
  const file = await api('save_text_material', { name: 'notes.md', content: 'lecture notes', courseId: null });
  const input = { threadId, messageId, expectedContent: 'current', instruction: '!not a command', mode: 'ask', materialIds: [file.id] };
  assert.deepEqual(await api('agent_models'), { current: 'mock/sample', available: ['mock/sample'] });
  assert.deepEqual(await api('agent_request', input), { text: 'suggestion', model: 'mock/sample' });
  assert.equal(messages(threadId).length, 2);
  assert.equal(messages(threadId)[1].editedContent, null);
  await assert.rejects(api('agent_request', { ...input, mode: 'edit', selectedText: 'r' }), /唯一定位/);
  await assert.rejects(api('agent_request', { ...input, model: 'fake/other' }), /模型不可用/);
  const course = await api('create_or_update_hierarchy', { level: 'course', title: 'Other' });
  const other = await api('save_text_material', { name: 'test.md', content: 'test', courseId: course.id });
  await assert.rejects(api('agent_request', { ...input, materialIds: [other.id] }), /不属于当前课程/);
  await assert.rejects(api('pi_prompt'), /未知/);
  await api('update_message_content', { threadId, messageId, editedContent: 'updated', expectedContent: 'current' });
  await assert.rejects(api('update_message_content', { threadId, messageId, expectedContent: 'current', editedContent: 'stale' }), /已更新/);
  await assert.rejects(api('agent_request', input), /已更新/);
  assert.equal(messages(threadId)[1].editedContent, 'updated');
});

test('organization preview, apply, undo and conflict rollback are atomic', async () => {
  const a = createThread(null, 'A'), b = createThread(null, 'B');
  const { sectionId } = await api('create_folder', { level: 'course', title: 'Physics' });
  const changes = [{threadId: a, title:'A2', targetParentId: sectionId}, {threadId:b, title:'B2'}];
  const propose = () => api('propose_thread_organization', {changes});
  const first = await propose();
  const getA = async () => (await api('state')).threads.find((t: {id:string}) => t.id === a);
  assert.equal((await getA()).title, 'A');
  await api('review_thread_organization', {id:first.id, operation:'apply'});
  assert.equal((await getA()).sectionId, sectionId);
  assert.equal((await getA()).title, 'A2');
  await api('review_thread_organization', {id:first.id, operation:'undo'});
  assert.equal((await getA()).parentId, null);
  assert.equal((await getA()).title, 'A');
  const next = await propose();
  await api('rename_thread', {threadId:b, title:'conflict'});
  await assert.rejects(api('review_thread_organization', {id:next.id, operation:'apply'}), /已变更/);
  assert.equal((await getA()).title, 'A');
  await api('review_thread_organization', {id:next.id, operation:'dismiss'});
  assert.equal((await api('state')).plans, undefined);
});
