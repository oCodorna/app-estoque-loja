import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { formatarDia, somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  BuscaCliente,
  BuscaPeca,
  CampoCaixa,
  CampoData,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { esquecer, useGuardado, usePecasDeAgora } from '../../../tela/guardado';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ClienteResumo, Peca } from '../../comum/contrato';
import { DialogoCliente } from '../../vendas/tela/FormularioCliente';
import type { CondicionalResumo } from '../contrato';
import { hojeNaTela, novoPedido, plural, Prazo } from './comuns';

export function SituacaoCondicional({ status }: { status: CondicionalResumo['status'] }) {
  const [classe, texto] = {
    aberta: ['rotinas-atencao', 'Com o cliente'],
    encerrada: ['rotinas-ok', 'Encerrada'],
    cancelada: ['etiqueta', 'Cancelada'],
  }[status] as [string, string];
  return <span className={classe}>{texto}</span>;
}

const COLUNAS: Coluna<CondicionalResumo>[] = [
  { titulo: 'Nº', ordenarPor: (c) => c.id, conteudo: (c) => c.id },
  {
    titulo: 'Cliente',
    ordenarPor: (c) => c.clienteNome,
    conteudo: (c) => (
      <>
        {c.clienteNome}
        <div className="secundario rotinas-telefone">{c.telefone}</div>
      </>
    ),
  },
  {
    titulo: 'Devolver até',
    ordenarPor: (c) => c.retornoPrevisto,
    conteudo: (c) => <Prazo diasAtraso={c.diasAtraso}>{formatarDia(c.retornoPrevisto)}</Prazo>,
  },
  { titulo: 'Peças com o cliente', alinhar: 'direita', ordenarPor: (c) => c.pecasPendentes, conteudo: (c) => c.pecasPendentes },
  {
    titulo: 'Valor',
    alinhar: 'direita',
    ordenarPor: (c) => c.valorPendenteCentavos,
    conteudo: (c) => formatarDinheiro(c.valorPendenteCentavos),
  },
  { titulo: 'Situação', conteudo: (c) => <SituacaoCondicional status={c.status} /> },
];

export function TelaCondicionais() {
  const navegar = useNavigate();
  const [endereco] = useSearchParams();
  const [todas, setTodas] = useState(false);
  const [soAtrasadas, setSoAtrasadas] = useState(endereco.get('mostrar') === 'atrasadas');
  const lista = useConsulta('rotinas.condicional.listar', { situacao: todas ? 'todas' : 'abertas' });
  const atrasadas = lista.dados?.filter((c) => c.diasAtraso > 0).length ?? 0;
  const nova = (
    <Botao tipo="principal" onClick={() => void navegar('/rotinas/condicional/nova')}>
      Nova condicional
    </Botao>
  );
  return (
    <Pagina titulo="Condicional" descricao="Peças que o cliente levou para provar em casa." acoes={nova}>
      {lista.erro && <AvisoFixo nivel="erro">{lista.erro}</AvisoFixo>}
      {atrasadas > 0 && (
        <AvisoFixo nivel="atencao">
          {plural(atrasadas, 'condicional passou', 'condicionais passaram')} do prazo. Ligue para o cliente ou combine outro dia.
        </AvisoFixo>
      )}
      <Tabela
        rotulo="Condicionais"
        linhas={soAtrasadas ? lista.dados?.filter((c) => c.diasAtraso > 0) : lista.dados}
        carregando={lista.carregando}
        colunas={COLUNAS}
        chave={(c) => c.id}
        textoBusca={(c) => `${c.id} ${c.clienteNome} ${c.telefone ?? ''}`}
        dicaBusca="Buscar cliente ou número"
        aoAbrir={(c) => void navegar(`/rotinas/condicional/${c.id}`)}
        extra={
          <>
            <CampoCaixa rotulo="Só as atrasadas" marcado={soAtrasadas} aoMudar={setSoAtrasadas} />
            <CampoCaixa rotulo="Mostrar as já encerradas" marcado={todas} aoMudar={setTodas} />
          </>
        }
        vazio={<EstadoVazio titulo={soAtrasadas ? 'Nenhuma condicional atrasada.' : 'Nenhuma peça em condicional agora.'}>Toque em “Nova condicional” quando um cliente levar peças para provar.</EstadoVazio>}
      />
    </Pagina>
  );
}

