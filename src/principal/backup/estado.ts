import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { insistirSync, renomearSync } from '../nucleo/disco';
import { z } from '../nucleo/validacao';

/**
 * Tudo que se sabe de cada pasta que recebe cópia, num registro só. O aviso, a tabela da tela, o reenvio e o
 * desligamento leem daqui: nenhum guarda resultado à parte.
 */
export interface Lugar {
  /** normal = Documentos; reserva = dentro dos dados do programa; extra = pendrive ou pasta que a pessoa escolheu. */
  readonly tipo: 'normal' | 'reserva' | 'extra';
  /** Como a pessoa escolheu. Dois lugares podem ter o mesmo caminho: quem identifica é o `id`. */
  readonly escolhida: string;
  /** Onde está agora: o Windows pode ter mudado a letra do pendrive. */
  readonly atual: string;
  readonly ultimaBoa: string | null;
  /** Por que a última tentativa falhou, em português. null = não falhou. */
  readonly falha: string | null;
  /** Ainda não recebeu a cópia mais nova. */
  readonly devendo: boolean;
  /** Código no arquivo de identificação que está lá. null = ainda não tem. */
  readonly marca: string | null;
  /** Identifica o lugar aqui, na tela e no arquivo de identificação que está lá. Não muda, nem quando a letra muda. */
  readonly id: string;
}

/**
 * Fica num arquivo ao lado do banco, não dentro dele: restaurar uma cópia antiga não pode trocar as pastas
 * escolhidas neste computador nem apagar o aviso de falha.
 */
export interface Estado {
  readonly lugares: readonly Lugar[];
  readonly ultimoSucessoEm: string | null;
  readonly ultimoArquivo: string | null;
  /** A última cópia falhou porque os dados em uso estão danificados. */
  readonly dadosDanificados: boolean;
  /** O arquivo estragou e não deu para saber quais eram os pendrives: vale até a pessoa escolher de novo. */
  readonly listaPerdida: boolean;
}

const momento = z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/).nullable();
/** O que se aceita do arquivo. Qualquer outra coisa conta como arquivo estragado. */
const GRAVADO = z.object({
  lugares: z
    .array(
      z.object({
        tipo: z.enum(['normal', 'reserva', 'extra']),
        escolhida: z.string().min(1),
        atual: z.string().min(1),
        ultimaBoa: momento,
        falha: z.string().nullable(),
        devendo: z.boolean(),
        marca: z.string().nullable().default(null),
        id: z.string().nullish().transform((id) => id ?? randomUUID()),
      }),
    )
    .optional(),
  ultimoSucessoEm: momento.default(null),
  ultimoArquivo: z.string().nullable().default(null),
  dadosDanificados: z.boolean().default(false),
  listaPerdida: z.boolean().default(false),
  // Como a versão 1.0.0 gravava.
  pastasExtras: z.array(z.string()).optional(),
  ultimosResultados: z.array(z.object({ pasta: z.string(), ok: z.boolean(), mensagem: z.string().nullable() })).optional(),
});
type Gravado = z.infer<typeof GRAVADO>;

export const novoLugar = (tipo: Lugar['tipo'], pasta: string): Lugar => ({
  tipo, escolhida: pasta, atual: pasta, ultimaBoa: null, falha: null, devendo: tipo !== 'reserva', marca: null, id: randomUUID(),
});

const reservaDo = (arquivo: string) => `${arquivo}.anterior`;

const lerArquivo = (caminho: string) => GRAVADO.parse(JSON.parse(insistirSync(() => readFileSync(caminho, 'utf8'))));

/** O arquivo atual ou, se ele não servir, o de antes da última gravação. */
function ler(arquivo: string, registrarErro: (onde: string, erro: unknown) => void): Gravado {
  let estragou = false;
  for (const caminho of [arquivo, reservaDo(arquivo)]) {
    try {
      return lerArquivo(caminho);
    } catch (erro) {
      if ((erro as { code?: string }).code === 'ENOENT') continue;
      estragou = true;
      registrarErro('ler estado do backup', erro);
    }
  }
  return { ...GRAVADO.parse({}), listaPerdida: estragou };
}

function serve(caminho: string): boolean {
  try {
    lerArquivo(caminho);
    return true;
  } catch {
    return false;
  }
}

/** O programa já guardou alguma coisa aqui? */
export const existeEstado = (arquivo: string) => existsSync(arquivo) || existsSync(reservaDo(arquivo));

/** Lê o arquivo e acerta as pastas deste computador: Documentos pode ter sumido, voltado ou mudado desde a última vez. */
export function lerEstado(
  arquivo: string,
  pastaNormal: string | null,
  pastaReserva: string,
  registrarErro: (onde: string, erro: unknown) => void,
): Estado {
  const lido = ler(arquivo, registrarErro);
  const { ultimoSucessoEm } = lido;
  const resultado = (pasta: string) => lido.ultimosResultados?.find((r) => r.pasta === pasta);
  const doAntigo = (lugar: Lugar): Lugar => {
    const r = resultado(lugar.escolhida);
    return r ? { ...lugar, falha: r.ok ? null : r.mensagem, ultimaBoa: r.ok ? ultimoSucessoEm : null, devendo: !r.ok } : lugar;
  };
  const extras = lido.lugares?.filter((l) => l.tipo === 'extra') ?? (lido.pastasExtras ?? []).map((p) => doAntigo(novoLugar('extra', p)));
  const local = (tipo: 'normal' | 'reserva', pasta: string, principal: boolean): Lugar => {
    const lugar = lido.lugares?.find((l) => l.tipo === tipo && l.escolhida === pasta) ?? doAntigo(novoLugar(tipo, pasta));
    // O que falhou da última vez pode ter voltado: tenta de novo logo ao abrir, em vez de repetir o aviso velho.
    const atrasado = lugar.falha !== null || lugar.ultimaBoa === null || (ultimoSucessoEm !== null && lugar.ultimaBoa < ultimoSucessoEm);
    return principal && atrasado ? { ...lugar, falha: null, devendo: true } : lugar;
  };
  return {
    lugares: [
      ...(pastaNormal === null ? [] : [local('normal', pastaNormal, true)]),
      local('reserva', pastaReserva, pastaNormal === null),
      ...extras,
    ],
    ultimoSucessoEm,
    ultimoArquivo: lido.ultimoArquivo,
    dadosDanificados: lido.dadosDanificados,
    listaPerdida: lido.listaPerdida,
  };
}

/** Só entra no lugar do atual depois de estar mesmo no disco: se faltar luz, sobra um dos dois inteiro. */
export function escreverEstado(arquivo: string, estado: Estado): void {
  const temporario = `${arquivo}.tmp`;
  const aberto = openSync(temporario, 'w');
  try {
    writeFileSync(aberto, JSON.stringify(estado, null, 2));
    fsyncSync(aberto);
  } finally {
    closeSync(aberto);
  }
  if (serve(arquivo)) renomearSync(arquivo, reservaDo(arquivo)); // o estragado não toma o lugar de uma reserva boa
  renomearSync(temporario, arquivo);
}
