/** Como cada relatório aparece na tela: o número que vem primeiro e o que cada coluna vira. O impresso e o Excel não passam por aqui. */
import type { ReactNode } from 'react';
import { Regua, Situacao, type NumeroEmDestaque, type TamanhoNaRegua } from '../../../tela/componentes';
import type { Coluna, IdRelatorio, Linha, NumeroResumo, Relatorio, Valor } from '../contrato';
import { formatarValorDe } from '../formatar';

/** O número que responde à pergunta do relatório, quando não é o primeiro do resumo. */
const EM_DESTAQUE: Partial<Record<IdRelatorio, string>> = {
  'pecas-paradas': 'Dinheiro parado',
  resultado: 'Resultado',
  lucro: 'Lucro bruto',
};
/** Acima de zero já é problema. */
const PEDEM_ATENCAO = new Set(['Atrasado', 'Atrasadas', 'Vencido', 'Faltou na contagem']);

export function numerosDaTela(r: Pick<Relatorio, 'id' | 'resumo'>): NumeroEmDestaque[] {
  const naFrente = (n: NumeroResumo) => (n.rotulo === EM_DESTAQUE[r.id] ? 0 : 1);
  return [...r.resumo]
    .sort((a, b) => naFrente(a) - naFrente(b))
    .map((n) => ({
      rotulo: n.rotulo,
      valor: formatarValorDe(n.tipo, n.valor),
      dica: n.significado,
      alerta: Number(n.valor) < 0 || (PEDEM_ATENCAO.has(n.rotulo) && Number(n.valor) > 0),
    }));
}

/** Coluna que some em 125% → a coluna em que o valor dela aparece, na segunda linha, e como se lê ali. */
type NaEstreita = Record<string, { em: string; texto: (valor: string) => string }>;
const MUITAS_COLUNAS = 7;
const SOMEM: Partial<Record<IdRelatorio, NaEstreita>> = {
  'estoque-posicao': {
    referencia: { em: 'nome', texto: (v) => v },
    condicional: { em: 'total', texto: (v) => `${v} em condicional` },
    minimo: { em: 'disponivel', texto: (v) => `mínimo ${v}` },
    custo: { em: 'valorCusto', texto: (v) => `${v} cada` },
    preco: { em: 'valorVenda', texto: (v) => `${v} cada` },
  },
  caixas: {
    fechadoEm: { em: 'abertoEm', texto: (v) => `até ${v}` },
    inicial: { em: 'esperado', texto: (v) => `troco ${v}` },
    fiado: { em: 'vendas', texto: (v) => `fiado ${v}` },
    devolucoes: { em: 'vendas', texto: (v) => `devoluções ${v}` },
    contas: { em: 'vendas', texto: (v) => `contas ${v}` },
    retiradas: { em: 'vendas', texto: (v) => `retiradas e reforços ${v}` },
  },
  'pecas-paradas': {
    referencia: { em: 'nome', texto: (v) => v },
    ultimaEntrada: { em: 'ultimaVenda', texto: (v) => `entrou ${v}` },
  },
  reposicao: { referencia: { em: 'nome', texto: (v) => v }, fornecedor: { em: 'nome', texto: (v) => v } },
  'mais-vendidos': { referencia: { em: 'nome', texto: (v) => v } },
  'curva-abc': { referencia: { em: 'nome', texto: (v) => v } },
  lucro: { referencia: { em: 'nome', texto: (v) => v } },
  condicionais: { telefone: { em: 'cliente', texto: (v) => v } },
  fiado: { telefone: { em: 'cliente', texto: (v) => v } },
  contas: { fornecedor: { em: 'descricao', texto: (v) => v } },
};
const NENHUMA: NaEstreita = {};
/** Relatório de poucas colunas cabe inteiro. */
export const somemNaEstreita = (r: Pick<Relatorio, 'id' | 'colunas'>): NaEstreita =>
  r.colunas.length >= MUITAS_COLUNAS ? (SOMEM[r.id] ?? NENHUMA) : NENHUMA;

