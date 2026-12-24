import { useEffect, useState } from 'react';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AcoesDoFormulario,
  BarraPresa,
  Botao,
  CampoDinheiro,
  CampoSelecao,
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Arredondamento } from '../calculos';
import type { FiltroProdutos, LinhaRemarcacao, PedidoRemarcacao, RegraRemarcacao } from '../contrato';
import { CampoPorcentagem, FiltrosProduto, Grupo, NomeDoProduto, plural, PrecoDoProduto, useFiltro } from './comum';
import { ListaDeProdutos, useListaDeProdutos, type ColunaDeProduto } from './ListaDeProdutos';

const ACOES = {
  promocao: 'Fazer promoção (guarda o preço normal)',
  definitivo: 'Mudar o preço de vez',
  encerrar: 'Terminar a promoção (volta ao preço normal)',
} as const;
type Acao = keyof typeof ACOES;
const JEITOS = {
  'percentual-desconto': 'Baixar uma porcentagem',
  'valor-desconto': 'Baixar um valor em reais',
  'percentual-aumento': 'Aumentar uma porcentagem',
  'valor-aumento': 'Aumentar um valor em reais',
  preco_fixo: 'Colocar todos no mesmo preço',
} as const;
type Jeito = keyof typeof JEITOS;
const ARREDONDAR: Record<Arredondamento, string> = {
  final_90: 'Terminar em ,90',
  final_99: 'Terminar em ,99',
  inteiro: 'Sem centavos',
  nenhum: 'Não arredondar',
};
const opcoesDe = <T extends string>(lista: Record<T, string>, filtro: (chave: T) => boolean = () => true) =>
  (Object.keys(lista) as T[]).filter(filtro).map((valor) => ({ valor, rotulo: lista[valor] }));

