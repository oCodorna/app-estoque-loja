import { PERIODOS, definicao, type Filtros, type IdRelatorio, type TipoPeriodo } from '../contrato';

const TEXTOS = ['agrupar', 'situacao', 'busca', 'inicio', 'fim'] as const;
const NUMEROS = ['dias', 'cobrir', 'categoriaId', 'marcaId', 'colecaoId', 'fornecedorId', 'vendedorId'] as const;

/** Os filtros ficam no endereço da tela: o aviso do painel já abre filtrado e "voltar" não perde a escolha. */
export function lerFiltros(id: IdRelatorio, endereco: URLSearchParams): Filtros {
  const def = definicao(id);
  const filtros: Filtros = {};
  for (const campo of TEXTOS) {
    const valor = endereco.get(campo);
    if (valor) filtros[campo] = valor;
  }
  for (const campo of NUMEROS) {
    const valor = Number(endereco.get(campo));
    if (Number.isInteger(valor) && valor > 0) filtros[campo] = valor;
  }
  // Opção que não existe neste relatório cai na primeira, em vez de dar erro.
  for (const campo of ['agrupar', 'situacao'] as const) {
    if (!def[campo]?.some((o) => o.valor === filtros[campo])) filtros[campo] = def[campo]?.[0]?.valor;
  }
  if (def.periodo) {
    const periodo = endereco.get('periodo');
    filtros.periodo = periodo && periodo in PERIODOS ? (periodo as TipoPeriodo) : 'mes';
  }
  return filtros;
}

export function escreverFiltros(filtros: Filtros): URLSearchParams {
  const endereco = new URLSearchParams();
  for (const [campo, valor] of Object.entries(filtros)) if (valor !== undefined && valor !== '') endereco.set(campo, String(valor));
  return endereco;
}

/** Falta escolher uma das datas? Então ainda não dá para calcular. */
export const datasIncompletas = (f: Filtros) => f.periodo === 'escolher' && (!f.inicio || !f.fim);


/** Situação do relatório → o que a tela de trabalho deve mostrar. */
const MOSTRAR: Partial<Record<IdRelatorio, Record<string, string>>> = {
  fiado: { atrasado: 'atrasados' },
  condicionais: { atrasado: 'atrasadas' },
  contas: { atrasado: 'atrasadas', pagas: 'pagas' },
};

/** O botão "Ir para…" abre a tela com os mesmos filtros do relatório, no que ela entende. */
export function destinoDaAcao(id: IdRelatorio, filtros: Filtros): string {
  const caminho = definicao(id).acao?.caminho ?? '/';
  const endereco = new URLSearchParams();
  const mostrar = MOSTRAR[id]?.[filtros.situacao ?? ''];
  if (mostrar) endereco.set('mostrar', mostrar);
  if (caminho === '/estoque/remarcacao') {
    if (filtros.busca) endereco.set('texto', filtros.busca);
    for (const campo of ['categoriaId', 'marcaId', 'colecaoId', 'fornecedorId'] as const) {
      if (filtros[campo] !== undefined) endereco.set(campo, String(filtros[campo]));
    }
  }
  return endereco.size > 0 ? `${caminho}?${endereco}` : caminho;
}
