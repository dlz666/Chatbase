import { send, compare, recapture } from './syncEngine.ts';
import { attach, bridgeStatus, extensionOrigin, listModels } from './bridge.ts';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { db } from './db.ts';
import { action, reads } from './actions.ts';

const port = Number(process.env.CHATBASE_PORT ?? 4318);
const host = '127.0.0.1';
function addressOfServer() {
  const address = server.address();
  return host + ':' + (typeof address === 'object' && address ? address.port : port);
}
const localUI = (origin?: string) =>
  !!origin && /^http:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/.test(origin);
const bridge = new WebSocketServer({ noServer: true, maxPayload: 8_000_000 });
const ui = new WebSocketServer({ noServer: true, maxPayload: 1024 });
function broadcast(event: object) {
  const payload = JSON.stringify(event);
  for (const client of ui.clients)
    if (client.readyState === WebSocket.OPEN) client.send(payload);
}

export const server = createServer(async (req, res) => {
  const { origin, host: address } = req.headers;
  if (address !== addressOfServer() || (origin && !localUI(origin)))
    return res.writeHead(403).end();
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS')
    return res
      .writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'content-type',
      })
      .end();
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
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8_000_000) throw Error('请求过大');
    }
    const input = JSON.parse(body);
    if (name === 'compare') return res.end(JSON.stringify(await compare(input)));
    if (name === 'models') {
      const { provider } = z
        .object({ provider: z.enum(['chatgpt-web', 'gemini-web', 'claude-web']) })
        .parse(input);
      return res.end(JSON.stringify(await listModels(provider)));
    }
    const result =
      name === 'send'
        ? await send(input, broadcast)
        : name === 'recapture'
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
server.listen(port, host, () => console.log('Chatbase http://' + addressOfServer()));
