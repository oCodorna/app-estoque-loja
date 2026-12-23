import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

// O alvo de compilação sai da versão do Electron em package.json (único lugar em que ela é fixada).
export default defineConfig({
  main: {
    build: {
      outDir: 'out/main',
      rollupOptions: { input: { index: 'src/principal/index.ts' } },
    },
  },
  preload: {
    build: {
      outDir: 'out/preload',
      rollupOptions: { input: { index: 'src/preload/index.ts' } },
    },
  },
  renderer: {
    root: 'src/tela',
    plugins: [react()],
    build: {
      outDir: 'out/renderer',
      rollupOptions: { input: { index: 'src/tela/index.html' } },
    },
  },
});
