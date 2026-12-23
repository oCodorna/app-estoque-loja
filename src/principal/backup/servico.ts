import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { CopiaDisponivel, ListaDeCopias, ResultadoPasta, SituacaoBackup, TipoBackup } from '../../compartilhado/backup';
import { formatarMomento, lerData, somarDias } from '../../compartilhado/datas';
import { abrirBanco, comoErroSqlite, type Banco } from '../banco/driver';
import { conferirDono, guardarDanificado, type GerenteBanco } from '../banco/gerente';
import { exigirVersaoConhecida, migracoesAplicadas, type Migracao } from '../banco/migrador';
import { apagar, apagarSync, renomear, renomearSync } from '../nucleo/disco';
import { ErroNegocio, traduzirErro } from '../nucleo/erros';
import { copiasParaApagar, ehSobra, emOutrasLetras, lerNomeDaCopia, nomeDaCopia } from './arquivos';

/** Com gravação nova, faz outra cópia depois deste tempo, assim que o programa ficar parado um instante. */
const HORAS_ENTRE_COPIAS = 3;
/** Balcão que não para: a partir daqui a cópia sai mesmo assim. */
const HORAS_ESPERANDO_PARAR = 5;
/** Gravado em cada pendrive ou pasta escolhida, para reconhecer o lugar quando o Windows muda a letra dele. */
const ARQUIVO_MARCA = 'estoque-da-loja.txt';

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
  /** Identifica as pastas deste computador (ver ARQUIVO_MARCA). */
  id: string;
  /** Pastas extras em que a marca já foi gravada. */
  marcadas: string[];
}
const ESTADO_VAZIO: Estado = {
  pastasExtras: [], ultimoSucessoEm: null, ultimoArquivo: null, ultimosResultados: [], dadosDanificados: false, id: '', marcadas: [],
};
const NAO_ACHEI =
  'Não achei o lugar escolhido. Se for um pendrive, confira se está conectado. Se estiver, clique em "Adicionar pendrive ou pasta", escolha-o de novo e use "Parar de copiar" no antigo.';
const OUTRO_NO_LUGAR =
  'O pendrive ou a pasta que está aí não é o que você escolheu. Conecte o de sempre ou, para usar este, clique em "Adicionar pendrive ou pasta" e escolha-o.';
const DADOS_DANIFICADOS = 'Os dados deste computador estão danificados. Restaure a última cópia de segurança.';

