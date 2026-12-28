import { registerUpdates } from './updates';
import { registerTerminal } from './terminal';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';

const PORT = Number(process.env.CHATBASE_PORT ?? 4318);
const SERVER_ORIGIN = `http://127.0.0.1:${PORT}`;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverProc: ChildProcess | null = null;
let fallbackStaticServer: Server | null = null;
let ownsServer = false;
let uiUrl = `${SERVER_ORIGIN}/`;
let isQuitting = false;

interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

const statePath = () => join(app.getPath('userData'), 'window-state.json');

function loadBounds(): WindowBounds {
  try {
    const parsed = JSON.parse(readFileSync(statePath(), 'utf8'));
    if (typeof parsed.width === 'number' && typeof parsed.height === 'number') return parsed;
  } catch { /* default */ }
  return { width: 1380, height: 880 };
}

function saveBounds(win: BrowserWindow) {
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    mkdirSync(dirname(statePath()), { recursive: true });
    writeFileSync(statePath(), JSON.stringify({ ...bounds, maximized }), 'utf8');
  } catch { /* ignore */ }
}

function resolveDbPath(): string {
  if (process.env.CHATBASE_DB) return resolve(process.env.CHATBASE_DB);
  if (!app.isPackaged) {
    return resolve(__dirname, '..', '..', '..', 'data', 'chatbase.db');
  }
  const exeDir = dirname(app.getPath('exe'));
  // Portable data folder next to Chatbase.exe
  const portable = join(exeDir, 'data', 'chatbase.db');
  if (existsSync(portable)) return portable;
  // Running directly from repo's apps/desktop/release/win-unpacked -> reuse repo database
  const repoDb = resolve(exeDir, '..', '..', '..', '..', 'data', 'chatbase.db');
  if (existsSync(repoDb)) return repoDb;
  return join(app.getPath('userData'), 'chatbase.db');
}

function resolveStaticDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'web');
  return resolve(__dirname, '..', '..', 'web', 'dist');
}

function resolveMcpPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'mcp', 'index.js');
  return resolve(__dirname, '..', '..', '..', 'packages', 'mcp-server', 'dist', 'index.js');
}

function resolveIconPath(): string {
  return resolve(__dirname, '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

async function isServerHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${SERVER_ORIGIN}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isServerHealthy()) return;
    if (serverProc && serverProc.exitCode !== null) {
      throw Error(`本地后端服务意外退出 (code=${serverProc.exitCode})`);
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw Error(`等待本地后端服务 ${SERVER_ORIGIN} 启动超时`);
}

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
};

function startFallbackStaticServer(staticDir: string): Promise<string> {
  return new Promise((resolveUrl, rejectUrl) => {
    const srv = createServer((req, res) => {
      let clean;
      try { clean = decodeURIComponent((req.url ?? '/').split('?')[0]); }
      catch { return res.writeHead(400).end(); }
      const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
      let target = resolve(staticDir, rel);
      if (!target.startsWith(staticDir + sep)) return res.writeHead(403).end();
      if (!existsSync(target) || statSync(target).isDirectory()) target = join(staticDir, 'index.html');
      if (!existsSync(target)) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': STATIC_MIME[extname(target).toLowerCase()] ?? 'application/octet-stream' });
      res.end(readFileSync(target));
    });
    srv.on('error', rejectUrl);
    srv.listen(4173, '127.0.0.1', () => {
      fallbackStaticServer = srv;
      resolveUrl('http://127.0.0.1:4173/');
    });
  });
}

async function resolveUiUrl(): Promise<string> {
  if (!app.isPackaged && process.env.CHATBASE_DEV_URL) {
    const url = new URL(process.env.CHATBASE_DEV_URL);
    if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) throw Error('桌面开发地址必须是本机服务');
    return url.href;
  }
  // Only grant terminal access to assets we own, never to an unrelated service on a known port.
  if (ownsServer) return SERVER_ORIGIN + '/';
  return startFallbackStaticServer(resolveStaticDir());
}

