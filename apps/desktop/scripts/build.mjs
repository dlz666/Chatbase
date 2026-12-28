import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dir = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dir, '..');
const rootDir = resolve(desktopDir, '..', '..');
const skipWeb = process.argv.includes('--skip-web');
const skipMcp = process.argv.includes('--skip-mcp');

// 1. Ensure icons exist
if (!existsSync(resolve(desktopDir, 'assets', 'icon.ico')) || !existsSync(resolve(desktopDir, 'assets', 'icon.png'))) {
  execSync('node scripts/gen-icon.mjs', { cwd: desktopDir, stdio: 'inherit' });
}

// 2. Build web UI & MCP server
if (!skipWeb) {
  execSync('pnpm --filter @chatbase/web build', { cwd: rootDir, stdio: 'inherit' });
}
if (!skipMcp) {
  execSync('pnpm --filter chatbase-mcp build', { cwd: rootDir, stdio: 'inherit' });
}

// 3. Stage web assets into apps/desktop/resources/web
const webDist = resolve(rootDir, 'apps', 'web', 'dist');
const webStage = resolve(desktopDir, 'resources', 'web');
if (existsSync(webDist)) {
  rmSync(webStage, { recursive: true, force: true });
  mkdirSync(webStage, { recursive: true });
  cpSync(webDist, webStage, { recursive: true });
}

// 4. Bundle self-contained MCP server into apps/desktop/resources/mcp/index.js
const mcpStage = resolve(desktopDir, 'resources', 'mcp');
mkdirSync(mcpStage, { recursive: true });
await esbuild.build({
  entryPoints: [resolve(rootDir, 'packages', 'mcp-server', 'src', 'index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: resolve(mcpStage, 'index.js'),
  banner: {
    js: 'import { createRequire as __cbCreateRequire } from "node:module"; const require = __cbCreateRequire(import.meta.url);',
  },
});

// 5. Stage isolated embedded backend server in apps/desktop/resources/server
const serverStage = resolve(desktopDir, 'resources', 'server');
mkdirSync(serverStage, { recursive: true });
await esbuild.build({
  entryPoints: [resolve(rootDir, 'apps', 'server', 'src', 'index.ts')],
  define: {
    __CHATBASE_BRIDGE_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(rootDir, 'apps', 'extension', 'public', 'manifest.json'), 'utf8')).version),
  },
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  plugins: [
    {
      name: 'vendor-sqlite',
      setup(build) {
        build.onResolve({ filter: /^better-sqlite3$/ }, () => ({
          path: './vendor/better-sqlite3/lib/index.js',
          external: true,
        }));
      },
    },
  ],
  outfile: resolve(serverStage, 'server.mjs'),
  banner: {
    js: 'import { createRequire as __cbCreateRequire } from "node:module"; const require = __cbCreateRequire(import.meta.url);',
  },
});
copyFileSync(resolve(rootDir, 'apps', 'server', 'src', 'schema.sql'), resolve(serverStage, 'schema.sql'));

// 6. Stage isolated Electron-ABI better-sqlite3 inside resources/server/vendor (immune to electron-builder node_modules pruning & never touches workspace Node 24 binary!)
const electronPkg = JSON.parse(readFileSync(resolve(desktopDir, 'node_modules', 'electron', 'package.json'), 'utf8'));
const electronVersion = electronPkg.version;
const vendorDir = resolve(serverStage, 'vendor');
const sqliteStage = resolve(vendorDir, 'better-sqlite3');
const stampFile = resolve(sqliteStage, '.electron-abi-version');
const expectedStamp = `${electronVersion}-${process.platform}-${process.arch}`;

if (!existsSync(stampFile) || readFileSync(stampFile, 'utf8').trim() !== expectedStamp) {
  const serverReq = createRequire(resolve(rootDir, 'apps', 'server', 'package.json'));
  const sqlitePkgDir = dirname(serverReq.resolve('better-sqlite3/package.json'));
  const sqliteReq = createRequire(resolve(sqlitePkgDir, 'package.json'));
  const bindingsDir = dirname(sqliteReq.resolve('bindings/package.json'));
  const bindingsReq = createRequire(resolve(bindingsDir, 'package.json'));
  const fileUriDir = dirname(bindingsReq.resolve('file-uri-to-path/package.json'));
  const prebuildBin = sqliteReq.resolve('prebuild-install/bin.js');

  rmSync(resolve(serverStage, 'node_modules'), { recursive: true, force: true });
  rmSync(vendorDir, { recursive: true, force: true });
  mkdirSync(resolve(sqliteStage, 'lib'), { recursive: true });
  copyFileSync(resolve(sqlitePkgDir, 'package.json'), resolve(sqliteStage, 'package.json'));
  cpSync(resolve(sqlitePkgDir, 'lib'), resolve(sqliteStage, 'lib'), { recursive: true });
  cpSync(bindingsDir, resolve(vendorDir, 'bindings'), { recursive: true });
  cpSync(fileUriDir, resolve(vendorDir, 'file-uri-to-path'), { recursive: true });

  console.log(`Downloading better-sqlite3 prebuild for Electron ${electronVersion} (${process.platform}/${process.arch})...`);
  execFileSync(
    process.execPath,
    [prebuildBin, '-r', 'electron', '-t', electronVersion, '--arch', process.arch, '--platform', process.platform, '--force'],
    { cwd: sqliteStage, stdio: 'inherit' }
  );
  if (!existsSync(resolve(sqliteStage, 'build', 'Release', 'better_sqlite3.node'))) {
    throw Error('Failed to obtain Electron-ABI better_sqlite3.node binary');
  }
  writeFileSync(stampFile, expectedStamp, 'utf8');
}

// Keep the native module, its worker scripts and ConPTY helpers outside app.asar.
const ptySource = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
const ptyTarget = resolve(desktopDir, 'resources', 'node-pty');
mkdirSync(ptyTarget, { recursive: true });
for (const path of ['package.json', 'LICENSE', 'lib', 'prebuilds/' + process.platform + '-' + process.arch, 'build/Release']) {
  if (existsSync(resolve(ptySource, path))) {
    cpSync(resolve(ptySource, path), resolve(ptyTarget, path), {
      recursive: true, filter: (file) => !file.endsWith('.pdb'),
    });
  }
}

// 7. Bundle Electron main & preload scripts
const distDir = resolve(desktopDir, 'dist');
mkdirSync(distDir, { recursive: true });
await esbuild.build({
  entryPoints: [resolve(desktopDir, 'src', 'main.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  outfile: resolve(distDir, 'main.cjs'),
});

await esbuild.build({
  entryPoints: [resolve(desktopDir, 'src', 'preload.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  outfile: resolve(distDir, 'preload.cjs'),
});

console.log('Chatbase Desktop build complete.');
