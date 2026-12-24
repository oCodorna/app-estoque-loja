import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, readdir, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { CopiaDisponivel, ListaDeCopias, OutraLoja, SituacaoBackup, TipoBackup } from '../../compartilhado/backup';
import { formatarMomento, lerData, somarDias } from '../../compartilhado/datas';
import { abrirBanco, comoErroSqlite, type Banco } from '../banco/driver';
import { conferirDono, guardarDanificado, type GerenteBanco } from '../banco/gerente';
import { avancoDaLoja, codigoDaLoja, contem, continuaDe, lojaVazia, ultimoLancamento, type Avanco } from '../banco/loja';
import { exigirVersaoConhecida, migracoesAplicadas, type Migracao } from '../banco/migrador';
import { apagar, apagarSync, renomear } from '../nucleo/disco';
import { ErroNegocio, traduzirErro } from '../nucleo/erros';
import { copiasDispensaveis, copiasParaApagar, copiasPorFalta, ehSobra, emOutrasLetras, copiasDoFuturo, lerNomeDaCopia, nomeDaCopia } from './arquivos';
import { escreverEstado, existeEstado, lerEstado, novoLugar, type Estado, type Lugar } from './estado';

/** Com gravação nova, faz outra cópia depois deste tempo, assim que o programa ficar parado um instante. */
const HORAS_ENTRE_COPIAS = 3;
/** Balcão que não para: a partir daqui a cópia sai mesmo assim. */
const HORAS_ESPERANDO_PARAR = 5;
/** Gravado em cada pendrive ou pasta escolhida, para reconhecer o lugar quando o Windows muda a letra dele. */
const ARQUIVO_MARCA = 'estoque-da-loja.txt';

/** Depois de cada cópia deve sobrar lugar para mais estas, ou 10% do disco (no máximo 5 GB), o que for maior. */
const COPIAS_DE_FOLGA = 3;
const FOLGA_MAXIMA_POR_DISCO = 5 * 1024 ** 3;
/** Acerto de hora e horário de verão ficam abaixo disto. */
const ADIANTADA_MS = 2 * 60 * 60 * 1000;

const NAO_ACHEI =
  'Não achei o lugar escolhido. Se for um pendrive, confira se está conectado. Se estiver, clique em "Adicionar pendrive ou pasta" e escolha-o de novo.';
const OUTRO_NO_LUGAR =
  'O pendrive ou a pasta que está aí não é o que você escolheu. Conecte o de sempre ou, para usar este, clique em "Adicionar pendrive ou pasta" e escolha-o.';
const SEM_ESPACO =
  'Não há espaço livre nesse lugar. Apague arquivos seus que não usa, mas não os que começam com "estoque-": eles são as cópias.';
const PEQUENO = 'Este pendrive ficou pequeno para os dados da loja. Use um maior.';
const LISTA_PERDIDA =
  'O programa perdeu a lista dos pendrives e pastas que recebem as cópias. Clique em "Adicionar pendrive ou pasta" e escolha de novo.';
const NAO_TERMINOU = 'A cópia não terminou antes de o programa fechar.';
const DADOS_DANIFICADOS = 'Os dados deste computador estão danificados. Restaure a última cópia de segurança.';

