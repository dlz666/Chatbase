import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PiBinaryInfo {
  installed: boolean;
  command: string;
  baseArgs: string[];
  cliPath: string | null;
  version: string | null;
}

export interface PiMcpStatus {
  piInstalled: boolean;
  piVersion: string | null;
  piCliPath: string | null;
  configPath: string;
  mcpScriptPath: string;
  mcpBuilt: boolean;
  registered: boolean;
  upToDate: boolean;
  enabled: boolean;
  exposure: string | null;
}

const MCP_DESCRIPTION =
  'Chatbase 课程、对话和网页桥接。查找本机课程笔记或讲义时，先用 list_library_files 浏览或搜索用户设置的资料库，再用 read_library_file 读取。';

export function getPiAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR
    ? resolve(process.env.PI_CODING_AGENT_DIR)
    : join(homedir(), '.pi', 'agent');
}

export function getPiMcpConfigPath(): string {
  return join(getPiAgentDir(), 'mcp.json');
}

export function getMcpScriptPath(): string {
  if (process.env.CHATBASE_MCP_PATH) return resolve(process.env.CHATBASE_MCP_PATH);
  return fileURLToPath(new URL('../../../packages/mcp-server/dist/index.js', import.meta.url));
}

function findNodeExecutable(): string {
  if (process.env.CHATBASE_NODE_BIN && existsSync(process.env.CHATBASE_NODE_BIN)) {
    return process.env.CHATBASE_NODE_BIN;
  }
  const isElectron = !!process.versions.electron;
  if (!isElectron) return process.execPath;
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['node'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
    });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && existsSync(first)) return first;
  } catch { /* fallback */ }
  return 'node';
}

let cachedBinary: PiBinaryInfo | null = null;

export function resolvePiBinary(forceRefresh = false): PiBinaryInfo {
  if (cachedBinary && !forceRefresh) return cachedBinary;
  const nodeBin = findNodeExecutable();
  const candidates: string[] = [];

  if (process.env.CHATBASE_PI_CLI) candidates.push(resolve(process.env.CHATBASE_PI_CLI));
  if (process.platform === 'win32' && process.env.APPDATA) {
    candidates.push(
      join(process.env.APPDATA, 'npm', 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js')
    );
  }
  // Try discovering via PATH (`where pi` / `which pi`)
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['pi'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
    });
    for (const line of out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
      const dir = dirname(line);
      candidates.push(join(dir, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js'));
    }
  } catch { /* ignore */ }

  const cliPath = candidates.find((p) => existsSync(p)) ?? null;
  if (cliPath) {
    let version: string | null = null;
    try {
      const pkgPath = resolve(dirname(cliPath), '..', '..', 'package.json');
      if (existsSync(pkgPath)) version = JSON.parse(readFileSync(pkgPath, 'utf8')).version ?? null;
    } catch { /* ignore */ }
    cachedBinary = {
      installed: true,
      command: nodeBin,
      baseArgs: [cliPath],
      cliPath,
      version,
    };
    return cachedBinary;
  }

  // Fallback: direct `pi` command in PATH
  try {
    const bin = process.platform === 'win32' ? 'pi.cmd' : 'pi';
    const v = execFileSync(bin, ['--version'], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
      shell: process.platform === 'win32',
    }).trim().split(/\r?\n/)[0];
    cachedBinary = { installed: true, command: bin, baseArgs: [], cliPath: null, version: v || null };
    return cachedBinary;
  } catch {
    cachedBinary = { installed: false, command: 'pi', baseArgs: [], cliPath: null, version: null };
    return cachedBinary;
  }
}

interface McpJsonFile {
  mcpServers?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

function readMcpJson(configPath: string): McpJsonFile {
  if (!existsSync(configPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function desiredServerEntry(mcpScriptPath: string, port: number, exposure: 'direct' | 'codemode' | 'deferred' = 'direct') {
  const entry: Record<string, unknown> = {
    command: 'node',
    args: [mcpScriptPath],
    exposure,
    description: MCP_DESCRIPTION,
  };
  if (port !== 4318) entry.env = { CHATBASE_PORT: String(port) };
  return entry;
}

export function getPiMcpStatus(port = Number(process.env.CHATBASE_PORT ?? 4318)): PiMcpStatus {
  const pi = resolvePiBinary();
  const configPath = getPiMcpConfigPath();
  const mcpScriptPath = getMcpScriptPath();
  const mcpBuilt = existsSync(mcpScriptPath);
  const json = readMcpJson(configPath);
  const entry = json.mcpServers?.chatbase;
  const registered = !!entry && typeof entry === 'object';
  const args = Array.isArray(entry?.args) ? entry.args : [];
  const samePath = typeof args[0] === 'string' && resolve(args[0]) === resolve(mcpScriptPath);
  const enabled = registered ? entry.enabled !== false : false;
  const exposure = registered && typeof entry.exposure === 'string' ? entry.exposure : null;
  const entryPort = Number((entry?.env as Record<string, string> | undefined)?.CHATBASE_PORT ?? 4318);
  const upToDate = registered && samePath && entryPort === port && exposure === 'direct';

  return {
    piInstalled: pi.installed,
    piVersion: pi.version,
    piCliPath: pi.cliPath,
    configPath,
    mcpScriptPath,
    mcpBuilt,
    registered,
    upToDate,
    enabled,
    exposure,
  };
}

export function installPiMcp(options?: { exposure?: 'direct' | 'codemode' | 'deferred'; port?: number }): PiMcpStatus {
  const port = options?.port ?? Number(process.env.CHATBASE_PORT ?? 4318);
  const exposure = options?.exposure ?? 'direct';
  const configPath = getPiMcpConfigPath();
  const mcpScriptPath = getMcpScriptPath();
  mkdirSync(dirname(configPath), { recursive: true });
  const json = readMcpJson(configPath);
  const servers = json.mcpServers && typeof json.mcpServers === 'object' ? { ...json.mcpServers } : {};
  const existing = servers.chatbase && typeof servers.chatbase === 'object' ? servers.chatbase : {};
  servers.chatbase = {
    ...existing,
    ...desiredServerEntry(mcpScriptPath, port, exposure),
    enabled: true,
  };
  writeFileSync(configPath, JSON.stringify({ ...json, mcpServers: servers }, null, 2) + '\n', 'utf8');
  return getPiMcpStatus(port);
}

export function removePiMcp(port = Number(process.env.CHATBASE_PORT ?? 4318)): PiMcpStatus {
  const configPath = getPiMcpConfigPath();
  if (existsSync(configPath)) {
    const json = readMcpJson(configPath);
    if (json.mcpServers && 'chatbase' in json.mcpServers) {
      const servers = { ...json.mcpServers };
      delete servers.chatbase;
      writeFileSync(configPath, JSON.stringify({ ...json, mcpServers: servers }, null, 2) + '\n', 'utf8');
    }
  }
  return getPiMcpStatus(port);
}

export function ensurePiMcpRegistered(port = Number(process.env.CHATBASE_PORT ?? 4318)) {
  if (process.env.CHATBASE_DB === ':memory:' || process.env.CHATBASE_SKIP_AUTO_MCP === '1') return;
  const status = getPiMcpStatus(port);
  if (!status.piInstalled || !status.mcpBuilt) return;
  if (status.registered && !status.enabled) return; // Respect explicit user disable
  if (!status.registered || !status.upToDate) {
    try {
      installPiMcp({ port, exposure: 'direct' });
    } catch { /* non-fatal on startup */ }
  }
}