export function TelaNovaCondicional() {
  const config = useConsulta('configuracoes.loja.ler');
  return (
    <Pagina titulo="Nova condicional" descricao="Escolha o cliente, passe o leitor nas peças e grave.">
      {config.erro && <AvisoFixo nivel="erro">{config.erro}</AvisoFixo>}
      {config.dados && <NovaCondicional prazoDias={config.dados['condicional.prazo_dias']} />}
    </Pagina>
  );
}

interface Escolhida {
  peca: Peca;
  quantidade: number | null;
}

const GUARDADO = 'rotinas.condicional.nova';

function NovaCondicional({ prazoDias }: { prazoDias: number }) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const vendedores = useConsulta('comum.vendedores.listar');
  const [dados, setDados] = useGuardado(GUARDADO, {
    pedido: novoPedido(),
    cliente: null as ClienteResumo | null,
    vendedorId: null as number | null,
    /** null = o prazo normal da loja, contado de hoje. */
    retorno: null as string | null,
    observacao: '',
    itens: [] as Escolhida[],
  });
  const [cadastrando, setCadastrando] = useState(false);
  const { pedido, cliente, observacao, itens } = dados;
  const leitor = useLeitorNaTela<HTMLDivElement>();
  // Definido o cliente, por busca ou cadastro, o próximo passo é passar o leitor nas peças.
  const temCliente = cliente !== null;
  useEffect(() => {
    if (temCliente) focarLeitor(leitor);
  }, [temCliente, leitor]);
  const mudar = (partes: Partial<typeof dados>) => {
    setDados((antes) => ({ ...antes, ...partes }));
  };
  const setItens = (mudanca: (lista: Escolhida[]) => Escolhida[]) => {
    setDados((antes) => ({ ...antes, itens: mudanca(antes.itens) }));
  };
  usePecasDeAgora(
    itens.map((i) => i.peca),
    useCallback(
      (peca: Peca) => {
        setDados((antes) => ({
          ...antes,
          itens: antes.itens.map((i) => (i.peca.variacaoId === peca.variacaoId ? { ...i, peca } : i)),
        }));
      },
      [setDados],
    ),
  );
  // Com um vendedor só, ele já vem escolhido, como na tela Vender.
  const escolhido = vendedores.dados?.some((v) => v.id === dados.vendedorId) ? dados.vendedorId : null;
  const vendedorId = escolhido ?? (vendedores.dados?.length === 1 ? (vendedores.dados[0]?.id ?? null) : null);
  const retorno = dados.retorno ?? somarDias(hojeNaTela(), prazoDias);

  const incluir = (peca: Peca) => {
    setItens((lista) =>
      lista.some((i) => i.peca.variacaoId === peca.variacaoId)
        ? lista.map((i) => (i.peca.variacaoId === peca.variacaoId ? { peca, quantidade: (i.quantidade ?? 0) + 1 } : i))
        : [...lista, { peca, quantidade: 1 }],
    );
  };
  const total = itens.reduce((s, i) => s + (i.quantidade ?? 0) * i.peca.precoCentavos, 0);
  const colunas: Coluna<Escolhida>[] = [
    { titulo: 'Peça', conteudo: (i) => i.peca.descricao },
    { titulo: 'Preço', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.peca.precoCentavos) },
    {
      titulo: 'Quantidade',
      conteudo: (i) => (
        <CampoNumero
          rotulo={`Quantidade: ${i.peca.descricao}`}
          valor={i.quantidade}
          erro={(i.quantidade ?? 0) > i.peca.disponivel ? `Só há ${i.peca.disponivel} na loja` : null}
          aoMudar={(quantidade) => {
            setItens((lista) => lista.map((x) => (x === i ? { ...x, quantidade } : x)));
          }}
        />
      ),
    },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (i) => (
        <Botao
          tipo="discreto"
          aria-label={`Tirar ${i.peca.descricao}`}
          onClick={() => {
            setItens((lista) => lista.filter((x) => x !== i));
          }}
        >
          Tirar
        </Botao>
      ),
    },
  ];
  return (
    <>
      <div className="cartao">
        {cliente ? (
          <div className="rotinas-linha">
            <span>
              Cliente: <strong>{cliente.nome}</strong> <span className="secundario">{cliente.telefone}</span>
            </span>
            <Botao
              tipo="discreto"
              onClick={() => {
                mudar({ cliente: null });
              }}
            >
              Trocar cliente
            </Botao>
            {cliente.dividaCentavos > 0 && (
              <span className="rotinas-atencao">Deve {formatarDinheiro(cliente.dividaCentavos)} no fiado</span>
            )}
          </div>
        ) : (
          <>
            <BuscaCliente
              aoEscolher={(escolha) => {
                mudar({ cliente: escolha });
              }}
              autoFocus
            />
            <div className="rotinas-linha">
              <Botao
                onClick={() => {
                  setCadastrando(true);
                }}
              >
                Cadastrar cliente novo
              </Botao>
            </div>
          </>
        )}
        <div ref={leitor}>
          <BuscaPeca aoEscolher={incluir} rotulo="Peças que o cliente vai levar" />
        </div>
      </div>
      {cadastrando && (
        <DialogoCliente
          cliente={null}
          aoFechar={() => {
            setCadastrando(false);
          }}
          aoSalvar={(id, nome) => {
            mudar({ cliente: { id, nome, telefone: null, dividaCentavos: 0, creditoCentavos: 0 } });
            setCadastrando(false);
          }}
        />
      )}
      {itens.length > 0 && (
        <>
          <div className="rotinas-tabela-campos">
            <Tabela rotulo="Peças escolhidas" linhas={itens} colunas={colunas} chave={(i) => i.peca.variacaoId} />
          </div>
          <p className="rotinas-total">
            {plural(
              itens.reduce((s, i) => s + (i.quantidade ?? 0), 0),
              'peça',
              'peças',
            )}
            , {formatarDinheiro(total)}
          </p>
        </>
      )}
      <div className="cartao">
        <Formulario
          textoSalvar="Gravar saída"
          aoCancelar={() => {
            esquecer(GUARDADO);
            void navegar('/rotinas/condicional');
          }}
          aoSalvar={async () => {
            const id = await chamar('rotinas.condicional.criar', {
              pedido,
              // Sem cliente, o serviço responde pedindo para escolher.
              clienteId: cliente?.id ?? (null as unknown as number),
              vendedorId,
              retornoPrevisto: retorno,
              observacao,
              itens: itens.map((i) => ({ variacaoId: i.peca.variacaoId, quantidade: i.quantidade ?? 0 })),
            });
            esquecer(GUARDADO);
            avisos.sucesso(`Condicional nº ${id} gravada. Agora gere o comprovante para o cliente assinar.`);
            void navegar(`/rotinas/condicional/${id}`, { replace: true });
          }}
        >
          <div className="campos-lado-a-lado">
            <CampoData
              rotulo="Devolver até"
              nome="retornoPrevisto"
              valor={retorno}
              aoMudar={(novo) => {
                mudar({ retorno: novo });
              }}
            />
            <CampoSelecao
              rotulo="Vendedor"
              nome="vendedorId"
              vazio={vendedores.dados?.length ? 'Escolha…' : 'Sem vendedor'}
              opcoes={(vendedores.dados ?? []).map((v) => ({ valor: v.id, rotulo: v.nome }))}
              valor={vendedorId}
              aoMudar={(novo) => {
                mudar({ vendedorId: novo });
              }}
            />
          </div>
          <CampoTexto
            rotulo="Observação"
            nome="observacao"
            valor={observacao}
            aoMudar={(novo) => {
              mudar({ observacao: novo });
            }}
          />
        </Formulario>
      </div>
    </>
  );
}
