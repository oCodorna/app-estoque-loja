// Identidade do programa. NÃO MUDAR depois da primeira entrega: appId liga a versão nova à instalada, "name"
// (package.json da raiz) é a pasta do programa e "productName" é a pasta dos dados em %APPDATA%.
const { join } = require('node:path');
const { gravarLista } = require('./arquivos-do-programa.js');
const pkg = require(join(process.env.ESTOQUE_COPIA, 'package.json'));

module.exports = {
  appId: 'br.com.estoquedaloja',
  productName: pkg.productName,
  copyright: 'Uso interno da loja',
  electronVersion: pkg.devDependencies.electron,
  directories: { output: process.env.ESTOQUE_SAIDA, buildResources: join(__dirname, 'recursos') },
  // Lista do que entra: só o build e as dependências de execução. Todo o resto do repositório fica de fora.
  files: [
    'out/**/*',
    'package.json',
    '!**/*.map',
    '!**/*.{test,spec}.*',
    '!**/node_modules/*/{test.js,vitest.config.js,docs/**}', // sobras de teste e documentação de bibliotecas
    '!**/node_modules/worker-f/{lib,commonjs}/createWorkerFunctionTests.js',
    '!**/node_modules/zod/src/**', // fontes e testes do zod; ele roda pelo que está fora de src
    '!**/node_modules/node-addon-api/**',
    '!**/node_modules/better-sqlite3/{deps,src,build,binding.gyp}',
    '!**/node_modules/better-sqlite3/{deps,src,build}/**',
    '!**/node_modules/better-sqlite3/prebuilds/{darwin,linux,linuxmusl}-*.node',
    '!**/node_modules/better-sqlite3/prebuilds/win32-arm64.node',
  ],
  asarUnpack: ['**/*.node'],
  electronLanguages: ['pt-BR', 'en-US'],
  npmRebuild: false, // o better-sqlite3 já traz o binário de Windows pronto
  compression: process.env.ESTOQUE_COMPRESSAO || 'normal',
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: join(__dirname, 'recursos/icone.ico') },
  // A pasta do programa já está pronta aqui e o instalador ainda não foi montado.
  artifactBuildStarted: () => gravarLista(join(process.env.ESTOQUE_SAIDA, 'win-unpacked'), join(__dirname, '.tmp/arquivos-do-programa.nsh')),
  nsis: {
    include: join(__dirname, 'instalador.nsh'), // espaço em disco e troca segura do programa
    packElevateHelper: false, // só serviria para instalar como administrador
    oneClick: true,
    perMachine: false, // instala para o usuário atual, sem pedir senha de administrador
    createDesktopShortcut: 'always',
    createStartMenuShortcut: true,
    shortcutName: pkg.productName,
    uninstallDisplayName: pkg.productName,
    deleteAppDataOnUninstall: false, // desinstalar não apaga os dados da loja
    installerLanguages: ['pt_BR'],
    language: '1046',
    artifactName: 'Estoque-da-Loja-Instalador-${version}.${ext}',
  },
};
