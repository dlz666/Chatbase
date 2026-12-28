import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowedDownloadUrl, checkLatest, downloadInstaller, newer, releasesApi } from '../src/releases.ts';

const bytes = Buffer.from('fixture bytes');
const name = 'Chatbase-Setup-0.2.10.exe';
const url = 'https://github.com/dlz666/Chatbase/releases/download/v0.2.10/' + name;
const asset = {
  name, browser_download_url: url, state: 'uploaded', size: bytes.length,
  digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
};
const metadata = { tag_name: 'v0.2.10', draft: false, prerelease: false, assets: [asset] };
const check = (changes = {}) => checkLatest(async (endpoint) => {
  assert.equal(endpoint, releasesApi);
  return Response.json({ ...metadata, ...changes });
});

test('only offer strictly newer stable releases with the versioned Windows installer', async () => {
  assert.equal(newer('0.2.10', '0.2.9'), true);
  assert.equal(newer('0.2.10', '0.3.0'), false);
  assert.equal(newer('0.2.10', '0.2.10'), false);
  assert.equal((await check()).installer?.url, url);
  assert.equal((await check({ assets: [] })).installer, undefined);
  for (const changes of [{ prerelease: true }, { draft: true }, { tag_name: 'v0.2.10-rc1' }])
    await assert.rejects(check(changes), /正式版本/);
  for (const changes of [{ browser_download_url: 'https://example.com/' + name }, { digest: null }, { size: -1 }])
    await assert.rejects(check({ assets: [{ ...asset, ...changes }] }), /已停止更新/);
});

test('download allowlist rejects other repos, lookalike domains and insecure redirects', () => {
  assert.ok(allowedDownloadUrl(url));
  assert.ok(allowedDownloadUrl('https://release-assets.githubusercontent.com/path?token=fixture'));
  assert.ok(!allowedDownloadUrl(url.replace('dlz666', 'another')));
  assert.ok(!allowedDownloadUrl(url.replace('github.com', 'github.com.invalid')));
  assert.ok(!allowedDownloadUrl(url.replace('https:', 'http:')));
});

test('check handles offline, unexpected redirects and GitHub rate limiting', async () => {
  await assert.rejects(checkLatest(async () => { throw Error('offline'); }), /offline/);
  await assert.rejects(checkLatest(async () => Object.defineProperty(Response.json(metadata), 'url', { value: url })), /地址异常/);
  await assert.rejects(checkLatest(async () => new Response('', { status: 429 })), /频率/);
});

test('stream download reports progress and removes truncated, oversized and corrupt installers', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'chatbase-release-test-'));
  const file = (await check()).installer!;
  const progress: number[] = [];
  const receive = (payload: Buffer, host = 'release-assets.githubusercontent.com') => downloadInstaller(async () =>
    Object.defineProperty(new Response(payload), 'url', { value: 'https://' + host + '/asset' }),
    file, parent, p => progress.push(p));
  try {
    await assert.rejects(receive(bytes, 'example.org'), /下载地址/);
    await assert.rejects(receive(Buffer.alloc(bytes.length)), /校验失败/);
    await assert.rejects(receive(bytes.subarray(2)), /校验失败/);
    await assert.rejects(receive(Buffer.alloc(bytes.length + 1)), /超出/);
    assert.deepEqual(await readdir(parent), []);
    const dest = await receive(bytes);
    assert.deepEqual(await readFile(dest), bytes);
    assert.equal(progress.at(-1), 100);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
