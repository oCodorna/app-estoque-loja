import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { formatarDia, somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AcoesDoFormulario,
  AvisoFixo,
  Botao,
  BuscaCliente,
  BuscaPeca,
  CampoCaixa,
  CampoData,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  ComPapel,
  EstadoErro,
  EstadoVazio,
  Formulario,
  Icone,
  LinhaDePeca,
  Numeros,
  Pagina,
  Papel,
  Situacao,
  Tabela,
  TotalDoPapel,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { esquecer, useGuardado, usePecasDeAgora } from '../../../tela/guardado';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ClienteResumo, Peca } from '../../comum/contrato';
import { useLerPeca } from '../../estoque/tela/ler-peca';
import { DialogoCliente } from '../../vendas/tela/FormularioCliente';
import type { CondicionalResumo } from '../contrato';
import { hojeNaTela, novoPedido, plural } from './comuns';
import { semGravarComEnter } from './condicional-fiado';

const COLUNAS: Coluna<CondicionalResumo>[] = [
  { titulo: 'Nº', ordenarPor: (c) => c.id, conteudo: (c) => <span className="secundario">{c.id}</span> },
  {
    titulo: 'Cliente',
    ordenarPor: (c) => c.clienteNome,
    conteudo: (c) => (
      <span className="rotinas-pessoa">
        <b>{c.clienteNome}</b>
        {c.telefone && <small>{c.telefone}</small>}
      </span>
    ),
  },
  {
    titulo: 'Devolver até',
    ordenarPor: (c) => c.retornoPrevisto,
    // "Com o cliente" é o normal e não aparece: só o que foge dele.
    conteudo: (c) => (
      <span className="rotinas-prazo">
        {formatarDia(c.retornoPrevisto)}
        {c.diasAtraso > 0 && <Situacao nivel="erro">Atrasada {plural(c.diasAtraso, 'dia', 'dias')}</Situacao>}
        {c.status === 'encerrada' && <Situacao nivel="certo">Encerrada</Situacao>}
        {c.status === 'cancelada' && <Situacao>Cancelada</Situacao>}
      </span>
    ),
  },
  {
    titulo: 'Peças com o cliente',
    alinhar: 'direita',
    ordenarPor: (c) => c.pecasPendentes,
    conteudo: (c) => (c.pecasPendentes > 0 ? c.pecasPendentes : <span className="secundario">—</span>),
  },
  {
    titulo: 'Valor',
    alinhar: 'direita',
    ordenarPor: (c) => c.valorPendenteCentavos,
    conteudo: (c) => (c.valorPendenteCentavos > 0 ? <b>{formatarDinheiro(c.valorPendenteCentavos)}</b> : <span className="secundario">—</span>),
  },
];

