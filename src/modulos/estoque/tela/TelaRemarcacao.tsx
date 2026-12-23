import { useState } from 'react';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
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
import type { LinhaRemarcacao, PedidoRemarcacao, ProdutoLinha, RegraRemarcacao } from '../contrato';
import { CampoPorcentagem, faixaDePreco, FiltrosProduto, Grupo, plural, useFiltro } from './comum';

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
  const produtos = useConsulta('estoque.produtos.listar', { ...filtro, incluirInativos: false });
  const [marcados, setMarcados] = useState<ReadonlySet<number>>(new Set());
  const [acao, setAcao] = useState<Acao>('promocao');
  const [jeito, setJeito] = useState<Jeito>('percentual-desconto');
  const [pontos, setPontos] = useState<number | null>(null);
  const [centavos, setCentavos] = useState<number | null>(null);
  const [arredondamento, setArredondamento] = useState<Arredondamento>('final_90');
  const [previa, setPrevia] = useState<{ pedido: PedidoRemarcacao; linhas: LinhaRemarcacao[] } | null>(null);

  const lista = produtos.dados ?? [];
  const todosMarcados = lista.length > 0 && lista.every((p) => marcados.has(p.id));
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

  const colunas: Coluna<ProdutoLinha>[] = [
    {
      titulo: 'Marcar',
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
    {
      titulo: 'Produto',
      ordenarPor: (p) => p.nome,
      conteudo: (p) => (
        <>
          {p.nome} {p.referencia && <span className="secundario">({p.referencia})</span>}
        </>
      ),
    },
    { titulo: 'Categoria', ordenarPor: (p) => p.categoria ?? '', conteudo: (p) => p.categoria ?? '–' },
    {
      titulo: 'Preço de agora',
      alinhar: 'direita',
      ordenarPor: (p) => p.precoMinCentavos,
      conteudo: (p) => (
        <>
          {p.emPromocao && <span className="etiqueta">Promoção</span>} {faixaDePreco(p)}
        </>
      ),
    },
    { titulo: 'Em estoque', alinhar: 'direita', ordenarPor: (p) => p.disponivel, conteudo: (p) => p.disponivel },
  ];

  return (
    <Pagina titulo="Remarcar preços" descricao="Mude o preço de vários produtos de uma vez. Antes de gravar, você vê como fica.">
      <Formulario aoSalvar={verPrevia} textoSalvar="Ver como fica">
        <Grupo titulo="1. O que fazer">
          <div className="campos-lado-a-lado estoque-dois-por-linha">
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
          <FiltrosProduto filtro={filtro} aoMudar={setFiltro} opcoes={opcoes.dados} comGrade />
          <div className="estoque-bloco-topo">
            <span role="status">
              <b>{plural(marcados.size, 'produto marcado', 'produtos marcados')}</b>
            </span>
            <span className="acoes">
              <Botao
                disabled={lista.length === 0}
                onClick={() => {
                  marcar(
                    lista.map((p) => p.id),
                    !todosMarcados,
                  );
                }}
              >
                {todosMarcados ? 'Desmarcar os da lista' : `Marcar todos da lista (${lista.length})`}
              </Botao>
              {marcados.size > 0 && (
                <Botao
                  onClick={() => {
                    setMarcados(new Set());
                  }}
                >
                  Desmarcar tudo
                </Botao>
              )}
            </span>
          </div>
          {produtos.erro && <p role="alert">{produtos.erro}</p>}
          <Tabela
            rotulo="Produtos para remarcar"
            linhas={produtos.dados}
            carregando={produtos.carregando}
            colunas={colunas}
            chave={(p) => p.id}
            aoAbrir={(p) => {
              marcar([p.id], !marcados.has(p.id));
            }}
            vazio={<EstadoVazio titulo="Nenhum produto com esses filtros." />}
          />
        </Grupo>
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
            produtos.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

const COLUNAS_PREVIA: Coluna<LinhaRemarcacao>[] = [
  { titulo: 'Produto', conteudo: (l) => l.nome },
  { titulo: 'Hoje', alinhar: 'direita', conteudo: (l) => formatarDinheiro(l.precoAtualCentavos) },
  {
    titulo: 'Vai ficar',
    alinhar: 'direita',
    conteudo: (l) => (l.precoNovoCentavos === null ? 'não muda' : <b>{formatarDinheiro(l.precoNovoCentavos)}</b>),
  },
  { titulo: 'Aviso', conteudo: (l) => l.aviso && <span className="estoque-atencao">{l.aviso}</span> },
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
  const tabela = <Tabela rotulo="Como fica" linhas={linhas} colunas={COLUNAS_PREVIA} chave={(l) => l.produtoId} />;
  return (
    <Dialogo titulo="Confira os preços novos" aoFechar={aoFechar} largo>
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
