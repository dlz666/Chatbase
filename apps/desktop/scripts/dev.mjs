import { execSync, spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dir, '..');
const rootDir = resolve(desktopDir, '..', '..');

execSync('node scripts/build.mjs --skip-web', { cwd: desktopDir, stdio: 'inherit' });

async function isUp(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch {
    return false;
  }
}

let viteProc = null;
if (!(await isUp('http://localhost:5173/'))) {
  viteProc = spawn('pnpm', ['--filter', '@chatbase/web', 'dev'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
  });
  for (let i = 0; i < 40; i++) {
    if (await isUp('http://localhost:5173/')) break;
    await new Promise((r) => setTimeout(r, 250));
  }
}

const electronBin = resolve(
  desktopDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron'
);
const child = spawn(electronBin, ['.'], {
  cwd: desktopDir,
  env: { ...process.env, CHATBASE_DEV_URL: 'http://localhost:5173/' },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('exit', (code) => {
  if (viteProc) {
    try { viteProc.kill(); } catch { /* ignore */ }
  }
  process.exit(code ?? 0);
});
