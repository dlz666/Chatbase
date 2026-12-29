import { modelPickerProviders, webProviders } from '../../../shared/bridge.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { MAX_MATERIAL_BYTES } from '../../../shared/bridge.ts';
import { tools } from '../../../shared/tools.ts';
import { send, compare, recapture, openOriginal } from './syncEngine.ts';
import { attach, bridgeStatus, extensionOrigin, listModels, openChatGPT } from './bridge.ts';
import { db, messages } from './db.ts';
import { action, reads } from './actions.ts';
import { historyList, importHistory, syncOpenHistory } from './history.ts';
import { ensurePiMcpRegistered, getPiMcpStatus, installPiMcp, removePiMcp } from './piMcp.ts';
import { localAgent } from './piRunner.ts';
import { librarySettings, saveLibrarySettings, listLibraryFiles, readLibraryFile } from './library.ts';
import { listCourseFiles, setCourseFolder } from './courseFolders.ts';

const port = Number(process.env.CHATBASE_PORT ?? 4318);
const host = '127.0.0.1';
const defaultStaticDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
const staticDir = process.env.CHATBASE_STATIC_DIR
  ? resolve(process.env.CHATBASE_STATIC_DIR)
  : existsSync(join(defaultStaticDir, 'index.html'))
    ? defaultStaticDir
    : null;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function portOfServer(): number {
  const address = server.address();
  return typeof address === 'object' && address ? address.port : port;
}

function addressOfServer() {
  return host + ':' + portOfServer();
}

const localUI = (origin?: string) =>
  !!origin &&
  (/^http:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/.test(origin) ||
    origin === `http://${addressOfServer()}`);

const bridge = new WebSocketServer({ noServer: true, maxPayload: 32_000_000 });
const ui = new WebSocketServer({ noServer: true, maxPayload: 1024 });

function broadcast(event: object) {
  const payload = JSON.stringify(event);
  for (const client of ui.clients)
    if (client.readyState === WebSocket.OPEN) client.send(payload);
}

function serveStatic(urlPath: string, res: import('node:http').ServerResponse) {
  if (!staticDir || !existsSync(staticDir)) return res.writeHead(404).end();
  let cleanPath;
  try { cleanPath = decodeURIComponent(urlPath.split('?')[0]); }
  catch { return res.writeHead(400).end(); }
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  let target = resolve(staticDir, rel);
  if (!target.startsWith(staticDir + sep)) return res.writeHead(403).end();
  if (!existsSync(target) || statSync(target).isDirectory()) {
    target = join(staticDir, 'index.html');
  }
  if (!existsSync(target)) return res.writeHead(404).end();
  const mime = MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  res.end(readFileSync(target));
}

