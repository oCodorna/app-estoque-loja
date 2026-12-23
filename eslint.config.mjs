import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const driver = {
  name: 'better-sqlite3',
  message: 'Só src/principal/banco/driver.ts conhece o driver do SQLite. Use a interface Banco.',
};
const sqliteDoNode = { name: 'node:sqlite', message: 'Não existe no Electron 22. Use a interface Banco.' };
const electron = {
  name: 'electron',
  message: 'Módulos não falam com o Electron direto: use ctx.plataforma (processo principal) ou chamar() (tela).',
};

export default tseslint.config(
  { ignores: ['node_modules', 'out', 'dist', 'release', '.cache', '.dados-dev', 'empacotamento'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', { paths: [driver, sqliteDoNode] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
  {
    // Módulos: nada de Electron direto.
    files: ['src/modulos/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { paths: [driver, sqliteDoNode, electron] }] },
  },
  {
    // Tela: roda no navegador embutido, sem Node e sem código do processo principal.
    files: ['src/tela/**/*.{ts,tsx}', 'src/modulos/*/tela/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [driver, sqliteDoNode, electron],
          patterns: [
            {
              group: ['node:*', '**/principal', '**/principal/**'],
              message: 'A tela só fala com o processo principal por chamar(). Tipos ficam em contrato.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    // Contratos e código compartilhado entram nos dois lados: sem Node, Electron ou banco.
    files: ['src/compartilhado/**/*.ts', 'src/modulos/*/contrato.ts', 'src/modulos/contratos.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [driver, sqliteDoNode, electron], patterns: [{ group: ['node:*', '**/principal/**', '**/tela/**'] }] },
      ],
    },
  },
  { files: ['ferramentas/**/*.mjs'], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ['src/principal/banco/driver.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
