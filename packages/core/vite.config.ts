import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    tsconfig: 'tsconfig.pack.json',
    entry: ['src/index.ts', 'src/react/index.ts', 'src/node/index.ts', 'src/media.ts'],
    dts: true,
    format: ['esm'],
  },
});
