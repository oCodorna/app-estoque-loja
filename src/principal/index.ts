import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session } from 'electron';
import type { WebContents } from 'electron';
import { CANAL_EVENTO, CANAL_OPERACAO, type Eventos, type NomeEvento } from '../compartilhado/ponte';
import { traduzirErro } from './nucleo/erros';
import { criarAplicacao, type Aplicacao } from './aplicacao';
import { relogioReal } from './nucleo/contexto';
import { criarEncerramento } from './encerramento';
import { acharPastas, tamanhoMinimo } from './pastas';
import { criarPlataformaElectron } from './plataforma-electron';

/** Igual ao appId do instalador (empacotamento/electron-builder.config.cjs): junta janela e atalho na barra do Windows. */
const ID_NO_WINDOWS = 'br.com.estoquedaloja';
const INTERVALO_BACKUP_MS = 30 * 60 * 1000;
/** Só compara datas e contadores: relógio mudado com o programa aberto, e hora de mais uma cópia. */
const INTERVALO_CONFERENCIA_MS = 60 * 1000;

let janela: BrowserWindow | null = null;
let podeFechar = false;

function avisarTela<E extends NomeEvento>(evento: E, dados: Eventos[E]): void {
  if (janela && !janela.isDestroyed()) janela.webContents.send(CANAL_EVENTO, evento, dados);
}

function criarJanela(aplicacao: Aplicacao): void {
  const [minWidth, minHeight] = tamanhoMinimo(screen.getPrimaryDisplay().workAreaSize);
  const encerramento = encerrar(aplicacao);
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth,
    minHeight,
    show: false,
    title: 'Estoque da Loja',
    backgroundColor: '#f3f2f0',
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
    void encerramento.fechar();
  });
  janela.on('query-session-end', (evento) => {
    if (!podeFechar && encerramento.desligar(evento.reasons)) evento.preventDefault();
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

const encerrar = (aplicacao: Aplicacao) =>
  criarEncerramento({
    dadosAbertos: () => aplicacao.gerente.problema() === null,
    esperarFila: () => aplicacao.backup.esperarFila(),
    copiar: () => aplicacao.backup.concluir(),
    copiaPendente: () => aplicacao.backup.copiaPendente(),
    anotarInacabada: () => {
      aplicacao.backup.anotarInacabada();
    },
    avisarTela: (fechando) => {
      avisarTela('programa:fechando', fechando);
    },
    perguntar: async (falha) => {
      if (!janela) return true;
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
      return response !== 0;
    },
    sair: () => {
      podeFechar = true;
      aplicacao.relogio.gravar();
      aplicacao.gerente.fechar();
      app.quit();
    },
  });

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
  const { dados, backup, falha } = acharPastas(app);
  const aplicacao: Aplicacao = await criarAplicacao({
    pastaDados: dados,
    pastaBackup: backup,
    versao: app.getVersion(),
    plataforma: criarPlataformaElectron(
      () => janela,
      (onde, erro) => {
        aplicacao.registrarErro(onde, erro);
      },
    ),
    agora: relogioReal,
    aoMudarBackup: (situacao) => {
      avisarTela('backup:situacao', situacao);
    },
    aoMudarRelogio: (situacao) => {
      avisarTela('relogio:situacao', situacao);
    },
  });
  if (falha !== null) aplicacao.registrarErro('achar a pasta Documentos', falha);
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
  setInterval(() => {
    aplicacao.relogio.conferir();
    void aplicacao.conferirCopia();
  }, INTERVALO_CONFERENCIA_MS);
  // Mudou a escala ou o monitor com o programa aberto.
  screen.on('display-metrics-changed', () => {
    janela?.setMinimumSize(...tamanhoMinimo(screen.getPrimaryDisplay().workAreaSize));
  });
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
