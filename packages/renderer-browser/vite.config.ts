import { defineConfig } from 'vite-plus';
export default defineConfig({
  pack: {
    tsconfig: 'tsconfig.pack.json',
    entry: [
      'src/index.ts',
      'src/capabilities.ts',
      'src/diagnostics.ts',
      'src/player/main.tsx',
      'src/export/index.ts',
      'src/export/scene.tsx',
      'src/preview/server.ts',
      'src/preview/main.tsx',
    ],
    dts: true,
    format: ['esm'],
  },
});