export function TelaCondicionais() {
  const navegar = useNavigate();
  const [endereco] = useSearchParams();
  const [todas, setTodas] = useState(false);
  const [soAtrasadas, setSoAtrasadas] = useState(endereco.get('mostrar') === 'atrasadas');
  const lista = useConsulta('rotinas.condicional.listar', { situacao: todas ? 'todas' : 'abertas' });
  const abertas = lista.dados?.filter((c) => c.status === 'aberta') ?? [];
  const atrasadas = abertas.filter((c) => c.diasAtraso > 0).length;
  const nova = (
    <Botao tipo="principal" onClick={() => void navegar('/rotinas/condicional/nova')}>
      <Icone nome="mais" /> Nova condicional
    </Botao>
  );
  return (
    <Pagina titulo="Condicional" descricao="Peças que o cliente levou para provar em casa." acoes={nova}>
      {lista.erro && <EstadoErro aoTentarDeNovo={lista.recarregar}>{lista.erro}</EstadoErro>}
      {abertas.length > 0 && (
        <Numeros
          itens={[
            {
              rotulo: 'Passaram do prazo',
              valor: atrasadas,
              alerta: atrasadas > 0,
              detalhe: atrasadas > 0 ? 'Ligue para o cliente ou combine outro dia' : 'Todas em dia',
            },
            { rotulo: 'Peças com clientes', valor: abertas.reduce((s, c) => s + c.pecasPendentes, 0), detalhe: `em ${plural(abertas.length, 'condicional', 'condicionais')}` },
            { rotulo: 'Valor das peças', valor: formatarDinheiro(abertas.reduce((s, c) => s + c.valorPendenteCentavos, 0)) },
          ]}
        />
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
  const [cadastrando, setCadastrando] = useState<string | null>(null);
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
  const lerPeca = useLerPeca(incluir);
  useLeitorNaQuantidade((codigo) => {
    focarLeitor(leitor);
    lerPeca(codigo);
  });
  const total = itens.reduce((s, i) => s + (i.quantidade ?? 0) * i.peca.precoCentavos, 0);
  const pecas = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
  const colunas: Coluna<Escolhida>[] = [
    {
      titulo: 'Peça',
      conteudo: ({ peca }) => (
        <LinhaDePeca
          nome={peca.descricao}
          detalhe={`${formatarDinheiro(peca.precoCentavos)} cada`}
          corHex={peca.corHex}
          foto={peca.miniatura}
          tamanho={peca.tamanhoNome}
        />
      ),
    },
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
    { titulo: 'Valor', alinhar: 'direita', conteudo: (i) => <b>{formatarDinheiro((i.quantidade ?? 0) * i.peca.precoCentavos)}</b> },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (i) => (
        <Botao
          tipo="discreto"
          className="rotinas-tirar"
          aria-label={`Tirar ${i.peca.descricao}`}
          title="Tirar"
          onClick={() => {
            setItens((lista) => lista.filter((x) => x !== i));
          }}
        >
          <Icone nome="fechar" tamanho={18} />
        </Botao>
      ),
    },
  ];
  const papel = (
    <Papel
      rotulo="Condicional"
      pe={
        <>
          <TotalDoPapel rotulo={plural(pecas, 'peça', 'peças')}>{formatarDinheiro(total)}</TotalDoPapel>
          <AcoesDoFormulario />
        </>
      }
    >
      {cliente ? (
        <div className="rotinas-escolhido">
          <div>
            <span className="secundario">Cliente</span>
            <strong>{cliente.nome}</strong>
            {cliente.telefone && <span className="secundario">{cliente.telefone}</span>}
            {cliente.dividaCentavos > 0 && <Situacao nivel="atencao">Deve {formatarDinheiro(cliente.dividaCentavos)} no fiado</Situacao>}
          </div>
          <Botao
            tipo="discreto"
            onClick={() => {
              mudar({ cliente: null });
            }}
          >
            Trocar cliente
          </Botao>
        </div>
      ) : (
        <div className="rotinas-escolher" onKeyDown={semGravarComEnter}>
          <BuscaCliente
            aoEscolher={(escolha) => {
              mudar({ cliente: escolha });
            }}
            aoCadastrar={setCadastrando}
            autoFocus
          />
        </div>
      )}
      <hr className="rotinas-corte" />
      <div className="rotinas-campo-em-linha rotinas-combinado" onKeyDown={semGravarComEnter}>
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
      <div onKeyDown={semGravarComEnter}>
        <CampoTexto
          rotulo="Observação"
          nome="observacao"
          valor={observacao}
          aoMudar={(novo) => {
            mudar({ observacao: novo });
          }}
        />
      </div>
    </Papel>
  );
  return (
    <>
      <Formulario
        textoSalvar="Gravar saída"
        acoesNoPapel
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
        <ComPapel
          papel={papel}
          topo={
            <div ref={leitor} className="rotinas-leitor" onKeyDown={semGravarComEnter}>
              <BuscaPeca aoEscolher={incluir} rotulo="Peças que o cliente vai levar" />
            </div>
          }
        >
          {itens.length > 0 ? (
            <div className="rotinas-tabela-campos rotinas-saida-pecas" onKeyDown={semGravarComEnter}>
              <Tabela rotulo="Peças escolhidas" linhas={itens} colunas={colunas} chave={(i) => i.peca.variacaoId} />
            </div>
          ) : (
            <EstadoVazio titulo="Nenhuma peça escolhida.">Passe o leitor na etiqueta ou digite o nome da peça.</EstadoVazio>
          )}
        </ComPapel>
      </Formulario>
      {/* Fora do formulário da condicional: salvar o cliente não grava a saída. */}
      {cadastrando !== null && (
        <DialogoCliente
          cliente={null}
          nomeInicial={cadastrando}
          aoFechar={() => {
            setCadastrando(null);
          }}
          aoSalvar={(id, nome) => {
            mudar({ cliente: { id, nome, telefone: null, dividaCentavos: 0, creditoCentavos: 0 } });
            setCadastrando(null);
          }}
        />
      )}
    </>
  );
}
