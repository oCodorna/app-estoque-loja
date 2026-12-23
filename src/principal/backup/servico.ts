import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { CopiaDisponivel, ResultadoPasta, SituacaoBackup, TipoBackup } from '../../compartilhado/backup';
import { formatarMomento, somarDias } from '../../compartilhado/datas';
import { abrirBanco, comoErroSqlite, type Banco } from '../banco/driver';
import { conferirDono, guardarDanificado, type GerenteBanco } from '../banco/gerente';
import { exigirVersaoConhecida, migracoesAplicadas, type Migracao } from '../banco/migrador';
import { ErroNegocio, traduzirErro } from '../nucleo/erros';
import { copiasParaApagar, lerNomeDaCopia, nomeDaCopia } from './arquivos';

/**
 * Fica num arquivo ao lado do banco, não dentro dele: restaurar uma cópia antiga não pode trocar as pastas
 * escolhidas neste computador nem apagar o aviso de falha.
 */
interface Estado {
  pastasExtras: string[];
  ultimoSucessoEm: string | null;
  ultimoArquivo: string | null;
  ultimosResultados: ResultadoPasta[];
  /** A última cópia falhou porque os dados em uso estão danificados. */
  dadosDanificados: boolean;
}
const ESTADO_VAZIO: Estado = { pastasExtras: [], ultimoSucessoEm: null, ultimoArquivo: null, ultimosResultados: [], dadosDanificados: false };
const DADOS_DANIFICADOS = 'Os dados deste computador estão danificados. Restaure a última cópia de segurança.';

export interface ServicoBackup {
  situacao(): SituacaoBackup;
  /** Faz a cópia agora, na pasta local e nas extras. Só lança se a cópia local falhar. */
  copiar(tipo: TipoBackup): Promise<SituacaoBackup>;
  /** Faz a cópia do dia, se ainda não houve, e tenta de novo as pastas que falharam. Não lança. */
  verificarDiaria(): Promise<void>;
  /** Cópia só local, antes de atualizar o banco. */
  copiarAntesDeAtualizar(banco: Banco): Promise<void>;
  adicionarPasta(pasta: string): Promise<SituacaoBackup>;
  removerPasta(pasta: string): SituacaoBackup;
  listar(): Promise<CopiaDisponivel[]>;
  /** Guarda o estado atual, confere a cópia e só então troca os dados. */
  restaurar(arquivo: string): Promise<void>;
  emManutencao(): boolean;
  /** Já houve cópia desta loja neste computador? */
  jaFoiUsado(): Promise<boolean>;
  /** Os dados sumiram: além de restaurar, a pessoa pode começar uma loja nova. */
  podeComecarDoZero(): boolean;
  comecarDoZero(): Promise<void>;
}

