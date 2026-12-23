// Variante e pasta de saida chegam do gerar.sh. No app de verdade, basta a parte fixa.
const pkg = require('./package.json');
const arch = process.env.ESTOQUE_ARCH || 'x64';
module.exports = {
  appId: 'br.com.estoqueloja.teste', // NUNCA mudar depois da 1a entrega: e o que liga a versao nova a antiga
  productName: 'Estoque Loja Teste', // idem: define a pasta de dados em %APPDATA%
  electronVersion: pkg.devDependencies.electron,
  directories: { output: process.env.ESTOQUE_SAIDA || 'saida', buildResources: 'build' },
  files: [
    'main.js', 'banco.js', 'package.json',
    '!node_modules/better-sqlite3/{deps,src}/**',
    '!node_modules/better-sqlite3/prebuilds/{darwin,linux,linuxmusl}-*.node',
    '!node_modules/better-sqlite3/prebuilds/win32-arm64.node',
  ],
  compression: process.env.ESTOQUE_COMPRESSAO || 'normal', // 'store' = rapido e maior, so para teste
  asarUnpack: ['**/*.node'],
  npmRebuild: false,             // nao recompilar no Linux: o binario de Windows ja vem pronto
  win: { target: [{ target: 'nsis', arch: [arch] }], icon: 'build/icon.png' },
  nsis: {
    oneClick: true, perMachine: false,   // instala no usuario atual, sem pedir administrador
    createDesktopShortcut: 'always', createStartMenuShortcut: true, shortcutName: 'Estoque Loja Teste',
    deleteAppDataOnUninstall: false,     // desinstalar mantem os dados
    installerLanguages: ['pt_BR'], language: '1046',
    artifactName: 'Estoque-Loja-Teste-Instalador-${version}-${arch}.${ext}',
  },
};