export interface ServicoBackup {
  situacao(): SituacaoBackup;
  /** Faz a cópia agora, neste computador e nas pastas extras. Só lança se ela não ficou em lugar nenhum. */
  copiar(tipo: TipoBackup): Promise<SituacaoBackup>;
  /** Faz a cópia do dia, se ainda não houve, e tenta de novo as pastas que falharam. Não lança. */
  verificarDiaria(): Promise<void>;
  /** Mais uma cópia no meio do dia, se já passou tempo e há gravação nova. parado = ninguém está usando a tela. Não lança. */
  verificarDuranteODia(parado: boolean): Promise<void>;
  /** Cópia logo depois de fechar o caixa. Não lança. */
  copiarSeMudou(): Promise<void>;
  /** Ao fechar o programa: copia o que há de novo, ou só manda a última cópia para quem ainda não a tem. */
  concluir(): Promise<SituacaoBackup>;
  /** Fechar agora deixaria alguma pasta sem a cópia mais nova: há gravação nova, cópia em andamento ou pasta devendo. */
  copiaPendente(): boolean;
  /** Espera a cópia ou restauração em andamento e as que estão na fila. */
  esperarFila(): Promise<void>;
  /** O programa vai fechar no meio da cópia: quem não a recebeu fica com o aviso para a próxima abertura. */
  anotarInacabada(): void;
  /** Cópia só local, antes de atualizar o banco. */
  copiarAntesDeAtualizar(banco: Banco): Promise<void>;
  /**
   * Pasta com cópias desta loja, ou sem cópias, entra direto. Se as cópias são de outra, não adiciona nem copia: devolve
   * `outraLoja` para a tela perguntar. assimMesmo = a pessoa já viu a pergunta e quer usar a pasta.
   */
  adicionarPasta(pasta: string, assimMesmo?: boolean): Promise<SituacaoBackup & { outraLoja?: OutraLoja }>;
  /** id = o do lugar, em `situacao().lugares`. */
  removerPasta(id: string): SituacaoBackup;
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
  /** Falso também nos primeiros dias depois de a data pular: a limpeza de rotina espera. */
  podeLimpar: () => boolean;
  aoTrocarDados?: () => void;
  outrosLugares?: (pasta: string) => string[];
  /** Bytes livres e totais do disco da pasta. */
  espaco?: (pasta: string) => Promise<{ livre: number; total: number }>;
}): ServicoBackup {
  const pastaReserva = resolve(dep.pastaReserva);
  const pastaNormal = dep.pastaLocal === null || resolve(dep.pastaLocal) === pastaReserva ? null : resolve(dep.pastaLocal);
  const pastaLocal = pastaNormal ?? pastaReserva;
  const pastasLocais = pastaNormal === null ? [pastaReserva] : [pastaNormal, pastaReserva];
  const outrosLugares = dep.outrosLugares ?? emOutrasLetras;
  const espaco =
    dep.espaco ??
    (async (pasta: string) => {
      const d = await statfs(pasta);
      return { livre: d.bavail * d.bsize, total: d.blocks * d.bsize };
    });
  /** Banco e contador de gravações dele na última cópia. */
  let copiado: { banco: Banco; gravacoes: number } | null = null;
  /** Hora da última tentativa, tenha dado certo ou não. É a mesma para todos os lugares da mesma cópia. */
  let tentouEm: string | null = null;
  /** Hora da última tentativa de guardar o que há de novo. Completar um lugar que ficou devendo não conta. */
  let tentouNovaEm: string | null = null;
  let naFila = 0;
  let estado = lerEstado(dep.arquivoEstado, pastaNormal, pastaReserva, dep.registrarErro);
  let manutencao = false;
  let fila: Promise<unknown> = Promise.resolve();

  /** Uma cópia ou restauração de cada vez. */
  function emFila<T>(fn: () => Promise<T>): Promise<T> {
    naFila += 1;
    const vez = fila.then(fn, fn).finally(() => {
      naFila -= 1;
    });
    fila = vez.catch(() => undefined);
    return vez;
  }

  /** O aviso sai mesmo se o arquivo não puder ser gravado: sem espaço no disco é justo quando ele faz falta. */
  function gravarEstado(mudanca: Partial<Estado>): void {
    estado = { ...estado, ...mudanca };
    try {
      escreverEstado(dep.arquivoEstado, estado);
    } catch (erro) {
      dep.registrarErro('gravar estado do backup', erro);
    }
    dep.aoMudar?.(situacao());
  }

  /** Escolha da pessoa: se não der para gravar, ela precisa saber que não valeu. */
  function gravarLugares(lugares: readonly Lugar[]): void {
    escreverEstado(dep.arquivoEstado, { ...estado, lugares, listaPerdida: false });
    gravarEstado({ lugares, listaPerdida: false });
  }

  /** Lugar que a pessoa tirou da lista no meio da cópia não volta. */
  function mudarLugar({ id }: Lugar, mudanca: Partial<Lugar>): void {
    gravarEstado({ lugares: estado.lugares.map((l) => (l.id === id ? { ...l, ...mudanca } : l)) });
  }
  const recebeu = (lugar: Lugar) => {
    mudarLugar(lugar, { ultimaBoa: tentouEm, falha: null, devendo: false });
  };
  const falhou = (lugar: Lugar, erro: unknown) => {
    dep.registrarErro(`cópia em ${lugar.atual}`, erro);
    mudarLugar(lugar, { falha: semEspaco(erro) ? SEM_ESPACO : traduzirErro(erro).mensagem, devendo: true });
  };

  const doTipo = (tipo: Lugar['tipo']) => estado.lugares.filter((l) => l.tipo === tipo);
  const extras = () => doTipo('extra');

  /** A cópia deste computador está saindo na reserva, porque a pasta normal falhou ou não existe. */
  function usandoReserva(): boolean {
    const [normal] = doTipo('normal');
    const [reserva] = doTipo('reserva');
    if (!reserva || reserva.falha !== null) return false;
    return normal === undefined || (normal.falha !== null && reserva.ultimaBoa !== null && !reserva.devendo);
  }

  /** Nenhuma pasta deste computador tem a cópia mais nova. */
  const localDevendo = () =>
    pastaNormal === null ? doTipo('reserva').some((l) => l.devendo) : !usandoReserva() && doTipo('normal').some((l) => l.devendo);

  function situacao(): SituacaoBackup {
    const reserva = usandoReserva();
    const locais = estado.lugares.filter((l) => l.tipo !== 'extra');
    const falhaLocal = reserva ? undefined : locais.find((l) => l.falha !== null);
    const falhaExtra = extras().find((l) => l.falha !== null);
    const base = {
      ultimoSucessoEm: estado.ultimoSucessoEm,
      pastaLocal,
      pastasExtras: extras().map((l) => l.atual),
      lugares: estado.lugares.map((l) => ({
        id: l.id, pasta: l.atual, extra: l.tipo === 'extra', ok: l.falha !== null ? false : l.ultimaBoa !== null ? true : null, mensagem: l.falha,
        ...(l.atual === l.escolhida ? {} : { antes: l.escolhida }),
      })),
      ...(reserva && pastaNormal !== null ? { pastaReserva } : {}),
    };
    if (estado.dadosDanificados) return { ...base, nivel: 'erro', mensagem: DADOS_DANIFICADOS };
    if (falhaLocal) {
      const foiFora = extras().some((l) => !l.devendo) ? ' A cópia no pendrive ou na outra pasta escolhida foi feita.' : '';
      return { ...base, nivel: 'erro', mensagem: `A cópia de segurança falhou neste computador, em "${falhaLocal.atual}": ${falhaLocal.falha}${foiFora}` };
    }
    if (falhaExtra) {
      return { ...base, nivel: 'erro', mensagem: `A cópia de segurança falhou em "${falhaExtra.atual}": ${falhaExtra.falha}` };
    }
    if (estado.ultimoSucessoEm && estado.ultimoSucessoEm.slice(0, 10) < somarDias(dep.agora().slice(0, 10), -2)) {
      return {
        ...base,
        nivel: 'erro',
        mensagem: `A última cópia de segurança é de ${formatarMomento(estado.ultimoSucessoEm)}. Faça uma cópia agora.`,
      };
    }
    if (reserva) {
      const motivo = pastaNormal === null ? 'O Windows não encontrou a pasta Documentos.' : `A pasta "${pastaLocal}" não aceitou a cópia de segurança. O "Acesso controlado a pastas" do Windows pode estar bloqueando o programa.`;
      const saida =
        extras().length === 0
          ? 'Escolha também um pendrive ou a pasta do Google Drive.'
          : 'A cópia no pendrive ou na outra pasta escolhida continua.';
      return {
        ...base,
        nivel: 'atencao',
        mensagem: `${motivo} As cópias deste computador estão indo para "${pastaReserva}". ${saida}`,
      };
    }
    if (extras().length === 0) {
      if (estado.listaPerdida) return { ...base, nivel: 'erro', mensagem: LISTA_PERDIDA };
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
    if (pastasLocais.includes(pasta)) await mkdir(pasta, { recursive: true });
    return comEspaco(pasta, dep.gerente().caminho, () => gerar(pasta, banco, tipo));
  }

  async function gerar(pasta: string, banco: Banco, tipo: TipoBackup): Promise<string> {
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
  async function comReserva<T>(fazer: (pasta: string) => T | Promise<T>): Promise<T> {
    try {
      return await fazer(pastaLocal);
    } catch (erro) {
      if (pastaNormal === null || saoDadosDanificados(erro)) throw erro;
      dep.registrarErro(`cópia em ${pastaLocal}`, erro);
      return fazer(pastaReserva);
    }
  }

  const gerarLocal = (banco: Banco, tipo: TipoBackup) => comReserva((pasta) => gerarEm(pasta, banco, tipo));

  /** Cada arquivo por si: um que não se deixa apagar não pode impedir os outros. Devolve quantos saíram. */
  async function apagarCopias(pasta: string, nomes: readonly string[]): Promise<number> {
    let sairam = 0;
    for (const nome of nomes) {
      try {
        await apagar(join(pasta, nome));
        sairam += 1;
      } catch (erro) {
        dep.registrarErro(`apagar ${join(pasta, nome)}`, erro);
      }
    }
    return sairam;
  }

  const lerPasta = (pasta: string) => readdir(pasta).catch(() => [] as string[]);

  /**
   * Prepara a pasta e copia. A fila faz uma cópia de cada vez: o que está pela metade é de antes e sai primeiro. Se faltar
   * espaço, saem as cópias que fazem menos falta, uma a uma, até a nova caber.
   */
  async function comEspaco<T>(pasta: string, original: string, fazer: () => Promise<T>): Promise<T> {
    await apagarCopias(pasta, (await lerPasta(pasta)).filter(ehSobra));
    const livre = () => espaco(pasta).then((e) => e.livre, () => 0);
    let saem: string[] | null = null;
    for (;;) {
      try {
        return await fazer();
      } catch (erro) {
        if (!semEspaco(erro) || !dep.dataConfiavel()) throw erro;
        saem ??= copiasPorFalta(await lerPasta(pasta), dep.agora());
        // Tentar de novo custa escrever tudo outra vez: enquanto o Windows disser que ainda não cabe, tira mais uma.
        const precisa = (await stat(original)).size;
        let coube = false;
        while (!coube && saem.length > 0) {
          const antes = await livre();
          if ((await apagarCopias(pasta, saem.splice(0, 1))) === 0) continue;
          const depois = await livre();
          coube = depois >= precisa || depois <= antes; // não mudou: esse disco não sabe dizer, só tentando
        }
        if (coube) continue;
        if (pastasLocais.includes(pasta)) throw erro;
        throw new ErroNegocio(PEQUENO, 'disco');
      }
    }
  }

  /** Os dados abertos têm tudo que está na cópia. Se não têm, ela pode ser a última de outro computador, e o errado é o relógio daqui. */
  function jaTemos(caminho: string): boolean {
    try {
      const copia = abrirBanco(caminho, { somenteLeitura: true });
      try {
        return contem(dep.gerente().atual(), avancoDaLoja(copia));
      } finally {
        copia.fechar();
      }
    } catch {
      return false; // na dúvida, não limpa
    }
  }

  /** Tira as vencidas e, se o disco ficou apertado, as dispensáveis, uma a uma, até sobrar folga. */
  async function limpar(pasta: string, recente: string): Promise<void> {
    if (!dep.podeLimpar()) return;
    try {
      if (!copiasDoFuturo(await readdir(pasta), dep.agora()).every((nome) => jaTemos(join(pasta, nome)))) return;
      await apagarCopias(pasta, copiasParaApagar(await readdir(pasta), dep.agora().slice(0, 10), recente));
      const tamanho = (await stat(join(pasta, recente))).size;
      for (const nome of copiasDispensaveis(await readdir(pasta), dep.agora(), recente)) {
        const { livre, total } = await espaco(pasta);
        if (livre >= Math.max(COPIAS_DE_FOLGA * tamanho, Math.min(total / 10, FOLGA_MAXIMA_POR_DISCO))) break;
        await apagarCopias(pasta, [nome]);
      }
    } catch (erro) {
      dep.registrarErro(`limpar cópias antigas em ${pasta}`, erro);
    }
  }

  /** loja = de quem são as cópias; lugar = qual dos pendrives ou pastas desta lista. null = não tem. */
  function lerMarca(pasta: string): { loja: string | null; lugar: string | null } {
    let texto = '';
    try {
      texto = readFileSync(join(pasta, ARQUIVO_MARCA), 'utf8');
    } catch {
      // sem pasta ou sem marca
    }
    return { loja: /^Código: (\S+)$/m.exec(texto)?.[1] ?? null, lugar: /^Lugar: (\S+)$/m.exec(texto)?.[1] ?? null };
  }

  /** Sem a marca a cópia vale do mesmo jeito; só não dá para achar a pasta em outra letra. */
  async function marcar({ id }: Lugar, pasta: string): Promise<void> {
    const lugar = extras().find((l) => l.id === id);
    if (!lugar) return; // saiu da lista no meio da cópia
    const codigo = codigoDaLoja(dep.gerente().atual());
    const marca = lerMarca(pasta);
    if (lugar.marca === codigo && marca.loja === codigo && marca.lugar === id) return;
    try {
      await writeFile(
        join(pasta, ARQUIVO_MARCA),
        `O programa Estoque da Loja guarda cópias de segurança aqui. Não apague este arquivo.\r\nCódigo: ${codigo}\nLugar: ${id}\n`,
      );
      mudarLugar(lugar, { marca: codigo });
    } catch (erro) {
      dep.registrarErro(`marcar a pasta ${pasta}`, erro);
    }
  }

  /**
   * Onde está hoje a pasta escolhida. O pendrive pode ter mudado de letra, e outro pode ter ocupado a letra dele: por isso
   * vale a marca, não o caminho. O caminho escolhido vem primeiro: se havia um clone em outra letra, volta ao original
   * assim que ele reaparece. Se não achar em letra nenhuma, serve o que está no caminho escolhido, se for desta loja e não
   * for outro da lista: são dois pendrives que se revezam. Se nem isso, lança a frase para a tela.
   */
  async function localizar(lugar: Lugar): Promise<string> {
    const { escolhida, marca, id } = lugar;
    let falha: unknown = null; // leitor de cartão vazio ocupando a letra, por exemplo
    const existe = await stat(escolhida).then((s) => s.isDirectory(), (erro: unknown) => {
      if ((erro as { code?: string }).code !== 'ENOENT') falha = erro;
      return false;
    });
    if (marca === null && existe) return escolhida;
    for (const pasta of new Set([escolhida, lugar.atual, ...outrosLugares(escolhida)])) {
      if (lerMarca(pasta).lugar === id) return pasta;
    }
    if (falha !== null) throw falha;
    const aqui = lerMarca(escolhida);
    if (existe && aqui.loja === marca && !extras().some((l) => l.id === aqui.lugar)) return escolhida;
    // Só a marca foi apagada: as cópias continuam ali.
    if (existe && aqui.loja === null && (await readdir(escolhida)).some((n) => lerNomeDaCopia(n) !== null)) return escolhida;
    throw new ErroNegocio(existe ? OUTRO_NO_LUGAR : NAO_ACHEI, 'disco');
  }

  /** Não cria a pasta: se o pendrive não está conectado, tem que falhar e avisar, não gravar em outro lugar. */
  async function enviarPara(pasta: string, arquivo: string): Promise<string> {
    const destino = join(pasta, basename(arquivo));
    const parcial = `${destino}.parcial`;
    if (!(await stat(pasta)).isDirectory()) throw new ErroNegocio('Não é uma pasta.', 'disco');
    await comEspaco(pasta, arquivo, async () => {
      try {
        await copyFile(arquivo, parcial);
        if ((await resumo(parcial)) !== (await resumo(arquivo))) {
          throw new ErroNegocio('A cópia ficou diferente do original. O pendrive pode estar com defeito.', 'disco');
        }
        await renomear(parcial, destino);
      } catch (erro) {
        await apagar(parcial).catch(() => undefined);
        throw erro;
      }
    });
    await limpar(pasta, basename(arquivo));
    return destino;
  }

  /** null = nem a pasta normal nem a reserva aceitaram. Só lança com os dados danificados. */
  async function copiarNesteComputador(banco: Banco, tipo: TipoBackup): Promise<string | null> {
    for (const lugar of estado.lugares.filter((l) => l.tipo !== 'extra')) {
      try {
        const arquivo = await gerarEm(lugar.atual, banco, tipo);
        recebeu(lugar);
        if (lugar.tipo === 'normal') for (const r of doTipo('reserva')) mudarLugar(r, { falha: null, devendo: false });
        return arquivo;
      } catch (erro) {
        falhou(lugar, erro);
        if (!saoDadosDanificados(erro)) continue;
        gravarEstado({ dadosDanificados: true });
        throw new ErroDadosDanificados();
      }
    }
    return null;
  }

  /** Manda o arquivo para a pasta extra ou, se o computador não guardou nenhum, gera a cópia direto nela. */
  async function copiarNaExtra(lugar: Lugar, arquivo: string | null, banco: Banco, tipo: TipoBackup): Promise<string | null> {
    try {
      const pasta = await localizar(lugar);
      if (pasta !== lugar.atual) mudarLugar(lugar, { atual: pasta });
      const feita = arquivo === null ? await gerarEm(pasta, banco, tipo) : await enviarPara(pasta, arquivo);
      await marcar(lugar, pasta);
      recebeu(lugar);
      return feita;
    } catch (erro) {
      falhou(lugar, erro);
      return null;
    }
  }

  /** soDevendo = nada de novo para guardar: só completa os lugares que não receberam a última. */
  async function copiar(tipo: TipoBackup, soDevendo = false): Promise<SituacaoBackup> {
    const banco = dep.gerente().atual();
    const antes = { banco, gravacoes: contarGravacoes(banco) }; // o que entrar durante a cópia fica para a próxima
    tentouEm = dep.agora();
    if (!soDevendo) tentouNovaEm = tentouEm;
    let arquivo: string | null;
    let nova = false;
    if (soDevendo && !localDevendo()) {
      arquivo = estado.ultimoArquivo !== null && existsSync(estado.ultimoArquivo) ? estado.ultimoArquivo : null;
    } else {
      // Anotado antes de começar: se o computador desligar no meio, a próxima abertura sabe quem ficou sem.
      if (!soDevendo) gravarEstado({ lugares: estado.lugares.map((l) => (l.tipo === 'reserva' && pastaNormal !== null ? l : { ...l, devendo: true })) });
      arquivo = await copiarNesteComputador(banco, tipo);
      nova = arquivo !== null;
      if (soDevendo && nova) {
        // O computador voltou a aceitar, e esta tem mais do que as que foram para os outros lugares: vale como cópia completa.
        soDevendo = false;
        tentouNovaEm = tentouEm;
        gravarEstado({ lugares: estado.lugares.map((l) => (l.tipo === 'extra' ? { ...l, devendo: true } : l)) });
      }
      if (nova) gravarEstado({ ultimoSucessoEm: tentouEm, ultimoArquivo: arquivo, dadosDanificados: false });
    }
    for (const lugar of extras().filter((l) => l.devendo)) {
      // Pode ter saído da lista enquanto a anterior era copiada.
      if (!extras().some((l) => l.id === lugar.id)) continue;
      const feita = await copiarNaExtra(lugar, arquivo, banco, tipo);
      if (arquivo === null && feita !== null) {
        arquivo = feita;
        nova = true;
      }
    }
    if (nova) {
      if (!soDevendo) copiado = antes;
      gravarEstado({ ultimoSucessoEm: tentouEm, ultimoArquivo: arquivo, dadosDanificados: false });
    } else if (!soDevendo) {
      throw new ErroNegocio(situacao().mensagem ?? 'A cópia de segurança falhou.', 'disco');
    }
    return situacao();
  }

  const alguemDevendo = () => localDevendo() || extras().some((l) => l.devendo);

  /** O pendrive ligado agora pode não ser o que recebeu a última cópia: dois que se revezam na mesma letra, por exemplo. */
  const semAUltima = (pasta: string) =>
    estado.ultimoArquivo !== null && existsSync(pasta) && !existsSync(join(pasta, basename(estado.ultimoArquivo)));

  async function conferirExtras(): Promise<void> {
    for (const lugar of extras().filter((l) => !l.devendo)) {
      const pasta = await localizar(lugar).catch(() => null); // fora do computador, já com a cópia: nada a fazer
      if (pasta !== null && semAUltima(pasta)) mudarLugar(lugar, { devendo: true });
    }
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

  async function procurar(pastas = [...pastasLocais, ...extras().map((l) => l.atual)]): Promise<ListaDeCopias> {
    const copias: CopiaDisponivel[] = [];
    const ilegiveis: string[] = [];
    for (const pasta of pastas) {
      const nomes = await readdir(pasta).catch(() => [] as string[]); // pendrive desconectado: só não aparece
      for (const nome of nomes) {
        const lido = lerNomeDaCopia(nome);
        if (!lido) continue;
        const caminho = join(pasta, nome);
        try {
          copias.push({ caminho, pasta, ...lido, tamanhoBytes: (await stat(caminho)).size, ...(adiantada(lido.criadaEm) ? { dataErrada: true } : {}) });
        } catch (erro) {
          dep.registrarErro(`ler a cópia ${caminho}`, erro);
          ilegiveis.push(caminho);
        }
      }
    }
    // Data no futuro é de quando o relógio estava errado: não é a mais nova, por mais que pareça.
    const ordem = (c: CopiaDisponivel) => `${c.dataErrada ? 0 : 1}${c.criadaEm}`;
    return { copias: copias.sort((a, b) => (ordem(a) < ordem(b) ? 1 : -1)), ilegiveis };
  }

  const listar = async () => (await procurar()).copias;

  const adiantada = (momento: string) => lerData(momento).getTime() - lerData(dep.agora()).getTime() > ADIANTADA_MS;

  /**
   * A última cópia feita, entre as que têm alguma coisa dentro. Vale a de data mais nova, a não ser que outra continue
   * dela: aí a data é que estava errada quando foi feita. A data deste computador não entra na conta.
   */
  async function ultimaFeita(pasta: string): Promise<{ copia: CopiaDisponivel; loja: string; ate: string } | null> {
    const daMarca = lerMarca(pasta).loja;
    let ultima: { copia: CopiaDisponivel; loja: string; ate: string; avanco: Avanco } | null = null;
    for (const copia of (await procurar([pasta])).copias.sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1))) {
      try {
        const dentro = abrirBanco(copia.caminho, { somenteLeitura: true });
        try {
          const loja = codigoDaLoja(dentro);
          if (lojaVazia(dentro)) continue;
          // Com cópias de mais de uma loja, valem as da última que usou a pasta.
          const melhor = ultima === null || (loja === ultima.loja ? continuaDe(dentro, ultima.avanco) : loja === daMarca && ultima.loja !== daMarca);
          if (melhor) ultima = { copia, loja, ate: ultimoLancamento(dentro, copia.criadaEm), avanco: avancoDaLoja(dentro) };
        } finally {
          dentro.fechar();
        }
      } catch (erro) {
        dep.registrarErro(`ler a cópia ${copia.caminho}`, erro);
      }
    }
    return ultima;
  }

  /** null = pode usar a pasta: a última cópia feita ali é desta loja, ou não há nenhuma. */
  async function deOutraLoja(pasta: string): Promise<OutraLoja | null> {
    const banco = dep.gerente().atual();
    const codigo = codigoDaLoja(banco);
    if (lerMarca(pasta).loja === codigo) return null;
    const ultima = await ultimaFeita(pasta);
    if (ultima === null || ultima.loja === codigo) return null;
    const { copia, ate: copiaAte } = ultima;
    const dadosAte = lojaVazia(banco) ? null : ultimoLancamento(banco, dep.agora());
    return {
      copia, copiaAte, dadosAte, podeRestaurar: dadosAte === null || copiaAte > dadosAte,
      ...(copia.dataErrada ? { dataDoComputador: dep.agora() } : {}),
    };
  }

  function temGravacaoNova(): boolean {
    if (dep.gerente().problema() !== null) return false;
    const banco = dep.gerente().atual();
    return copiado?.banco !== banco || copiado.gravacoes !== contarGravacoes(banco);
  }

  /** copiar() já registrou a falha, e o aviso aparece pela situação. */
  async function copiarSemLancar(soDevendo = false): Promise<void> {
    await copiar('diario', soDevendo).catch(() => undefined);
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
      // O que deu errado neste computador com os dados antigos não vale para os novos. O pendrive que falhou continua falhando.
      gravarEstado({ dadosDanificados: false, lugares: estado.lugares.map((l) => (l.tipo === 'extra' ? l : { ...l, falha: null })) });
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
        if (!feitaHoje) return copiarSemLancar();
        await conferirExtras();
        if (alguemDevendo()) await copiarSemLancar(true);
      }),
    verificarDuranteODia: (parado) =>
      emFila(async () => {
        if (estado.ultimoSucessoEm === null || !temGravacaoNova()) return;
        // Conta da última tentativa: se ela falhou, não insiste de minuto em minuto.
        const ultima = tentouNovaEm ?? estado.ultimoSucessoEm;
        const horas = (lerData(dep.agora()).getTime() - lerData(ultima).getTime()) / 3_600_000;
        // Negativo: acertaram a hora depois dela, e não dá para saber quanto tempo passou.
        if (horas < 0 || horas >= (parado ? HORAS_ENTRE_COPIAS : HORAS_ESPERANDO_PARAR)) await copiarSemLancar();
      }),
    copiarSeMudou: () =>
      emFila(async () => {
        if (temGravacaoNova()) await copiarSemLancar();
      }),
    concluir: () =>
      emFila(async () => {
        if (temGravacaoNova()) return copiar('fechamento');
        if (dep.gerente().problema() === null) await conferirExtras();
        return alguemDevendo() ? copiar('fechamento', true) : situacao();
      }),
    copiaPendente: () =>
      naFila > 0 ||
      temGravacaoNova() ||
      (dep.gerente().problema() === null && (alguemDevendo() || extras().some((l) => semAUltima(existsSync(l.escolhida) ? l.escolhida : l.atual)))),
    esperarFila: () => emFila(async () => undefined),
    anotarInacabada: () => {
      if (!estado.lugares.some((l) => l.devendo && l.falha === null)) return;
      dep.registrarErro('fechar antes de a cópia terminar', new Error(NAO_TERMINOU));
      const lugares = estado.lugares.map((l) => (l.devendo && l.falha === null ? { ...l, falha: NAO_TERMINOU } : l));
      gravarEstado({ lugares });
    },
    adicionarPasta: (escolhida, assimMesmo = false) =>
      emFila(async () => {
        const pasta = resolve(escolhida);
        const marca = lerMarca(pasta);
        const dono = extras().find((l) => l.id === marca.lugar);
        // O mesmo pendrive em outra letra. Com o da lista ainda no lugar, este é uma pasta copiada dele, e entra como outro.
        if (dono && ![dono.escolhida, dono.atual].some((p) => p !== pasta && lerMarca(p).lugar === dono.id)) {
          gravarLugares(estado.lugares.map((l) => (l === dono ? { ...l, escolhida: pasta, atual: pasta } : l)));
          return copiar('manual');
        }
        const repetida = extras().find((l) => l.atual === pasta || l.escolhida === pasta);
        // Pendrive novo na letra do antigo: escolher de novo é o jeito de dizer que agora é este.
        const outroNoLugar = repetida !== undefined && repetida.marca !== null && marca.loja !== repetida.marca;
        if (pastasLocais.includes(pasta) || (repetida && !outroNoLugar)) {
          throw new ErroNegocio('Esta pasta já recebe as cópias.', 'conflito');
        }
        const outraLoja = assimMesmo ? null : await deOutraLoja(pasta);
        if (outraLoja) return { ...situacao(), outraLoja };
        // O antigo que está hoje em outra letra continua recebendo; o que perdeu a vez para este sai.
        const outros = estado.lugares.flatMap((l) => (l !== repetida ? [l] : l.atual === pasta ? [] : [{ ...l, escolhida: l.atual }]));
        gravarLugares([...outros, novoLugar('extra', pasta)]);
        return copiar('manual');
      }),
    removerPasta: (id) => {
      const sai = extras().find((l) => l.id === id);
      gravarLugares(estado.lugares.filter((l) => l !== sai));
      // Sem a marca, ele não passa por outro da lista se um dia aparecer na letra dele.
      try {
        if (sai && lerMarca(sai.atual).lugar === id) apagarSync(join(sai.atual, ARQUIVO_MARCA));
      } catch (erro) {
        dep.registrarErro(`tirar a marca de ${sai?.atual}`, erro);
      }
      return situacao();
    },
    listar,
    procurar: () => procurar(),
    jaFoiUsado: async () => existeEstado(dep.arquivoEstado) || (await listar()).length > 0,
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

const semEspaco = (erro: unknown) =>
  (erro as { code?: unknown } | null)?.code === 'ENOSPC' || comoErroSqlite(erro)?.codigo.startsWith('SQLITE_FULL') === true;

/** Conta também o que uma transação desfez: no máximo sai uma cópia a mais. */
const contarGravacoes = (banco: Banco) => banco.valor<number>('SELECT total_changes()');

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