export function criarServicoBackup(dep: {
  gerente: () => GerenteBanco;
  pastaLocal: string;
  arquivoEstado: string;
  migracoes: readonly Migracao[];
  agora: () => string;
  registrarErro: (onde: string, erro: unknown) => void;
  aoMudar?: (situacao: SituacaoBackup) => void;
  /** Falso = a data do computador é suspeita, e apagar cópia antiga por ela perderia o histórico. */
  dataConfiavel: () => boolean;
  aoTrocarDados?: () => void;
}): ServicoBackup {
  const pastaLocal = resolve(dep.pastaLocal);
  let estado = lerEstado();
  let manutencao = false;
  let fila: Promise<unknown> = Promise.resolve();

  /** Uma cópia ou restauração de cada vez. */
  function emFila<T>(fn: () => Promise<T>): Promise<T> {
    const vez = fila.then(fn, fn);
    fila = vez.catch(() => undefined);
    return vez;
  }

  function lerEstado(): Estado {
    let texto: string;
    try {
      texto = readFileSync(dep.arquivoEstado, 'utf8');
    } catch (erro) {
      if ((erro as { code?: string }).code !== 'ENOENT') dep.registrarErro('ler estado do backup', erro);
      return { ...ESTADO_VAZIO };
    }
    try {
      return { ...ESTADO_VAZIO, ...(JSON.parse(texto) as Partial<Estado>) };
    } catch (erro) {
      dep.registrarErro('ler estado do backup', erro);
      return { ...ESTADO_VAZIO };
    }
  }

  /** O aviso sai mesmo se o arquivo não puder ser gravado: sem espaço no disco é justo quando ele faz falta. */
  function gravarEstado(mudanca: Partial<Estado>): void {
    estado = { ...estado, ...mudanca };
    try {
      escreverEstado(estado);
    } catch (erro) {
      dep.registrarErro('gravar estado do backup', erro);
    }
    dep.aoMudar?.(situacao());
  }

  function escreverEstado(novo: Estado): void {
    const temporario = `${dep.arquivoEstado}.tmp`;
    writeFileSync(temporario, JSON.stringify(novo, null, 2));
    renameSync(temporario, dep.arquivoEstado);
  }

  /** Escolha da pessoa: se não der para gravar, ela precisa saber que não valeu. */
  function gravarPastas(mudanca: Partial<Estado>): void {
    escreverEstado({ ...estado, ...mudanca });
    gravarEstado(mudanca);
  }

  function situacao(): SituacaoBackup {
    const falhas = estado.ultimosResultados.filter((r) => !r.ok);
    const base = {
      ultimoSucessoEm: estado.ultimoSucessoEm,
      pastaLocal,
      pastasExtras: estado.pastasExtras,
      ultimosResultados: estado.ultimosResultados,
    };
    if (estado.dadosDanificados) return { ...base, nivel: 'erro', mensagem: DADOS_DANIFICADOS };
    const falha = falhas[0];
    if (falha) {
      return { ...base, nivel: 'erro', mensagem: `A cópia de segurança falhou em "${falha.pasta}": ${falha.mensagem}` };
    }
    if (estado.ultimoSucessoEm && estado.ultimoSucessoEm.slice(0, 10) < somarDias(dep.agora().slice(0, 10), -2)) {
      return {
        ...base,
        nivel: 'erro',
        mensagem: `A última cópia de segurança é de ${formatarMomento(estado.ultimoSucessoEm)}. Faça uma cópia agora.`,
      };
    }
    if (estado.pastasExtras.length === 0) {
      return {
        ...base,
        nivel: 'atencao',
        mensagem:
          'As cópias de segurança estão só neste computador. Escolha também um pendrive ou a pasta do Google Drive.',
      };
    }
    return { ...base, nivel: 'ok', mensagem: null };
  }

  /** Cópia pela API do SQLite, conferida e com nome definitivo só no fim: arquivo pela metade nunca parece bom. */
  async function gerarLocal(banco: Banco, tipo: TipoBackup): Promise<string> {
    await mkdir(pastaLocal, { recursive: true });
    const destino = join(pastaLocal, nomeDaCopia(dep.agora(), tipo));
    const parcial = `${destino}.parcial`;
    await rm(parcial, { force: true });
    try {
      await banco.copiarPara(parcial);
      const copia = abrirBanco(parcial);
      try {
        copia.pragma('journal_mode = DELETE'); // um arquivo só, sem -wal ao lado
        if (!integro(copia)) {
          // A cópia sai igual ao original: se ele também não passa, o defeito é nos dados em uso.
          throw integro(banco)
            ? new ErroNegocio('A cópia ficou com defeito ao ser gravada. O disco pode estar com problema.', 'disco')
            : new ErroDadosDanificados();
        }
      } finally {
        copia.fechar();
      }
      await rename(parcial, destino);
    } catch (erro) {
      for (const s of ['', '-wal', '-shm', '-journal']) await rm(parcial + s, { force: true }).catch(() => undefined);
      throw erro;
    }
    await limpar(pastaLocal, basename(destino));
    return destino;
  }

  async function limpar(pasta: string, recente: string): Promise<void> {
    if (!dep.dataConfiavel()) return;
    try {
      for (const nome of copiasParaApagar(await readdir(pasta), dep.agora().slice(0, 10), recente)) {
        await rm(join(pasta, nome), { force: true });
      }
    } catch (erro) {
      dep.registrarErro(`limpar cópias antigas em ${pasta}`, erro);
    }
  }

  /** Não cria a pasta: se o pendrive não está conectado, tem que falhar e avisar, não gravar em outro lugar. */
  async function enviarPara(pasta: string, arquivo: string): Promise<ResultadoPasta> {
    const destino = join(pasta, basename(arquivo));
    const parcial = `${destino}.parcial`;
    try {
      if (!(await stat(pasta)).isDirectory()) throw new ErroNegocio('Não é uma pasta.', 'disco');
      await copyFile(arquivo, parcial);
      if ((await resumo(parcial)) !== (await resumo(arquivo))) {
        throw new ErroNegocio('A cópia ficou diferente do original. O pendrive pode estar com defeito.', 'disco');
      }
      await rename(parcial, destino);
      await limpar(pasta, basename(arquivo));
      return { pasta, ok: true, mensagem: null };
    } catch (erro) {
      dep.registrarErro(`cópia em ${pasta}`, erro);
      await rm(parcial, { force: true }).catch(() => undefined);
      return { pasta, ok: false, mensagem: traduzirErro(erro).mensagem };
    }
  }

  async function copiar(tipo: TipoBackup): Promise<SituacaoBackup> {
    let arquivo: string;
    try {
      arquivo = await gerarLocal(dep.gerente().atual(), tipo);
    } catch (erro) {
      dep.registrarErro('cópia de segurança local', erro);
      const { mensagem } = traduzirErro(erro);
      const dadosDanificados = erro instanceof ErroDadosDanificados || comoErroSqlite(erro)?.codigo.startsWith('SQLITE_CORRUPT') === true;
      gravarEstado({ ultimosResultados: [{ pasta: pastaLocal, ok: false, mensagem }], dadosDanificados });
      if (dadosDanificados) throw new ErroDadosDanificados();
      throw new ErroNegocio(`A cópia de segurança falhou: ${mensagem}`, 'disco');
    }
    const resultados: ResultadoPasta[] = [{ pasta: pastaLocal, ok: true, mensagem: null }];
    for (const pasta of estado.pastasExtras) resultados.push(await enviarPara(pasta, arquivo));
    gravarEstado({ ultimoSucessoEm: dep.agora(), ultimoArquivo: arquivo, ultimosResultados: resultados, dadosDanificados: false });
    return situacao();
  }

  async function reenviarFalhas(): Promise<void> {
    const arquivo = estado.ultimoArquivo;
    const falhas = new Set(estado.ultimosResultados.filter((r) => !r.ok).map((r) => r.pasta));
    if (!arquivo || falhas.size === 0) return;
    const resultados: ResultadoPasta[] = [];
    for (const r of estado.ultimosResultados) {
      resultados.push(falhas.has(r.pasta) ? await enviarPara(r.pasta, arquivo) : r);
    }
    gravarEstado({ ultimosResultados: resultados });
  }

  /** Dados que nem dão para copiar direito são guardados do jeito que estão: não podem impedir a restauração. */
  async function guardarAtual(gerente: GerenteBanco): Promise<void> {
    if (gerente.problema() === null) {
      try {
        await gerarLocal(gerente.atual(), 'antes-restaurar');
        return;
      } catch (erro) {
        dep.registrarErro('cópia antes de restaurar', erro);
      }
    }
    guardarDanificado(gerente.caminho, pastaLocal, dep.agora().replace(' ', '_').replace(/:/g, ''));
  }

  async function listar(): Promise<CopiaDisponivel[]> {
    const copias: CopiaDisponivel[] = [];
    for (const pasta of [pastaLocal, ...estado.pastasExtras]) {
      const nomes = await readdir(pasta).catch(() => [] as string[]); // pendrive desconectado: só não aparece
      for (const nome of nomes) {
        const lido = lerNomeDaCopia(nome);
        if (!lido) continue;
        const caminho = join(pasta, nome);
        copias.push({ caminho, pasta, ...lido, tamanhoBytes: (await stat(caminho)).size });
      }
    }
    return copias.sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1));
  }

  async function restaurar(arquivo: string): Promise<void> {
    const gerente = dep.gerente();
    const temporario = `${gerente.caminho}.restaurar`;
    const limparTemporario = () => {
      for (const s of ['', '-wal', '-shm', '-journal']) rmSync(temporario + s, { force: true });
    };
    manutencao = true;
    try {
      limparTemporario();
      await copyFile(arquivo, temporario);
      const copia = abrirBanco(temporario);
      try {
        copia.pragma('journal_mode = DELETE');
        conferirDono(copia);
        if (migracoesAplicadas(copia).length === 0) {
          throw new ErroNegocio('Este arquivo não é uma cópia dos dados da loja.', 'validacao');
        }
        if (!integro(copia)) throw new ErroNegocio('A cópia está danificada. Escolha outra.', 'disco');
        exigirVersaoConhecida(copia, dep.migracoes);
      } finally {
        copia.fechar();
      }
      await guardarAtual(gerente);
      gerente.trocarPor(temporario);
      // O que deu errado com os dados antigos não vale para os novos.
      gravarEstado({ dadosDanificados: false, ultimosResultados: estado.ultimosResultados.filter((r) => r.ok) });
      dep.aoTrocarDados?.();
    } catch (erro) {
      dep.registrarErro('restaurar cópia', erro);
      const { codigo, mensagem } = traduzirErro(erro);
      throw new ErroNegocio(`Não foi possível restaurar. Os dados de antes foram mantidos. ${mensagem}`, codigo);
    } finally {
      limparTemporario();
      manutencao = false;
    }
  }

  return {
    situacao,
    emManutencao: () => manutencao,
    copiar: (tipo) => emFila(() => copiar(tipo)),
    copiarAntesDeAtualizar: async (banco) => {
      await emFila(() => gerarLocal(banco, 'antes-atualizar'));
    },
    verificarDiaria: () =>
      emFila(async () => {
        if (dep.gerente().problema() !== null) return;
        try {
          const localFalhou = estado.ultimosResultados.some((r) => r.pasta === pastaLocal && !r.ok);
          const feitaHoje = estado.ultimoSucessoEm?.slice(0, 10) === dep.agora().slice(0, 10);
          if (localFalhou || !feitaHoje) await copiar('diario');
          else await reenviarFalhas();
        } catch {
          // copiar() já registrou a falha e o aviso aparece pela situação.
        }
      }),
    adicionarPasta: (escolhida) =>
      emFila(async () => {
        const pasta = resolve(escolhida);
        if (pasta === pastaLocal || estado.pastasExtras.includes(pasta)) {
          throw new ErroNegocio('Esta pasta já recebe as cópias.', 'conflito');
        }
        gravarPastas({ pastasExtras: [...estado.pastasExtras, pasta] });
        return copiar('manual');
      }),
    removerPasta: (pasta) => {
      gravarPastas({
        pastasExtras: estado.pastasExtras.filter((p) => p !== pasta),
        ultimosResultados: estado.ultimosResultados.filter((r) => r.pasta !== pasta),
      });
      return situacao();
    },
    listar,
    jaFoiUsado: async () => existsSync(dep.arquivoEstado) || (await listar()).length > 0,
    podeComecarDoZero: () => dep.gerente().dadosAusentes(),
    comecarDoZero: () =>
      emFila(async () => {
        const gerente = dep.gerente();
        if (gerente.dadosAusentes()) guardarDanificado(gerente.caminho, pastaLocal, dep.agora().replace(' ', '_').replace(/:/g, ''));
        await gerente.comecarDoZero();
        dep.aoTrocarDados?.();
      }),
    restaurar: (arquivo) => emFila(() => restaurar(arquivo)),
  };
}

class ErroDadosDanificados extends ErroNegocio {
  constructor() {
    super(DADOS_DANIFICADOS, 'disco');
  }
}

function integro(banco: Banco): boolean {
  try {
    return banco.pragma('integrity_check') === 'ok';
  } catch (erro) {
    if (comoErroSqlite(erro)?.codigo.startsWith('SQLITE_CORRUPT')) return false;
    throw erro;
  }
}

function resumo(arquivo: string): Promise<string> {
  return new Promise((ok, falhou) => {
    const hash = createHash('sha256');
    createReadStream(arquivo)
      .on('error', falhou)
      .on('data', (parte) => hash.update(parte))
      .on('end', () => ok(hash.digest('hex')));
  });
}