export const server = createServer(async (req, res) => {
  const { origin, host: address } = req.headers;
  if (address !== addressOfServer() || (origin && !localUI(origin)))
    return res.writeHead(403).end();
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS')
    return res
      .writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, GET',
        'Access-Control-Allow-Headers': 'content-type',
      })
      .end();

  if ((req.method === 'GET' || req.method === 'HEAD') && staticDir && !req.url?.startsWith('/api/')) {
    return serveStatic(req.url ?? '/', res);
  }

  const name = req.url?.match(/^\/api\/([a-z_]+)$/)?.[1];
  if (
    !name ||
    req.method !== 'POST' ||
    req.headers['content-type']?.split(';')[0] !== 'application/json'
  )
    return res.writeHead(400).end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    let body = '';
    const limit = name === 'save_material' ? Math.ceil(MAX_MATERIAL_BYTES / 3) * 4 + 4096 : 8_000_000;
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > limit) throw Error('请求过大');
    }
    const input = JSON.parse(body);

    // Bridge & history endpoints
    if (name === 'open_chatgpt') return res.end(JSON.stringify(await openOriginal(input)));
    if (name === 'open_history_chatgpt') {
      const remoteId = z.string().regex(/^[\w-]{1,160}$/).parse(input?.remoteId);
      return res.end(JSON.stringify(await openChatGPT(remoteId, true)));
    }
    if (name === 'web_history' || name === 'chatgpt_history') {
      const provider = name === 'chatgpt_history' ? 'chatgpt-web' : z.enum(webProviders).parse(input?.provider);
      return res.end(JSON.stringify(await historyList(provider, input?.grouped === true)));
    }
    if (name === 'import_history' || name === 'import_chatgpt') {
      const provider = name === 'import_chatgpt' ? 'chatgpt-web' : z.enum(webProviders).parse(input?.provider);
      const result = await importHistory({ ...input, provider }, false, (text) =>
        broadcast({ type: 'HISTORY_PROGRESS', provider, remoteId: input.remoteId, text }));
      if (result?.added || result?.filed || result?.created) broadcast({ type: 'STATE_INVALIDATED', scope: name, id: result.id });
      return res.end(JSON.stringify(result));
    }
    if (name === 'compare') return res.end(JSON.stringify(await compare(input)));
    if (name === 'models' || name === 'list_web_models') {
      const { provider } = z
        .object({ provider: z.enum(modelPickerProviders) })
        .parse(input);
      return res.end(JSON.stringify(await listModels(provider)));
    }
    if (name === 'ask_web_ai') {
      const parsed = tools.ask_web_ai.inputSchema.parse(input);
      await send(parsed, broadcast);
      broadcast({ type: 'STATE_INVALIDATED', scope: 'ask_web_ai', id: parsed.threadId });
      const latest = messages(parsed.threadId)
        .filter((m) => m.role === 'assistant' && !!m.fromSideChat === !!parsed.side)
        .at(-1);
      return res.end(
        JSON.stringify({
          threadId: parsed.threadId,
          messageId: latest?.id ?? null,
          provider: latest?.provider ?? parsed.provider,
          model: latest?.model ?? null,
          content: latest ? (latest.editedContent ?? latest.rawContent) : '',
          figureSetId: latest?.figureSetId ?? null,
          hasVisualWidget: !!latest?.visualWidget,
        })
      );
    }

    if (name === 'agent_models' || name === 'agent_request') {
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      return res.end(JSON.stringify(await localAgent(name, input, controller.signal)));
    }
    if (name === 'library_settings') return res.end(JSON.stringify(await librarySettings()));
    if (name === 'set_library_settings' || name === 'set_course_folder') {
      const result = await (name === 'set_library_settings' ? saveLibrarySettings(input) : setCourseFolder(input));
      broadcast({ type: 'STATE_INVALIDATED', scope: name });
      return res.end(JSON.stringify(result));
    }
    if (name === 'list_course_files') {
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      return res.end(JSON.stringify(await listCourseFiles(input, controller.signal)));
    }
    if (name === 'list_library_files') return res.end(JSON.stringify(await listLibraryFiles(input)));
    if (name === 'read_library_file') return res.end(JSON.stringify(await readLibraryFile(input)));
    if (name === 'pi_mcp_status') return res.end(JSON.stringify(getPiMcpStatus(portOfServer())));
    if (name === 'pi_mcp_install') {
      const { exposure } = z.object({ exposure: z.enum(['direct', 'codemode', 'deferred']).optional() }).parse(input);
      const mcp = installPiMcp({ exposure: exposure ?? 'direct', port: portOfServer() });
      broadcast({ type: 'MCP_STATUS', status: mcp });
      return res.end(JSON.stringify(mcp));
    }
    if (name === 'pi_mcp_remove') {
      const mcp = removePiMcp(portOfServer());
      broadcast({ type: 'MCP_STATUS', status: mcp });
      return res.end(JSON.stringify(mcp));
    }

    const result =
      name === 'send'
        ? await send(input, broadcast)
        : name === 'recapture' || name === 'recapture_latest_reply'
          ? await recapture(input)
          : db.transaction(() => action(name, input));
    if (!reads.has(name)) {
      const { id, sectionId } = result as { id?: string; sectionId?: string };
      broadcast({ type: 'STATE_INVALIDATED', scope: name, id: input.threadId ?? id ?? sectionId });
    }
    res.end(JSON.stringify(result));
  } catch (err) {
    res
      .writeHead(400)
      .end(JSON.stringify({ error: err instanceof Error ? err.message : '操作失败' }));
  }
});

server.on('upgrade', (req, socket, head) => {
  if (req.headers.host !== addressOfServer()) return socket.destroy();
  if (req.url === '/ws/bridge' && req.headers.origin === extensionOrigin) {
    bridge.handleUpgrade(req, socket, head, (client) =>
      attach(client, () => broadcast(bridgeStatus()))
    );
  } else if (req.url === '/ws/ui' && localUI(req.headers.origin)) {
    ui.handleUpgrade(req, socket, head, (client) => {
      client.on('error', () => client.terminate());
      client.send(JSON.stringify(bridgeStatus()));
    });
  } else socket.destroy();
});

const historyTimer = setInterval(() => {
  if (ui.clients.size) void syncOpenHistory((id) =>
    broadcast({ type: 'STATE_INVALIDATED', scope: 'import_history', id })
  ).catch(() => {});
}, 30000);
historyTimer.unref();

server.on('close', () => {
  clearInterval(historyTimer);
});

server.listen(port, host, () => {
  ensurePiMcpRegistered(portOfServer());
  console.log('Chatbase http://' + addressOfServer());
});
