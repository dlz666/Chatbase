import { createHash } from 'node:crypto';
import { mkdtemp, open, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';

const repo = 'dlz666/Chatbase';
export const releasesApi = 'https://api.github.com/repos/' + repo + '/releases/latest';
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Installer = { name: string; url: string; hash: string; size: number };
export type Release = { version: string; installer?: Installer };

export function newer(latest: string, current: string) {
  if (!versionPattern.test(latest) || !versionPattern.test(current)) throw Error('无法识别版本号');
  const a = latest.split('.').map(Number), b = current.split('.').map(Number);
  const first = a.findIndex((n, i) => n !== b[i]);
  return first >= 0 && a[first] > b[first];
}

export function allowedDownloadUrl(raw: string) {
  try {
    const url = new URL(raw);
    return !url.username && !url.password && !url.port && url.protocol === 'https:' &&
      (url.hostname === 'github.com' && url.pathname.startsWith('/' + repo + '/releases/download/') ||
       url.hostname === 'release-assets.githubusercontent.com' || url.hostname === 'objects.githubusercontent.com');
  } catch { return false; }
}

export async function checkLatest(request: Fetch): Promise<Release> {
  const response = await request(releasesApi, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Chatbase-Desktop' },
    redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw Error(response.status === 403 || response.status === 429
    ? 'GitHub 限制了请求频率，请稍后再试' : '读取 GitHub Release 失败（HTTP ' + response.status + '）');
  if (response.url && response.url !== releasesApi) throw Error('GitHub 版本信息地址异常，已停止更新');
  const data = await response.json();
  const tag = data?.tag_name;
  const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
  if (!versionPattern.test(version) || data.draft !== false || data.prerelease !== false)
    throw Error('GitHub 未返回有效的正式版本');
  const name = 'Chatbase-Setup-' + version + '.exe';
  const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name;
  const file = Array.isArray(data.assets) && data.assets.find((a: { name: string }) => a?.name === name);
  if (!file) return { version };
  if (file.state !== 'uploaded' || file.browser_download_url !== url ||
      !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > 512 * 1024 * 1024 ||
      typeof file.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(file.digest))
    throw Error('无法验证 GitHub 安装包的来源、大小或 SHA-256，已停止更新');
  return { version, installer: { name, url, hash: file.digest.slice(7), size: file.size } };
}

// Only the main process constructs this URL and chooses the installation file.
export async function downloadInstaller(request: Fetch, file: Installer, parent: string, progress: (percent: number) => void) {
  if (!allowedDownloadUrl(file.url)) throw Error('安装包下载地址异常，已停止更新');
  const response = await request(file.url, {
    redirect: 'follow', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!response.ok || !response.body) throw Error('安装包下载失败（HTTP ' + response.status + '）');
  // Electron 35 leaves Response.url blank. The dedicated session enforces the allowlist on every redirect.
  if (response.url && !allowedDownloadUrl(response.url))
    throw Error('安装包下载地址异常，已停止更新');
  const folder = await mkdtemp(join(parent, 'Chatbase-update-'));
  const dest = join(folder, file.name);
  const hash = createHash('sha256');
  let bytes = 0, last = -1;
  const reader = response.body.getReader();
  async function* chunks() {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > file.size) throw Error('安装包超出预期大小');
      hash.update(value);
      const percent = Math.floor(100 * bytes / file.size);
      if (last !== percent) progress(last = percent);
      yield value;
    }
  }
  try {
    const output = await open(dest, 'wx', 0o700);
    try { await output.writeFile(chunks()); }
    finally { await output.close(); }
    if (bytes !== file.size || hash.digest('hex') !== file.hash) throw Error('安装包校验失败，已取消安装。请重新下载');
    return dest;
  } catch (e) {
    await reader.cancel().catch(() => {});
    await rm(dest, { force: true });
    await rmdir(folder).catch(() => {});
    throw e;
  }
}
