import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    // Testes de tela (.test.tsx) pedem jsdom com "// @vitest-environment jsdom" na primeira linha.
    include: ['src/**/*.test.{ts,tsx}', 'dev/**/*.test.ts', 'testes/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['testes/preparar.ts'],
    maxWorkers: 2, // a VPS é compartilhada
  },
});