export interface ServicoBackup {
  situacao(): SituacaoBackup;
  /** Faz a cópia agora, na pasta local e nas extras. Só lança se a cópia local falhar. */
  copiar(tipo: TipoBackup): Promise<SituacaoBackup>;
  /** Faz a cópia do dia, se ainda não houve, e tenta de novo as pastas que falharam. Não lança. */
  verificarDiaria(): Promise<void>;
  /** Mais uma cópia no meio do dia, se já passou tempo e há gravação nova. parado = ninguém está usando a tela. Não lança. */
  verificarDuranteODia(parado: boolean): Promise<void>;
  /** Cópia logo depois de fechar o caixa. Não lança. */
  copiarSeMudou(): Promise<void>;
  /** Algo foi gravado depois da última cópia (ou não dá para saber, porque o programa acabou de abrir). */
  temGravacaoNova(): boolean;
  /** Cópia só local, antes de atualizar o banco. */
  copiarAntesDeAtualizar(banco: Banco): Promise<void>;
  /**
   * Com a loja vazia e uma pasta que já tem cópias com dados, não adiciona nem copia: devolve em `restaurar` a mais
   * recente delas. mesmoVazia = a pessoa preferiu seguir com a loja vazia.
   */
  adicionarPasta(pasta: string, mesmoVazia?: boolean): Promise<SituacaoBackup & { restaurar?: CopiaDisponivel }>;
  removerPasta(pasta: string): SituacaoBackup;
  listar(): Promise<CopiaDisponivel[]>;
  procurar(): Promise<ListaDeCopias>;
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
  /** null = o Windows não disse onde fica Documentos (a pasta aponta para um disco que não está mais lá). */
  pastaLocal: string | null;
  /** Usada quando a pastaLocal não aceita gravação. */
  pastaReserva: string;
  arquivoEstado: string;
  migracoes: readonly Migracao[];
  agora: () => string;
  registrarErro: (onde: string, erro: unknown) => void;
  aoMudar?: (situacao: SituacaoBackup) => void;
  /** Falso = a data do computador é suspeita, e apagar cópia antiga por ela perderia o histórico. */
  dataConfiavel: () => boolean;
  aoTrocarDados?: () => void;
  outrosLugares?: (pasta: string) => string[];
}): ServicoBackup {
  const pastaReserva = resolve(dep.pastaReserva);
  const pastaLocal = dep.pastaLocal === null ? pastaReserva : resolve(dep.pastaLocal);
  const pastasLocais = pastaLocal === pastaReserva ? [pastaLocal] : [pastaLocal, pastaReserva];
  const outrosLugares = dep.outrosLugares ?? emOutrasLetras;
  /** Banco e contador de gravações dele na última cópia. */
  let copiado: { banco: Banco; gravacoes: number } | null = null;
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
    renomearSync(temporario, dep.arquivoEstado);
  }

  /** Escolha da pessoa: se não der para gravar, ela precisa saber que não valeu. */
  function gravarPastas(mudanca: Partial<Estado>): void {
    escreverEstado({ ...estado, ...mudanca });
    gravarEstado(mudanca);
  }

  /** A cópia deste computador está saindo na reserva, porque a pasta normal falhou ou não existe. */
  const usandoReserva = () =>
    dep.pastaLocal === null || (pastaLocal !== pastaReserva && estado.ultimosResultados.some((r) => r.pasta === pastaReserva && r.ok));

  const localFalhou = () => !usandoReserva() && estado.ultimosResultados.some((r) => r.pasta === pastaLocal && !r.ok);

  function situacao(): SituacaoBackup {
    const reserva = usandoReserva();
    const falhas = estado.ultimosResultados.filter((r) => !r.ok && !(reserva && r.pasta === pastaLocal));
    const base = {
      ultimoSucessoEm: estado.ultimoSucessoEm,
      pastaLocal,
      pastasExtras: estado.pastasExtras,
      ultimosResultados: estado.ultimosResultados,
      ...(reserva && pastaLocal !== pastaReserva ? { pastaReserva } : {}),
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
    if (reserva) {
      const motivo = dep.pastaLocal === null ? 'O Windows não encontrou a pasta Documentos.' : `A pasta "${pastaLocal}" não aceitou a cópia de segurança. O "Acesso controlado a pastas" do Windows pode estar bloqueando o programa.`;
      const saida =
        estado.pastasExtras.length === 0
          ? 'Escolha também um pendrive ou a pasta do Google Drive.'
          : 'A cópia no pendrive ou na outra pasta escolhida continua.';
      return {
        ...base,
        nivel: 'atencao',
        mensagem: `${motivo} As cópias deste computador estão indo para "${pastaReserva}". ${saida}`,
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
  async function gerarEm(pasta: string, banco: Banco, tipo: TipoBackup): Promise<string> {
    await mkdir(pasta, { recursive: true });
    const destino = join(pasta, nomeDaCopia(dep.agora(), tipo));
    const parcial = `${destino}.parcial`;
    await apagar(parcial);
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
      await renomear(parcial, destino);
    } catch (erro) {
      for (const s of ['', '-wal', '-shm', '-journal']) await apagar(parcial + s).catch(() => undefined);
      throw erro;
    }
    await limpar(pasta, basename(destino));
    return destino;
  }

  /** Faz na pasta normal; se ela não aceitar, na reserva. Dados danificados falhariam igual nas duas. */
  async function comReserva<T>(fazer: (pasta: string) => T | Promise<T>): Promise<{ valor: T; falha: ResultadoPasta | null }> {
    try {
      return { valor: await fazer(pastaLocal), falha: null };
    } catch (erro) {
      if (pastaLocal === pastaReserva || saoDadosDanificados(erro)) throw erro;
      dep.registrarErro(`cópia em ${pastaLocal}`, erro);
      return { valor: await fazer(pastaReserva), falha: { pasta: pastaLocal, ok: false, mensagem: traduzirErro(erro).mensagem } };
    }
  }

  const gerarLocal = (banco: Banco, tipo: TipoBackup) => comReserva((pasta) => gerarEm(pasta, banco, tipo));

  async function limpar(pasta: string, recente: string): Promise<void> {
    try {
      const nomes = await readdir(pasta);
      // A fila faz uma cópia de cada vez, e a desta pasta já terminou: o que está pela metade é de antes.
      const sair = nomes.filter(ehSobra);
      if (dep.dataConfiavel()) sair.push(...copiasParaApagar(nomes, dep.agora().slice(0, 10), recente));
      for (const nome of sair) await apagar(join(pasta, nome));
    } catch (erro) {
      dep.registrarErro(`limpar cópias antigas em ${pasta}`, erro);
    }
  }

  async function lerMarca(pasta: string): Promise<string | null> {
    const texto = await readFile(join(pasta, ARQUIVO_MARCA), 'utf8').catch(() => '');
    return /^Código: (\S+)$/m.exec(texto)?.[1] ?? null;
  }

  async function marcar(pasta: string): Promise<void> {
    const id = estado.id || randomUUID();
    await writeFile(
      join(pasta, ARQUIVO_MARCA),
      `O programa Estoque da Loja guarda cópias de segurança aqui. Não apague este arquivo.\r\nCódigo: ${id}\n`,
    );
    gravarEstado({ id, marcadas: [...new Set([...estado.marcadas, pasta])] });
  }

  /**
   * Onde está hoje a pasta escolhida. O pendrive pode ter mudado de letra, e outro pode ter ocupado a letra dele: por isso
   * vale a marca, não o caminho. Se não achar, lança a frase para a tela.
   */
  async function localizar(pasta: string): Promise<string> {
    let falha: unknown = null; // leitor de cartão vazio ocupando a letra, por exemplo
    const existe = await stat(pasta).then((s) => s.isDirectory(), (erro: unknown) => {
      if ((erro as { code?: string }).code !== 'ENOENT') falha = erro;
      return false;
    });
    if (existe && !estado.marcadas.includes(pasta)) return pasta;
    const marca = existe ? await lerMarca(pasta) : null;
    if (marca === estado.id) return pasta;
    for (const outra of estado.marcadas.includes(pasta) ? outrosLugares(pasta) : []) {
      if (!estado.pastasExtras.includes(outra) && (await lerMarca(outra)) === estado.id) {
        const trocar = (p: string) => (p === pasta ? outra : p);
        gravarEstado({
          pastasExtras: estado.pastasExtras.map(trocar),
          marcadas: estado.marcadas.map(trocar),
          ultimosResultados: estado.ultimosResultados.map((r) => ({ ...r, pasta: trocar(r.pasta) })),
        });
        return outra;
      }
    }
    if (falha !== null) throw falha;
    // Só a marca foi apagada: as cópias continuam ali.
    if (existe && marca === null && (await readdir(pasta)).some((n) => lerNomeDaCopia(n) !== null)) return pasta;
    throw new ErroNegocio(existe ? OUTRO_NO_LUGAR : NAO_ACHEI, 'disco');
  }

  async function enviarExtra(escolhida: string, arquivo: string): Promise<ResultadoPasta> {
    let pasta: string;
    try {
      pasta = await localizar(escolhida);
    } catch (erro) {
      dep.registrarErro(`cópia em ${escolhida}`, erro);
      return { pasta: escolhida, ok: false, mensagem: traduzirErro(erro).mensagem };
    }
    const resultado = await enviarPara(pasta, arquivo);
    if (resultado.ok && (estado.id === '' || (await lerMarca(pasta)) !== estado.id)) {
      // Sem a marca a cópia vale do mesmo jeito; só não dá para achar a pasta em outra letra.
      await marcar(pasta).catch((erro: unknown) => {
        dep.registrarErro(`marcar a pasta ${pasta}`, erro);
      });
    }
    return resultado;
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
      await renomear(parcial, destino);
      await limpar(pasta, basename(arquivo));
      return { pasta, ok: true, mensagem: null };
    } catch (erro) {
      dep.registrarErro(`cópia em ${pasta}`, erro);
      await apagar(parcial).catch(() => undefined);
      return { pasta, ok: false, mensagem: traduzirErro(erro).mensagem };
    }
  }

  async function copiar(tipo: TipoBackup): Promise<SituacaoBackup> {
    let arquivo: string;
    let falha: ResultadoPasta | null;
    try {
      const banco = dep.gerente().atual();
      const antes = { banco, gravacoes: contarGravacoes(banco) }; // o que entrar durante a cópia fica para a próxima
      ({ valor: arquivo, falha } = await gerarLocal(banco, tipo));
      copiado = antes;
    } catch (erro) {
      dep.registrarErro('cópia de segurança local', erro);
      const { mensagem } = traduzirErro(erro);
      const dadosDanificados = saoDadosDanificados(erro);
      gravarEstado({ ultimosResultados: [{ pasta: pastaLocal, ok: false, mensagem }], dadosDanificados });
      if (dadosDanificados) throw new ErroDadosDanificados();
      throw new ErroNegocio(`A cópia de segurança falhou: ${mensagem}`, 'disco');
    }
    const resultados: ResultadoPasta[] = [
      ...(falha ? [falha] : []),
      { pasta: falha ? pastaReserva : pastaLocal, ok: true, mensagem: null },
    ];
    for (const pasta of estado.pastasExtras) resultados.push(await enviarExtra(pasta, arquivo));
    gravarEstado({ ultimoSucessoEm: dep.agora(), ultimoArquivo: arquivo, ultimosResultados: resultados, dadosDanificados: false });
    return situacao();
  }

  async function reenviarFalhas(): Promise<void> {
    const arquivo = estado.ultimoArquivo;
    // A pasta deste computador que falhou é tentada na próxima cópia, junto com a reserva.
    const falhou = (r: ResultadoPasta) => !r.ok && r.pasta !== pastaLocal;
    if (!arquivo || !estado.ultimosResultados.some(falhou)) return;
    const resultados: ResultadoPasta[] = [];
    for (const r of estado.ultimosResultados) resultados.push(falhou(r) ? await enviarExtra(r.pasta, arquivo) : r);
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
    await guardarComoEsta(gerente);
  }

  const guardarComoEsta = (gerente: GerenteBanco) =>
    comReserva((pasta) => {
      guardarDanificado(gerente.caminho, pasta, dep.agora().replace(' ', '_').replace(/:/g, ''));
    });

  async function procurar(pastas = [...pastasLocais, ...estado.pastasExtras]): Promise<ListaDeCopias> {
    const copias: CopiaDisponivel[] = [];
    const ilegiveis: string[] = [];
    for (const pasta of pastas) {
      const nomes = await readdir(pasta).catch(() => [] as string[]); // pendrive desconectado: só não aparece
      for (const nome of nomes) {
        const lido = lerNomeDaCopia(nome);
        if (!lido) continue;
        const caminho = join(pasta, nome);
        try {
          copias.push({ caminho, pasta, ...lido, tamanhoBytes: (await stat(caminho)).size });
        } catch (erro) {
          dep.registrarErro(`ler a cópia ${caminho}`, erro);
          ilegiveis.push(caminho);
        }
      }
    }
    return { copias: copias.sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1)), ilegiveis };
  }

  const listar = async () => (await procurar()).copias;

  /** Na loja ainda vazia: a cópia mais nova da pasta que tem alguma coisa dentro. */
  async function copiaComDados(pasta: string): Promise<CopiaDisponivel | undefined> {
    return (await procurar([pasta])).copias.find((c) => {
      try {
        const copia = abrirBanco(c.caminho, { somenteLeitura: true });
        try {
          return !lojaVazia(copia);
        } finally {
          copia.fechar();
        }
      } catch (erro) {
        dep.registrarErro(`ler a cópia ${c.caminho}`, erro);
        return false;
      }
    });
  }

  function temGravacaoNova(): boolean {
    if (dep.gerente().problema() !== null) return false;
    const banco = dep.gerente().atual();
    return copiado?.banco !== banco || copiado.gravacoes !== contarGravacoes(banco);
  }

  /** copiar() já registrou a falha, e o aviso aparece pela situação. */
  async function copiarSemLancar(): Promise<void> {
    await copiar('diario').catch(() => undefined);
  }

  async function restaurar(arquivo: string): Promise<void> {
    const gerente = dep.gerente();
    const temporario = `${gerente.caminho}.restaurar`;
    const limparTemporario = () => {
      for (const s of ['', '-wal', '-shm', '-journal']) apagarSync(temporario + s);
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
      manutencao = false;
      try {
        limparTemporario();
      } catch (erro) {
        dep.registrarErro('apagar a sobra da restauração', erro); // a próxima restauração apaga
      }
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
        const feitaHoje = estado.ultimoSucessoEm?.slice(0, 10) === dep.agora().slice(0, 10);
        if (localFalhou() || !feitaHoje) await copiarSemLancar();
        else await reenviarFalhas();
      }),
    verificarDuranteODia: (parado) =>
      emFila(async () => {
        // Se a última falhou, quem tenta de novo é verificarDiaria, com mais espaço entre as vezes.
        if (estado.ultimoSucessoEm === null || localFalhou() || !temGravacaoNova()) return;
        const horas = (lerData(dep.agora()).getTime() - lerData(estado.ultimoSucessoEm).getTime()) / 3_600_000;
        if (horas >= (parado ? HORAS_ENTRE_COPIAS : HORAS_ESPERANDO_PARAR)) await copiarSemLancar();
      }),
    copiarSeMudou: () =>
      emFila(async () => {
        if (temGravacaoNova()) await copiarSemLancar();
      }),
    temGravacaoNova,
    adicionarPasta: (escolhida, mesmoVazia = false) =>
      emFila(async () => {
        const pasta = resolve(escolhida);
        const repetida = estado.pastasExtras.includes(pasta);
        // Pendrive novo na letra do antigo: escolher de novo é o jeito de dizer que agora é este.
        const outroNoLugar = repetida && estado.marcadas.includes(pasta) && (await lerMarca(pasta)) !== estado.id;
        if (pastasLocais.includes(pasta) || (repetida && !outroNoLugar)) {
          throw new ErroNegocio('Esta pasta já recebe as cópias.', 'conflito');
        }
        if (!mesmoVazia && lojaVazia(dep.gerente().atual())) {
          const restauravel = await copiaComDados(pasta);
          if (restauravel) return { ...situacao(), restaurar: restauravel };
        }
        gravarPastas({
          pastasExtras: repetida ? estado.pastasExtras : [...estado.pastasExtras, pasta],
          marcadas: estado.marcadas.filter((p) => p !== pasta),
        });
        return copiar('manual');
      }),
    removerPasta: (pasta) => {
      gravarPastas({
        pastasExtras: estado.pastasExtras.filter((p) => p !== pasta),
        marcadas: estado.marcadas.filter((p) => p !== pasta),
        ultimosResultados: estado.ultimosResultados.filter((r) => r.pasta !== pasta),
      });
      return situacao();
    },
    listar,
    procurar: () => procurar(),
    jaFoiUsado: async () => existsSync(dep.arquivoEstado) || (await listar()).length > 0,
    podeComecarDoZero: () => dep.gerente().dadosAusentes(),
    comecarDoZero: () =>
      emFila(async () => {
        const gerente = dep.gerente();
        if (gerente.dadosAusentes()) await guardarComoEsta(gerente);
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

const saoDadosDanificados = (erro: unknown) =>
  erro instanceof ErroDadosDanificados || comoErroSqlite(erro)?.codigo.startsWith('SQLITE_CORRUPT') === true;

/** Conta também o que uma transação desfez: no máximo sai uma cópia a mais. */
const contarGravacoes = (banco: Banco) => banco.valor<number>('SELECT total_changes()');

/** Computador novo: nada que a pessoa tenha cadastrado ou lançado. */
const lojaVazia = (banco: Banco) =>
  ['produtos', 'clientes', 'vendas', 'caixas', 'contas_pagar'].every((t) => banco.um(`SELECT 1 FROM ${t} LIMIT 1`) === undefined);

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
