import { readFileSync, writeFileSync } from 'node:fs';
import { renomearSync } from '../nucleo/disco';

/**
 * Tudo que se sabe de cada pasta que recebe cópia, num registro só. O aviso, a tabela da tela, o reenvio e o
 * desligamento leem daqui: nenhum guarda resultado à parte.
 */
export interface Lugar {
  /** normal = Documentos; reserva = dentro dos dados do programa; extra = pendrive ou pasta que a pessoa escolheu. */
  readonly tipo: 'normal' | 'reserva' | 'extra';
  /** Como a pessoa escolheu. Identifica o lugar na lista e não muda. */
  readonly escolhida: string;
  /** Onde está agora: o Windows pode ter mudado a letra do pendrive. */
  readonly atual: string;
  readonly ultimaBoa: string | null;
  /** Por que a última tentativa falhou, em português. null = não falhou. */
  readonly falha: string | null;
  /** Ainda não recebeu a cópia mais nova. */
  readonly devendo: boolean;
  /** Já tem o arquivo de identificação. */
  readonly marcada: boolean;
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
  /** Identifica os lugares deste computador. */
  readonly id: string;
}

/** Como a versão 1.0.0 gravava. */
interface EstadoAntigo {
  pastasExtras?: string[];
  ultimosResultados?: { pasta: string; ok: boolean; mensagem: string | null }[];
}

export const novoLugar = (tipo: Lugar['tipo'], pasta: string): Lugar => ({
  tipo, escolhida: pasta, atual: pasta, ultimaBoa: null, falha: null, devendo: tipo !== 'reserva', marcada: false,
});

/** Lê o arquivo e acerta as pastas deste computador: Documentos pode ter sumido, voltado ou mudado desde a última vez. */
export function lerEstado(
  arquivo: string,
  pastaNormal: string | null,
  pastaReserva: string,
  registrarErro: (onde: string, erro: unknown) => void,
): Estado {
  let lido: Partial<Estado> & EstadoAntigo = {};
  try {
    lido = JSON.parse(readFileSync(arquivo, 'utf8')) as typeof lido;
  } catch (erro) {
    if ((erro as { code?: string }).code !== 'ENOENT') registrarErro('ler estado do backup', erro);
  }
  const ultimoSucessoEm = lido.ultimoSucessoEm ?? null;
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
    ultimoArquivo: lido.ultimoArquivo ?? null,
    dadosDanificados: lido.dadosDanificados ?? false,
    id: lido.id ?? '',
  };
}

export function escreverEstado(arquivo: string, estado: Estado): void {
  const temporario = `${arquivo}.tmp`;
  writeFileSync(temporario, JSON.stringify(estado, null, 2));
  renomearSync(temporario, arquivo);
}
