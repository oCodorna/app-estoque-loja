import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, session } from 'electron';
import type { WebContents } from 'electron';
import { CANAL_EVENTO, CANAL_OPERACAO, type Eventos, type NomeEvento } from '../compartilhado/ponte';
import { traduzirErro } from './nucleo/erros';
import { criarAplicacao, type Aplicacao } from './aplicacao';
import { relogioReal } from './nucleo/contexto';
import { criarPlataformaElectron } from './plataforma-electron';

/** Igual ao appId do instalador (empacotamento/electron-builder.config.cjs): junta janela e atalho na barra do Windows. */
const ID_NO_WINDOWS = 'br.com.estoquedaloja';
const INTERVALO_BACKUP_MS = 30 * 60 * 1000;
/** Só compara duas datas: percebe o relógio mudado com o programa aberto. */
const INTERVALO_RELOGIO_MS = 60 * 1000;
const LIMITE_BACKUP_AO_FECHAR_MS = 90 * 1000;

let janela: BrowserWindow | null = null;
let podeFechar = false;
let fechando = false;

/** Em desenvolvimento os dados ficam em .dados-dev (ou LOJA_DADOS_DIR), nunca na pasta do programa instalado. */
function pastas(): { dados: string; backup: string } {
  if (app.isPackaged) {
    return { dados: join(app.getPath('userData'), 'dados'), backup: join(app.getPath('documents'), 'Backup do Estoque') };
  }
  const raiz = process.env['LOJA_DADOS_DIR'] ?? join(app.getAppPath(), '.dados-dev');
  return { dados: raiz, backup: join(raiz, 'backups') };
}

function avisarTela<E extends NomeEvento>(evento: E, dados: Eventos[E]): void {
  if (janela && !janela.isDestroyed()) janela.webContents.send(CANAL_EVENTO, evento, dados);
}

function criarJanela(aplicacao: Aplicacao): void {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Estoque da Loja',
    backgroundColor: '#f4f5f7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  janela.once('ready-to-show', () => {
    janela?.maximize();
    janela?.show();
  });
  janela.on('close', (evento) => {
    if (podeFechar) return;
    evento.preventDefault();
    void fecharComBackup(aplicacao);
  });
  janela.on('closed', () => {
    janela = null;
  });
  // A tela nunca sai do programa: nada de abrir endereço externo nem janela nova.
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (evento) => {
    // Recarregar a própria página (depois de restaurar) também passa por aqui e é permitido.
    if (!enderecoNosso(evento.url)) evento.preventDefault();
  });
  const enderecoDev = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && enderecoDev) void janela.loadURL(enderecoDev);
  else void janela.loadFile(join(__dirname, '../renderer/index.html'));
}

async function fecharComBackup(aplicacao: Aplicacao): Promise<void> {
  if (fechando) return;
  fechando = true;
  avisarTela('programa:fechando', true);
  let falha: string | null = null;
  if (aplicacao.gerente.problema() === null) {
    try {
      const situacao = await comLimite(aplicacao.backup.copiar('fechamento'), LIMITE_BACKUP_AO_FECHAR_MS);
      if (situacao === null) falha = 'A cópia de segurança está demorando demais.';
      else if (situacao.nivel === 'erro') falha = situacao.mensagem;
    } catch (erro) {
      falha = traduzirErro(erro).mensagem;
    }
  }
  if (falha && janela) {
    const { response } = await dialog.showMessageBox(janela, {
      type: 'warning',
      title: 'Cópia de segurança',
      message: falha,
      detail: 'Os dados da loja estão salvos neste computador, mas a cópia de segurança não ficou completa.',
      buttons: ['Voltar ao programa', 'Fechar assim mesmo'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 0) {
      fechando = false;
      avisarTela('programa:fechando', false);
      return;
    }
  }
  podeFechar = true;
  aplicacao.relogio.gravar();
  aplicacao.gerente.fechar();
  app.quit();
}

/** null = passou do limite. */
function comLimite<T>(promessa: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((ok, falhou) => {
    const relogio = setTimeout(() => {
      ok(null);
    }, ms);
    promessa.then(ok, falhou).finally(() => {
      clearTimeout(relogio);
    });
  });
}

/** Só a nossa própria página pode pedir operações. */
function ehNossaTela(remetente: WebContents, endereco: string | undefined): boolean {
  return janela !== null && remetente === janela.webContents && endereco !== undefined && enderecoNosso(endereco);
}

function enderecoNosso(endereco: string): boolean {
  const enderecoDev = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && enderecoDev) return endereco.startsWith(enderecoDev);
  if (!endereco.startsWith('file:')) return false;
  // Sem ligar para maiúsculas: o Windows às vezes troca a letra do disco (C: e c:).
  const caminho = fileURLToPath(endereco.split(/[?#]/)[0] ?? '').toLowerCase();
  return caminho === join(__dirname, '../renderer/index.html').toLowerCase();
}

async function iniciar(): Promise<void> {
  const { dados, backup } = pastas();
  const aplicacao = await criarAplicacao({
    pastaDados: dados,
    pastaBackup: backup,
    versao: app.getVersion(),
    plataforma: criarPlataformaElectron(() => janela),
    agora: relogioReal,
    aoMudarBackup: (situacao) => {
      avisarTela('backup:situacao', situacao);
    },
    aoMudarRelogio: (situacao) => {
      avisarTela('relogio:situacao', situacao);
    },
  });
  process.on('unhandledRejection', (erro) => {
    aplicacao.registrarErro('promessa sem tratamento', erro);
  });
  ipcMain.handle(CANAL_OPERACAO, (evento, nome: unknown, entrada: unknown) => {
    if (!ehNossaTela(evento.sender, evento.senderFrame?.url)) throw new Error('Pedido recusado.');
    return aplicacao.executar(String(nome), entrada);
  });
  session.defaultSession.setPermissionRequestHandler((_conteudo, _permissao, responder) => {
    responder(false);
  });
  if (app.isPackaged) Menu.setApplicationMenu(null);
  criarJanela(aplicacao);
  void aplicacao.backup.verificarDiaria();
  setInterval(() => void aplicacao.backup.verificarDiaria(), INTERVALO_BACKUP_MS);
  setInterval(() => aplicacao.relogio.conferir(), INTERVALO_RELOGIO_MS);
}

// Antes de o Electron ficar pronto: senão campos de data e botões seguem o idioma do Windows (mês/dia/ano em inglês).
app.commandLine.appendSwitch('lang', 'pt-BR');

// Dois programas abertos no mesmo banco: o segundo só traz o primeiro para a frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(ID_NO_WINDOWS);
  app.on('second-instance', () => {
    if (janela?.isMinimized()) janela.restore();
    janela?.focus();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  app
    .whenReady()
    .then(iniciar)
    .catch((erro: unknown) => {
      console.error(erro);
      dialog.showErrorBox('Estoque da Loja', `O programa não conseguiu abrir.\n\n${traduzirErro(erro).mensagem}`);
      podeFechar = true;
      app.exit(1);
    });
}
