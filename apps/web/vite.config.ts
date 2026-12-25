import { resolve } from 'node:path';
import { tools } from '../../shared/tools';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  build: { rollupOptions: { output: { manualChunks: { katex: ['katex'] } } } },
  server: {
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.db*'] },
  },
  define: {
    __MCP_PATH__: JSON.stringify(
      resolve(import.meta.dirname, '../../packages/mcp-server/dist/index.js')
    ),
    __MCP_TOOLS__: JSON.stringify(
      Object.entries(tools).map(([name, { description, inputSchema }]) => ({
        name,
        description,
        signature: name + '(' + Object.keys(inputSchema.shape).join(', ') + ')',
      }))
    ),
  },
  plugins: [react(), tailwindcss()],
});
