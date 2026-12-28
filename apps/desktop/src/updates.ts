import { app, ipcMain, session, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { allowedDownloadUrl, checkLatest, downloadInstaller, newer, releasesApi, type Release } from './releases';
import type { UpdateState } from '../../../shared/updates';

export function registerUpdates(getWindow: () => BrowserWindow | null, origin: () => string) {
  let release: Release | undefined;
  const current = app.getVersion();
  const supported = app.isPackaged && process.platform === 'win32' && process.arch === 'x64';
  const installed = supported && existsSync(join(dirname(app.getPath('exe')), 'Uninstall Chatbase.exe'));
  let state: UpdateState = { current, phase: 'idle', installed, supported };
  function publish(change: Partial<UpdateState>) {
    state = { ...state, ...change };
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('updates:state', state);
  }
  function trusted(event: IpcMainInvokeEvent) {
    const win = getWindow();
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== new URL(origin()).origin) throw Error('仅限桌面主窗口');
  }
  // Isolate the updater from the application session and validate redirects before sending requests.
  const downloads = session.fromPartition('chatbase-updates', { cache: false });
  downloads.webRequest.onBeforeRequest(({ url }, done) => {
    done({ cancel: url !== releasesApi && !allowedDownloadUrl(url) });
  });
  const request = (url: string, init: RequestInit) => downloads.fetch(url, init);
  ipcMain.handle('updates:get', (event) => { trusted(event); return state; });
  ipcMain.handle('updates:run', async (event, action: 'check' | 'install') => {
    trusted(event);
    if (['checking', 'downloading', 'installing'].includes(state.phase)) return;
    try {
      if (action === 'check') {
        release = undefined;
        publish({ phase: 'checking', available: false, message: undefined, latest: undefined, progress: undefined });
        release = await checkLatest(request);
        const available = newer(release.version, current);
        publish({ phase: 'checked', latest: release.version, available: available && !!release.installer,
          message: available ? release.installer ? '发现新版本 v' + release.version : '新版本尚未提供 Windows 安装包'
            : '当前已是最新版本' });
        return;
      }
      if (action !== 'install' || !supported || !state.available || !release?.installer || !newer(release.version, current))
        throw Error('请先检查更新');
      publish({ phase: 'downloading', progress: 0, message: undefined });
      const installer = await downloadInstaller(request, release.installer, app.getPath('temp'), (progress) => publish({ progress }));
      publish({ phase: 'installing', message: '校验通过，正在启动安装程序…' });
      // NSIS upgrades installed copies in place. Unpacked copies must not silently replace a workspace.
      const child = spawn(installer, installed ? ['--updated', '/S', '--force-run'] : [], {
        detached: true, stdio: 'ignore', windowsHide: installed,
      });
      await once(child, 'spawn');
      child.unref();
      app.quit();
    } catch (e) {
      const reason = e instanceof Error ? e.message : '';
      publish({ phase: 'error', message: /[\u4e00-\u9fa5]/.test(reason) ? reason :
        action === 'check' ? '无法连接 GitHub，请检查网络或代理后重试' : '下载或启动安装包失败，请重试或前往发布页下载' });
    }
  });
}