const NOME_DA_LINHA = new Set(['nome', 'cliente', 'descricao', 'mes']);
const semValor = (v: Valor | undefined) => v === null || v === undefined || v === '' || v === 0;

export function Celula({ r, coluna, linha }: { r: Relatorio; coluna: Coluna; linha: Linha }) {
  const embaixo = Object.entries(somemNaEstreita(r)).filter(([chave, onde]) => onde.em === coluna.chave && !semValor(linha.valores[chave]));
  if (embaixo.length === 0) return conteudo(r, coluna, linha);
  return (
    <>
      {conteudo(r, coluna, linha)}
      {embaixo.map(([chave, onde]) => (
        <small key={chave} className="so-na-estreita relatorios-segunda-linha">
          {onde.texto(formatarValorDe(r.colunas.find((c) => c.chave === chave)?.tipo ?? 'texto', linha.valores[chave]))}
        </small>
      ))}
    </>
  );
}

function conteudo(r: Relatorio, coluna: Coluna, linha: Linha): ReactNode {
  // "0 - 0" dá zero negativo, que sairia como "-R$ 0,00".
  const lido = linha.valores[coluna.chave];
  const valor = lido === 0 ? 0 : lido;
  const texto = formatarValorDe(coluna.tipo, valor);
  if (linha.estilo) return <span className={`relatorios-${linha.estilo}`}>{texto}</span>;
  if (coluna.chave === 'dias' && r.id !== 'pecas-paradas' && Number(valor) > 0) return <b className="relatorios-negativo">{texto}</b>;
  if (coluna.chave === 'comprar') return <b className="relatorios-comprar">{texto}</b>;
  if (coluna.chave === 'classe') return <b className={`relatorios-classe relatorios-classe-${texto.toLowerCase()}`}>{texto}</b>;
  if (r.id === 'caixas' && coluna.chave === 'diferenca' && !semValor(valor)) {
    if (texto === 'Bateu') return <span className="relatorios-zero">{texto}</span>;
    return texto.split('\n').map((t) => (
      <span key={t} className={t.includes(': faltam') ? 'relatorios-diferenca-da-forma relatorios-negativo' : 'relatorios-diferenca-da-forma'}>
        {t}
      </span>
    ));
  }
  if (r.id === 'grade-furada') {
    const especial = daGrade(coluna.chave, texto);
    if (especial) return especial;
  }
  if (typeof valor === 'number' && valor < 0) return <span className="relatorios-negativo">{texto}</span>;
  if (semValor(valor)) return <span className="relatorios-zero">{texto}</span>;
  // No resultado, forte é só o subtotal.
  if (r.id !== 'resultado' && NOME_DA_LINHA.has(coluna.chave)) return <span className="relatorios-nome">{texto}</span>;
  return texto;
}

/** Grade furada: o tamanho que falta salta aos olhos; o que resta vira régua. */
function daGrade(chave: string, texto: string): ReactNode {
  if (chave === 'faltam') {
    return (
      <span className="relatorios-faltam">
        {texto.split(', ').map((t) => (
          <Situacao key={t} nivel="atencao">
            {t}
          </Situacao>
        ))}
      </span>
    );
  }
  if (chave === 'tem') {
    const tamanhos = lerTamanhos(texto);
    return tamanhos && <Regua rotulo="Ainda tem" tamanhos={tamanhos} />;
  }
  if (chave === 'situacao') return texto === 'Acabou tudo' ? <Situacao nivel="erro">{texto}</Situacao> : <span className="relatorios-zero">{texto}</span>;
  return null;
}

/** "36: 1, 38: 3" → a régua. Texto de outro jeito fica como veio. */
export function lerTamanhos(texto: string): TamanhoNaRegua[] | null {
  const partes = texto.split(', ').map((p) => /^(.+): (\d+)$/.exec(p));
  if (partes.some((p) => !p)) return null;
  return partes.map((p) => ({ nome: p?.[1] ?? '', quantidade: Number(p?.[2]) }));
}
