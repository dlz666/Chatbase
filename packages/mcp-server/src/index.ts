import type { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { tools } from '../../../shared/tools.ts';

const LONG_TOOLS = new Set(['ask_web_ai', 'recapture_latest_reply', 'list_web_models']);
const server = new McpServer({ name: 'chatbase-mcp', version: '0.2.3' });
const base = 'http://127.0.0.1:' + Number(process.env.CHATBASE_PORT ?? 4318) + '/api/';

for (const [name, schema] of Object.entries(tools)) {
  const inputSchema: z.ZodObject = schema.inputSchema;
  server.registerTool(name, { description: schema.description, inputSchema }, async (input) => {
    const response = await fetch(base + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(LONG_TOOLS.has(name) ? 320_000 : 20_000),
    });
    const text = await response.text();
    if (response.ok && name === 'read_library_file') {
      const { image, ...meta } = JSON.parse(text);
      if (image) return { content: [
        { type: 'text', text: JSON.stringify(meta) },
        { type: 'image', data: image.data, mimeType: image.mimeType },
      ] };
    }
    return { isError: !response.ok, content: [{ type: 'text', text }] };
  });
}
await server.connect(new StdioServerTransport());
