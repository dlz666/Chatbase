import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'chrome116',
    rollupOptions: {
      input: {
        worker: 'src/worker.ts',
        content: 'src/content.ts',
        frame: 'src/frame.ts',
        'main-world': 'src/main-world.ts',
      },
      output: { entryFileNames: '[name].js' },
    },
  },
});
