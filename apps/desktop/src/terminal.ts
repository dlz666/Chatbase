import { app, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

function getDirectory(data: string) {
  let cwd = process.env.CHATBASE_PI_CWD;
  if (!cwd) {
    try { cwd = JSON.parse(readFileSync(join(data, 'pi-config.json'), 'utf8')).cwd; } catch { /* first run */ }
  }
  if (typeof cwd === 'string' && statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return resolve(cwd);
  const dir = join(data, 'workspace');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function dimensions(cols: number, rows: number) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw Error('无效终端尺寸');
  return { cols: Math.min(800, Math.max(2, cols)), rows: Math.min(300, Math.max(1, rows)) };
}

function startShell(data: string, cols: number, rows: number) {
  const pty: typeof import('node-pty') = require(join(app.isPackaged ? process.resourcesPath : join(__dirname, '..', 'resources'), 'node-pty'));
  const cwd = getDirectory(data);
  const sessions = resolve(process.env.CHATBASE_PI_SESSION_DIR || join(data, 'pi-sessions'));
  mkdirSync(sessions, { recursive: true });
  const resume = readdirSync(sessions).some((file) => file.endsWith('.jsonl'));
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', PI_CODING_AGENT_SESSION_DIR: sessions };
  const win = process.platform === 'win32';
  const shell = win ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : process.env.SHELL || '/bin/sh';
  // Paths stay in environment variables. No message or selection is ever a startup command.
  const pi = process.env.CHATBASE_PI_CLI && existsSync(process.env.CHATBASE_PI_CLI);
  const command = (pi ? (win ? '& node $env:CHATBASE_PI_CLI' : 'node "$CHATBASE_PI_CLI"') : win ? 'if (Get-Command pi.cmd -ErrorAction SilentlyContinue) { $pi = "pi.cmd" } else { $pi = "pi" }; & $pi' : 'pi')
    + (resume ? ' --continue' : '');
  const args = win ? ['-NoLogo', '-NoExit', '-Command', command] : ['-c', command + '; exec "$SHELL" -i'];
  const child = pty.spawn(shell, args, { name: 'xterm-256color', cwd, env, useConptyDll: win, ...dimensions(cols, rows) });
  return { child, cwd };
}

export function registerTerminal(getWindow: () => BrowserWindow | null, ui: () => string, data: () => string) {
  let active: ReturnType<typeof startShell> | undefined;
  function trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
    const win = getWindow();
    return win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
      && new URL(event.senderFrame.url).origin === new URL(ui()).origin;
  }
  function stop() {
    const current = active;
    active = undefined;
    current?.child.kill();
  }
  ipcMain.handle('pty:start', (event, cols: number, rows: number) => {
    if (!trusted(event)) throw Error('仅桌面主窗口可使用终端');
    if (active) return active.cwd;
    active = startShell(data(), cols, rows);
    const { child, cwd } = active;
    const send = (channel: string, value: string | number) => {
      if (active?.child === child && !event.sender.isDestroyed()) event.sender.send(channel, value);
    };
    child.onData((chunk) => send('pty:data', chunk));
    child.onExit(({ exitCode }) => {
      send('pty:exit', exitCode);
      if (active?.child === child) active = undefined;
    });
    return cwd;
  });
  ipcMain.on('pty:write', (event, input) => {
    if (trusted(event) && typeof input === 'string') active?.child.write(input);
  });
  ipcMain.on('pty:resize', (event, cols, rows) => {
    if (!trusted(event) || !active || !Number.isInteger(cols) || !Number.isInteger(rows)) return;
    const size = dimensions(cols, rows);
    active.child.resize(size.cols, size.rows);
  });
  app.on('before-quit', stop);
  return stop;
}
