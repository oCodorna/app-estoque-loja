import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { apagarSync, renomearSync } from '../nucleo/disco';
import { ErroNegocio, traduzirErro } from '../nucleo/erros';
import { abrirBanco, type Banco } from './driver';
import { ID_APLICACAO, exigirVersaoConhecida, migracoesAplicadas, migracoesPendentes, migrar, type Migracao } from './migrador';

/** Dono do arquivo de dados: abre, atualiza e troca (na restauração). */
export interface GerenteBanco {
  readonly caminho: string;
  /** Lança mensagem em português se os dados não puderam ser abertos. */
  atual(): Banco;
  /** null = tudo certo; texto = por que os dados não abriram (só a tela de restaurar funciona). */
  problema(): string | null;
  abrir(): Promise<void>;
  /** Os dados sumiram ou estão vazios, mas esta loja já foi usada aqui. */
  dadosAusentes(): boolean;
  /** Só com dadosAusentes(): a pessoa escolheu começar uma loja nova. */
  comecarDoZero(): Promise<void>;
  /** Põe o arquivo no lugar do banco atual. Se o novo não abrir, volta o anterior. */
  trocarPor(arquivo: string): void;
  fechar(): void;
}

const AUSENTES =
  'Os dados da loja não estão mais neste computador: o arquivo sumiu ou ficou vazio. Restaure a cópia mais recente da lista abaixo.';

const PRESO = 'O Windows está segurando o arquivo de dados. Feche o programa e abra de novo daqui a um minuto.';

const sufixos = ['', '-wal', '-shm'];

