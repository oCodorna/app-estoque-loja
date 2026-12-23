// App minimo: abre uma janela, grava uma linha no SQLite e le de volta.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { gravarELer } = require('./banco');

app.whenReady().then(async () => {
  // %APPDATA%\Estoque Loja Teste\dados : fora da pasta do programa, que e apagada a cada atualizacao.
  const pasta = path.join(app.getPath('userData'), 'dados');
  const r = gravarELer(pasta, app.getVersion());
  const janela = new BrowserWindow({ width: 700, height: 450 });
  await janela.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<title>Estoque Loja Teste</title><h1>Funcionou</h1><pre>${JSON.stringify(r, null, 2)}</pre>`));
  r.janela = janela.getTitle();
  fs.writeFileSync(path.join(pasta, 'resultado.json'), JSON.stringify(r, null, 2));
  if (process.argv.includes('--sair')) app.quit();
});
app.on('window-all-closed', () => app.quit());