async function ensureServerRunning(): Promise<void> {
  if (await isServerHealthy()) {
    ownsServer = false;
    uiUrl = await resolveUiUrl();
    return;
  }

  const dbPath = resolveDbPath();
  const staticDir = resolveStaticDir();
  const mcpPath = resolveMcpPath();
  const workspaceDir = join(dirname(dbPath), 'workspace');
  mkdirSync(workspaceDir, { recursive: true });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CHATBASE_PORT: String(PORT),
    CHATBASE_DB: dbPath,
    CHATBASE_STATIC_DIR: staticDir,
    CHATBASE_MCP_PATH: mcpPath,
  };

  if (app.isPackaged) {
    // Run bundled server inside Electron's Node runtime (isolated Electron-ABI better-sqlite3 in resources/server/vendor)
    const serverDir = join(process.resourcesPath, 'server');
    const serverEntry = join(serverDir, 'server.mjs');
    const vendorDir = join(serverDir, 'vendor');
    serverProc = spawn(process.execPath, [serverEntry], {
      cwd: workspaceDir,
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: vendorDir },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } else {
    // In dev mode, run TypeScript server directly with system Node 24
    const serverEntry = resolve(__dirname, '..', '..', 'server', 'src', 'index.ts');
    serverProc = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [serverEntry], {
      cwd: workspaceDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  }

  ownsServer = true;
  let errTail = '';
  serverProc.stderr?.on('data', (d: Buffer) => {
    errTail = (errTail + d.toString('utf8')).slice(-1500);
  });
  serverProc.on('exit', () => {
    serverProc = null;
  });

  try {
    await waitForServer(15_000);
    uiUrl = await resolveUiUrl();
  } catch (err) {
    throw Error(`${err instanceof Error ? err.message : String(err)}${errTail ? `\n\n${errTail.trim()}` : ''}`);
  }
}

function stopServer() {
  if (fallbackStaticServer) {
    try { fallbackStaticServer.close(); } catch { /* ignore */ }
    fallbackStaticServer = null;
  }
  if (!ownsServer || !serverProc) return;
  const proc = serverProc;
  serverProc = null;
  ownsServer = false;
  try {
    proc.kill('SIGTERM');
  } catch { /* ignore */ }
}

function applyTheme(theme: 'dark' | 'light') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const isDark = theme === 'dark';
  mainWindow.setBackgroundColor(isDark ? '#0f0f10' : '#ffffff');
  if (process.platform === 'win32' && typeof mainWindow.setTitleBarOverlay === 'function') {
    mainWindow.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: isDark ? '#b4b4b8' : '#52525b',
      height: 48,
    });
  }
}

function createWindow() {
  const saved = loadBounds();
  const iconPath = resolveIconPath();
  const win = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
    minWidth: 920,
    minHeight: 620,
    show: false,
    title: 'Chatbase',
    icon: existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0f0f10',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay:
      process.platform === 'win32'
        ? { color: '#00000000', symbolColor: '#b4b4b8', height: 48 }
        : undefined,
    webPreferences: {
      preload: resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = win;
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-redirect', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', stopTerminal);
  win.webContents.on('did-start-navigation', (_event, _url, inPage, mainFrame) => {
    if (mainFrame && !inPage) stopTerminal();
  });
  if (saved.maximized) win.maximize();

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  win.on('resize', () => saveBounds(win));
  win.on('move', () => saveBounds(win));
  win.on('close', () => saveBounds(win));
  win.on('closed', () => {
    stopTerminal();
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('did-fail-load', (_event, code, desc, url) => {
    if (code === -3) return; // aborted navigation
    void win.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(
        `<!doctype html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0f0f10;color:#e4e4e7;font-family:system-ui,sans-serif;padding:24px"><div style="max-width:480px;line-height:1.6"><h3 style="margin:0 0 8px">Chatbase 页面加载失败</h3><p style="color:#a1a1aa;font-size:13px">${desc} (${code})<br>${url}</p></div></body>`
      )}`
    );
  });

  void win.loadURL(uiUrl);
}

function showOrFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function setupTray() {
  const iconPath = resolve(__dirname, '..', 'assets', 'icon.png');
  if (!existsSync(iconPath)) return;
  const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Chatbase — 本地 AI 对话知识库');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 Chatbase', click: showOrFocusWindow },
      {
        label: '打开数据目录',
        click: () => void shell.openPath(dirname(resolveDbPath())),
      },
      { type: 'separator' },
      {
        label: '退出 Chatbase',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on('click', showOrFocusWindow);
}

const stopTerminal = registerTerminal(() => mainWindow, () => uiUrl, () => dirname(resolveDbPath()));

// Single-instance lock so launching twice focuses existing window
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showOrFocusWindow());

  ipcMain.on('chatbase:get-server-origin', (e) => {
    e.returnValue = SERVER_ORIGIN;
  });
  ipcMain.on('chatbase:set-theme', (_e, theme: 'dark' | 'light') => applyTheme(theme));
  ipcMain.on('chatbase:open-external', (_e, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  ipcMain.handle('chatbase:pick-directory', async (event, defaultPath?: string, purpose?: 'course') => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== new URL(uiUrl).origin) throw Error('仅桌面主窗口可选择资料库');
    const res = await dialog.showOpenDialog(mainWindow, {
      title: purpose === 'course' ? '选择资料库内的课程文件夹' : '选择资料库目录',
      defaultPath: typeof defaultPath === 'string' && defaultPath && existsSync(defaultPath) ? defaultPath : undefined,
      properties: ['openDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    registerUpdates(() => mainWindow, () => uiUrl);
    try {
      await ensureServerRunning();
      createWindow();
      setupTray();
      globalShortcut.register('Alt+Shift+C', () => {
        if (mainWindow && mainWindow.isFocused()) mainWindow.minimize();
        else showOrFocusWindow();
      });
    } catch (err) {
      dialog.showErrorBox(
        'Chatbase 启动失败',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) app.quit();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    stopServer();
  });
}