export function TelaRemarcacao() {
  const [filtro, setFiltro] = useFiltro('remarcacao');
  const opcoes = useConsulta('estoque.opcoes.listar');
  const avisos = useAvisos();
  const lista = useListaDeProdutos('remarcacao', { ...filtro, incluirInativos: false });
  const [marcados, setMarcados] = useState<ReadonlySet<number>>(new Set());
  const [acao, setAcao] = useState<Acao>('promocao');
  const [jeito, setJeito] = useState<Jeito>('percentual-desconto');
  const [pontos, setPontos] = useState<number | null>(null);
  const [centavos, setCentavos] = useState<number | null>(null);
  const [arredondamento, setArredondamento] = useState<Arredondamento>('final_90');
  const [previa, setPrevia] = useState<{ pedido: PedidoRemarcacao; linhas: LinhaRemarcacao[] } | null>(null);

  const quantos = lista.totais?.produtos ?? 0;
  /**
   * O botão desmarca quando o filtro inteiro está marcado. As linhas chegam aos poucos: se todas as que chegaram estão
   * marcadas e ainda faltam outras, lê os números de todas para saber.
   */
  const lidasMarcadas = !lista.carregando && quantos > 0 && (lista.linhas?.every((p) => marcados.has(p.id)) ?? false);
  const faltaLer = (lista.linhas?.length ?? 0) < quantos;
  const chaveDoFiltro = lista.filtro;
  const [doFiltro, setDoFiltro] = useState<{ chave: string; ids: number[] } | null>(null);
  const conferir = lidasMarcadas && faltaLer && doFiltro?.chave !== chaveDoFiltro;
  useEffect(() => {
    if (!conferir) return;
    let vale = true;
    chamar('estoque.produtos.listar', JSON.parse(chaveDoFiltro) as FiltroProdutos).then(
      (todos) => {
        if (vale) setDoFiltro({ chave: chaveDoFiltro, ids: todos.map((p) => p.id) });
      },
      () => undefined, // o botão continua marcando
    );
    return () => {
      vale = false;
    };
  }, [conferir, chaveDoFiltro]);
  const todosMarcados = lidasMarcadas && (!faltaLer || (doFiltro?.chave === chaveDoFiltro && doFiltro.ids.every((id) => marcados.has(id))));
  const marcar = (ids: number[], sim: boolean) => {
    setMarcados((antes) => {
      const novos = new Set(antes);
      for (const id of ids) {
        if (sim) novos.add(id);
        else novos.delete(id);
      }
      return novos;
    });
  };
  const marcarTodos = async () => {
    try {
      const todos = await chamar('estoque.produtos.listar', { ...filtro, incluirInativos: false });
      marcar(
        todos.map((p) => p.id),
        !todosMarcados,
      );
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  const jeitoValido: Jeito = acao === 'promocao' && jeito.endsWith('aumento') ? 'percentual-desconto' : jeito;
  const regra = (): RegraRemarcacao => {
    if (acao === 'encerrar') return { tipo: 'encerrar' };
    const sentido = jeitoValido.endsWith('aumento') ? 'aumento' : 'desconto';
    if (jeitoValido.startsWith('percentual')) return { tipo: 'percentual', pontos: pontos ?? 0, sentido };
    if (jeitoValido === 'preco_fixo') return { tipo: 'preco_fixo', centavos: centavos ?? 0 };
    return { tipo: 'valor', centavos: centavos ?? 0, sentido };
  };
  const verPrevia = async () => {
    const pedido: PedidoRemarcacao = {
      produtoIds: [...marcados],
      modo: acao === 'definitivo' ? 'definitivo' : 'promocao',
      regra: regra(),
      arredondamento,
    };
    setPrevia({ pedido, linhas: await chamar('estoque.remarcacao.previa', pedido) });
  };

  const colunas: ColunaDeProduto[] = [
    {
      titulo: 'Marcar',
      classe: 'estoque-marcar',
      conteudo: (p) => (
        <input
          type="checkbox"
          aria-label={`Marcar ${p.nome}`}
          checked={marcados.has(p.id)}
          onChange={(e) => {
            marcar([p.id], e.target.checked);
          }}
        />
      ),
    },
    { titulo: 'Produto', ordem: 'nome', conteudo: (p) => <NomeDoProduto p={p} completo /> },
    { titulo: 'Preço de agora', ordem: 'preco', classe: 'direita', conteudo: (p) => <PrecoDoProduto p={p} /> },
    { titulo: 'Em estoque', ordem: 'disponivel', maiorPrimeiro: true, classe: 'direita', conteudo: (p) => <b className="estoque-quantos">{p.disponivel}</b> },
  ];

  return (
    <Pagina titulo="Remarcar preços" descricao="Mude o preço de vários produtos de uma vez. Antes de gravar, você vê como fica.">
      <Formulario aoSalvar={verPrevia} textoSalvar="Ver como fica" acoesNoPapel>
        <Grupo titulo="1. O que fazer">
          <div className="estoque-remarcar">
            <CampoSelecao<Acao>
              rotulo="Ação"
              nome="modo"
              valor={acao}
              aoMudar={(v) => {
                setAcao(v ?? 'promocao');
              }}
              opcoes={opcoesDe(ACOES)}
            />
            {acao !== 'encerrar' && (
              <CampoSelecao<Jeito>
                rotulo="Como"
                valor={jeitoValido}
                aoMudar={(v) => {
                  setJeito(v ?? 'percentual-desconto');
                }}
                opcoes={opcoesDe(JEITOS, (j) => acao === 'definitivo' || !j.endsWith('aumento'))}
              />
            )}
            {acao !== 'encerrar' &&
              (jeitoValido.startsWith('percentual') ? (
                <CampoPorcentagem rotulo="Quanto" nome="regra.pontos" valor={pontos} aoMudar={setPontos} />
              ) : (
                <CampoDinheiro
                  rotulo={jeitoValido === 'preco_fixo' ? 'Preço novo' : 'Quanto'}
                  nome="regra.centavos"
                  valor={centavos}
                  aoMudar={setCentavos}
                />
              ))}
            {acao !== 'encerrar' && jeitoValido !== 'preco_fixo' && (
              <CampoSelecao<Arredondamento>
                rotulo="Arredondar"
                valor={arredondamento}
                aoMudar={(v) => {
                  setArredondamento(v ?? 'nenhum');
                }}
                opcoes={opcoesDe(ARREDONDAR)}
              />
            )}
          </div>
        </Grupo>
        <Grupo titulo="2. Quais produtos" nome="produtoIds">
          <FiltrosProduto filtro={filtro} aoMudar={setFiltro} opcoes={opcoes.dados} comGrade semDesativados />
          {lista.erro && <p role="alert">{lista.erro}</p>}
          <ListaDeProdutos
            rotulo="Produtos para remarcar"
            lista={lista}
            colunas={colunas}
            aoAbrir={(p) => {
              marcar([p.id], !marcados.has(p.id));
            }}
            vazio={<EstadoVazio titulo="Nenhum produto com esses filtros." />}
          />
        </Grupo>
        <BarraPresa>
          <span className="estoque-marcados">
            <b role="status">{plural(marcados.size, 'produto marcado', 'produtos marcados')}</b>
            <Botao tipo="discreto" disabled={quantos === 0} onClick={() => void marcarTodos()}>
              {todosMarcados ? 'Desmarcar os da lista' : `Marcar todos da lista (${quantos.toLocaleString('pt-BR')})`}
            </Botao>
            {marcados.size > 0 && (
              <Botao
                tipo="discreto"
                onClick={() => {
                  setMarcados(new Set());
                }}
              >
                Desmarcar tudo
              </Botao>
            )}
          </span>
          <AcoesDoFormulario />
        </BarraPresa>
      </Formulario>
      {previa && (
        <Previa
          {...previa}
          aoFechar={() => {
            setPrevia(null);
          }}
          aoAplicar={() => {
            setPrevia(null);
            setMarcados(new Set());
            lista.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

/** Primeiro o que muda com aviso (abaixo do custo), depois o que não muda, e no fim o que está certo. */
const urgencia = (l: LinhaRemarcacao) => (l.aviso === null ? 2 : l.precoNovoCentavos === null ? 1 : 0);

const COLUNAS_PREVIA: Coluna<LinhaRemarcacao>[] = [
  {
    titulo: 'Produto',
    conteudo: (l) => (
      <span className="estoque-duas-linhas">
        <b>{l.nome}</b>
        {l.aviso ? <small className="estoque-falta">{l.aviso}</small> : l.referencia && <small className="secundario">{l.referencia}</small>}
      </span>
    ),
  },
  { titulo: 'Hoje', alinhar: 'direita', conteudo: (l) => <span className="secundario">{formatarDinheiro(l.precoAtualCentavos)}</span> },
  {
    titulo: 'Vai ficar',
    alinhar: 'direita',
    conteudo: (l) => (l.precoNovoCentavos === null ? 'não muda' : <b className="estoque-quantos">{formatarDinheiro(l.precoNovoCentavos)}</b>),
  },
];

function Previa({
  pedido,
  linhas,
  aoFechar,
  aoAplicar,
}: {
  pedido: PedidoRemarcacao;
  linhas: LinhaRemarcacao[];
  aoFechar: () => void;
  aoAplicar: () => void;
}) {
  const avisos = useAvisos();
  const mudam = linhas.flatMap((l) =>
    l.precoNovoCentavos === null
      ? []
      : [{ produtoId: l.produtoId, precoAtualCentavos: l.precoAtualCentavos, precoNovoCentavos: l.precoNovoCentavos }],
  );
  const tabela = <Tabela rotulo="Como fica" linhas={[...linhas].sort((a, b) => urgencia(a) - urgencia(b))} colunas={COLUNAS_PREVIA} chave={(l) => l.produtoId} />;
  return (
    <Dialogo titulo="Confira os preços novos" aoFechar={aoFechar}>
      {mudam.length === 0 ? (
        <div className="formulario">
          <p>Nenhum preço muda com essa escolha. Veja o motivo de cada um:</p>
          {tabela}
          <div className="acoes">
            <Botao onClick={aoFechar}>Voltar</Botao>
          </div>
        </div>
      ) : (
        <Formulario
          aoCancelar={aoFechar}
          textoSalvar={`Mudar ${plural(mudam.length, 'preço', 'preços')}`}
          aoSalvar={async () => {
            const quantos = await chamar('estoque.remarcacao.aplicar', { ...pedido, conferidos: mudam });
            avisos.sucesso(`${plural(quantos, 'preço mudado', 'preços mudados')}. As etiquetas antigas ficaram com o preço velho.`);
            aoAplicar();
          }}
        >
          <p>
            {plural(mudam.length, 'produto muda', 'produtos mudam')} de preço
            {linhas.length > mudam.length && ` e ${plural(linhas.length - mudam.length, 'fica', 'ficam')} como está`}.
            {pedido.modo === 'definitivo' && ' O preço antigo não fica guardado.'}
          </p>
          {tabela}
        </Formulario>
      )}
    </Dialogo>
  );
}