export function criarGerenteBanco(opcoes: {
  caminho: string;
  migracoes: readonly Migracao[];
  agora: () => string;
  /** Chamado antes de atualizar um banco que já tem dados. Se falhar, a atualização não acontece. */
  antesDeAtualizar: (banco: Banco) => Promise<void>;
  /** Há sinal de que esta loja já foi usada neste computador (cópias de segurança)? */
  jaFoiUsado: () => Promise<boolean>;
  registrarErro: (onde: string, erro: unknown) => void;
}): GerenteBanco {
  const { caminho, migracoes, agora } = opcoes;
  const anterior = `${caminho}.anterior`;
  /** Existe enquanto uma troca que falhou não foi desfeita por inteiro: vale o ".anterior", não o que está no lugar dele. */
  const desfazer = `${caminho}.desfazer`;
  let banco: Banco | null = null;
  let problema: string | null = 'Os dados ainda não foram abertos.';
  let ausentes = false;

  const usar = (novo: Banco) => {
    banco = novo;
    problema = null;
    ausentes = false;
  };

  /** Banco sem nada dentro só é normal na primeira instalação. Senão, abrir como loja nova esconderia a perda. */
  const recusarVazio = () => {
    ausentes = true;
    problema = AUSENTES;
  };

  /** O que sobrou de uma troca que deu certo. Se não sair agora, sai na próxima vez que o programa abrir. */
  const apagarAnterior = () => {
    try {
      apagarSync(anterior);
    } catch (erro) {
      opcoes.registrarErro('apagar o banco anterior', erro);
    }
  };

  /** Faltou luz no meio de uma restauração, ou ela falhou: volta o que estava em uso. Falso = não deu, o arquivo está preso. */
  const terminarDeDesfazer = (): boolean => {
    try {
      const trocaFalhou = existsSync(desfazer);
      if (existsSync(anterior) && (trocaFalhou || !existsSync(caminho))) {
        if (trocaFalhou) for (const s of [...sufixos].reverse()) apagarSync(caminho + s);
        renomearSync(anterior, caminho);
      }
      apagarSync(desfazer);
      return true;
    } catch (erro) {
      opcoes.registrarErro('voltar ao banco anterior', erro);
      problema = PRESO;
      return false;
    }
  };

  const abrir = async (aceitarVazio: boolean) => {
    mkdirSync(dirname(caminho), { recursive: true });
    // Seguir daqui abriria a loja errada, ou uma vazia.
    if (!terminarDeDesfazer()) return;
    let novo: Banco | null = null;
    try {
      const jaUsado = !aceitarVazio && (await opcoes.jaFoiUsado());
      // Conferido antes de abrir: abrir criaria o arquivo e jogaria fora um -wal que ainda pode ter dados.
      if (jaUsado && (statSync(caminho, { throwIfNoEntry: false })?.size ?? 0) === 0) {
        recusarVazio();
        return;
      }
      novo = abrirBanco(caminho);
      if (jaUsado && novo.valor<number>('SELECT COUNT(*) FROM sqlite_master') === 0) {
        novo.fechar();
        recusarVazio();
        return;
      }
      conferirDono(novo);
      exigirVersaoConhecida(novo, migracoes);
      if (migracoesAplicadas(novo).length > 0 && migracoesPendentes(novo, migracoes).length > 0) {
        await opcoes.antesDeAtualizar(novo);
      }
      migrar(novo, migracoes, agora);
      usar(novo);
      apagarAnterior();
    } catch (erro) {
      opcoes.registrarErro('abrir banco', erro);
      novo?.fechar();
      problema = traduzirErro(erro).mensagem;
    }
  };

  return {
    caminho,
    atual: () => {
      if (!banco) throw new ErroNegocio(problema ?? 'Os dados não estão abertos.', 'disco');
      return banco;
    },
    problema: () => problema,
    abrir: () => abrir(false),
    dadosAusentes: () => ausentes,
    comecarDoZero: async () => {
      if (!ausentes) throw new ErroNegocio('Os dados da loja estão neste computador. Não é preciso começar do zero.', 'conflito');
      for (const s of sufixos) apagarSync(caminho + s);
      await abrir(true);
      if (problema !== null) throw new ErroNegocio(problema, 'disco');
    },
    trocarPor: (arquivo) => {
      // Uma troca anterior ainda por desfazer: os dados de verdade estão em ".anterior", que daqui a pouco daria lugar a outro.
      if (banco === null && !terminarDeDesfazer()) throw new ErroNegocio(PRESO, 'disco');
      const antes = { problema, ausentes };
      banco?.fechar();
      banco = null;
      problema = 'Os dados estão sendo restaurados.';
      const haviaBanco = existsSync(caminho);
      let guardado = false;
      let trocado = false;
      let novo: Banco | null = null;
      try {
        if (haviaBanco) {
          apagarSync(anterior);
          renomearSync(caminho, anterior);
          guardado = true;
        }
        for (const s of ['-wal', '-shm']) apagarSync(caminho + s);
        renomearSync(arquivo, caminho);
        trocado = true;
        novo = abrirBanco(caminho);
        migrar(novo, migracoes, agora);
        usar(novo);
      } catch (erro) {
        opcoes.registrarErro('trocar banco', erro);
        novo?.fechar();
        try {
          // O banco sai por último: um -wal alheio ao lado de outro banco o estragaria.
          if (guardado) writeFileSync(desfazer, '');
          if (guardado || trocado) for (const s of [...sufixos].reverse()) apagarSync(caminho + s);
          if (guardado) {
            renomearSync(anterior, caminho);
            apagarSync(desfazer);
          }
        } catch (outro) {
          // Os dados estão inteiros em ".anterior", e abrir() os põe no lugar.
          opcoes.registrarErro('voltar ao banco anterior', outro);
          problema = PRESO;
          throw new ErroNegocio(PRESO, 'disco');
        }
        if (antes.problema !== null) {
          // Já não abria antes: continua na tela de restaurar, sem criar um banco vazio no lugar.
          ({ problema, ausentes } = antes);
          throw erro;
        }
        try {
          usar(abrirBanco(caminho));
        } catch (outro) {
          problema = traduzirErro(outro).mensagem;
        }
        throw erro;
      }
      apagarAnterior();
    },
    fechar: () => {
      banco?.fechar();
      banco = null;
      problema = 'O programa está fechando.';
    },
  };
}

/** Banco novo (vazio) ou nosso. Arquivo SQLite de outro programa é recusado. */
export function conferirDono(banco: Banco): void {
  const tabelas = banco.valor<number>('SELECT COUNT(*) FROM sqlite_master');
  if (tabelas > 0 && banco.pragma('application_id') !== ID_APLICACAO) {
    throw new ErroNegocio('Este arquivo não é uma cópia dos dados da loja.', 'validacao');
  }
}

/** Guarda os arquivos de um banco que não abre, do jeito que estão, antes de uma restauração. */
export function guardarDanificado(caminho: string, pasta: string, carimbo: string): void {
  mkdirSync(pasta, { recursive: true });
  // Uma troca ficou pela metade: os dados de verdade estão no ".anterior", e o que está no lugar deles não interessa.
  if (existsSync(`${caminho}.anterior`) && (existsSync(`${caminho}.desfazer`) || !existsSync(caminho))) {
    copyFileSync(`${caminho}.anterior`, join(pasta, `danificado-${carimbo}.db`));
    return;
  }
  for (const s of sufixos) {
    // O -shm fica de fora: o SQLite refaz, e com o banco aberto o Windows pode não deixar ler.
    if (s !== '-shm' && existsSync(caminho + s)) copyFileSync(caminho + s, join(pasta, `danificado-${carimbo}.db${s}`));
  }
}
