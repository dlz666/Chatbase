import type { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { tools } from '../../../shared/tools.ts';

const server = new McpServer({ name: 'chatbase-mcp', version: '0.1.0' });
const base = 'http://127.0.0.1:' + Number(process.env.CHATBASE_PORT ?? 4318) + '/api/';
for (const [name, schema] of Object.entries(tools)) {
  const inputSchema: z.ZodObject = schema.inputSchema;
  server.registerTool(name, { description: schema.description, inputSchema }, async (input) => {
    const response = await fetch(base + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(15000),
    });
    return { isError: !response.ok, content: [{ type: 'text', text: await response.text() }] };
  });
}
await server.connect(new StdioServerTransport());
