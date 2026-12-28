import { defineConfig } from 'vite';

// Manifest content scripts are classic scripts. Build them separately from
// the module worker so shared URL parsing never becomes a static import.
export default defineConfig(({ mode }) => {
  const content = mode === 'content';
  return {
    build: {
      target: 'chrome116',
      emptyOutDir: !content,
      copyPublicDir: !content,
      rollupOptions: {
        input: content ? { content: 'src/content.ts' } : {
          worker: 'src/worker.ts',
          frame: 'src/frame.ts',
          'main-world': 'src/main-world.ts',
        },
        output: { entryFileNames: '[name].js', ...(content && { format: 'iife' as const }) },
      },
    },
  };
});
