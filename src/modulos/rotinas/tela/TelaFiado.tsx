import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { formatarDia, somarMeses } from '../../../compartilhado/datas';
import { formatarDinheiro, formatarValor, lerDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  BuscaCliente,
  CampoCaixa,
  CampoData,
  CampoDinheiro,
  CampoNumero,
  CampoTexto,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ClienteResumo } from '../../comum/contrato';
import { DialogoCliente } from '../../vendas/tela/FormularioCliente';
import type { Devedor } from '../contrato';
import { Cartao, hojeNaTela, novoPedido, plural, Prazo } from './comuns';

const iniciais = (nome: string) => {
  const partes = nome.trim().split(/\s+/);
  return `${partes[0]?.charAt(0) ?? ''}${partes.length > 1 ? (partes.at(-1)?.charAt(0) ?? '') : ''}`.toUpperCase();
};

const COLUNAS: Coluna<Devedor>[] = [
  {
    titulo: 'Cliente',
    ordenarPor: (d) => d.nome,
    conteudo: (d) => (
      <span className="rotinas-cliente">
        <span className="rotinas-iniciais" aria-hidden="true">
          {iniciais(d.nome)}
        </span>
        <span>
          <b>{d.nome}</b>
          <span className="secundario rotinas-telefone">{d.telefone}</span>
        </span>
      </span>
    ),
  },
  {
    titulo: 'Atrasado',
    alinhar: 'direita',
    ordenarPor: (d) => d.atrasadoCentavos,
    conteudo: (d) =>
      d.atrasadoCentavos > 0 ? (
        <span className="rotinas-atraso">
          <Prazo diasAtraso={d.diasAtraso}>
            <span>{formatarDinheiro(d.atrasadoCentavos)}</span>
          </Prazo>
        </span>
      ) : (
        '—'
      ),
  },
  {
    titulo: 'Deve no total',
    alinhar: 'direita',
    ordenarPor: (d) => d.abertoCentavos,
    conteudo: (d) => (d.abertoCentavos > 0 ? <b className="rotinas-deve">{formatarDinheiro(d.abertoCentavos)}</b> : <span className="rotinas-ok">Quitado</span>),
  },
  {
    titulo: 'Próximo vencimento',
    ordenarPor: (d) => d.proximoVencimento ?? '9999',
    conteudo: (d) => (d.proximoVencimento ? formatarDia(d.proximoVencimento) : '—'),
  },
];

export function TelaFiado() {
  const navegar = useNavigate();
  const [endereco] = useSearchParams();
  const [incluirQuitados, setIncluirQuitados] = useState(false);
  const [soAtrasados, setSoAtrasados] = useState(endereco.get('mostrar') === 'atrasados');
  const [dialogo, setDialogo] = useState<'divida' | 'encargos' | null>(null);
  const lista = useConsulta('rotinas.fiado.devedores', { incluirQuitados });
  const todos = lista.dados ?? [];
  const atrasados = todos.filter((d) => d.atrasadoCentavos > 0);
  const devendo = todos.filter((d) => d.abertoCentavos > 0);
  const totalAberto = devendo.reduce((s, d) => s + d.abertoCentavos, 0);
  const totalAtrasado = atrasados.reduce((s, d) => s + d.atrasadoCentavos, 0);
  const fechar = () => {
    setDialogo(null);
  };
  return (
    <Pagina
      titulo="Fiado"
      descricao="Quem está devendo e o que já venceu. Abra o cliente para receber."
      acoes={
        <>
          <Botao
            onClick={() => {
              setDialogo('encargos');
            }}
          >
            <Icone nome="porcento" /> Multa e juros
          </Botao>
          <Botao
            onClick={() => {
              setDialogo('divida');
            }}
          >
            <Icone nome="fiado" /> Lançar dívida do caderno
          </Botao>
        </>
      }
    >
      {lista.erro && <AvisoFixo nivel="erro">{lista.erro}</AvisoFixo>}
      <div className="rotinas-cartoes">
        <Cartao
          rotulo="Todos que devem"
          valor={formatarDinheiro(totalAberto)}
          detalhe={plural(devendo.length, 'cliente', 'clientes')}
          escolhido={!soAtrasados}
          aoEscolher={() => {
            setSoAtrasados(false);
          }}
        />
        <Cartao
          rotulo="Atrasado"
          alerta={atrasados.length > 0}
          valor={formatarDinheiro(totalAtrasado)}
          detalhe={plural(atrasados.length, 'cliente', 'clientes')}
          escolhido={soAtrasados}
          aoEscolher={() => {
            setSoAtrasados(true);
          }}
        />
        {totalAberto > 0 && (
          <div className="rotinas-proporcao">
            <p>
              <b>{Math.round((totalAtrasado / totalAberto) * 100)}%</b> do que falta receber já venceu
            </p>
            <span aria-hidden="true">
              <i style={{ width: `${Math.min(1, totalAtrasado / totalAberto) * 100}%` }} />
            </span>
            <p className="rotinas-proporcao-legenda">
              <span>Atrasado</span>
              <span>Em dia: {formatarDinheiro(Math.max(0, totalAberto - totalAtrasado))}</span>
            </p>
          </div>
        )}
      </div>
      <Tabela
        rotulo="Clientes no fiado"
        linhas={lista.dados && (soAtrasados ? atrasados : todos)}
        carregando={lista.carregando}
        colunas={COLUNAS}
        chave={(d) => d.clienteId}
        textoBusca={(d) => `${d.nome} ${d.telefone ?? ''}`}
        dicaBusca="Buscar cliente"
        aoAbrir={(d) => void navegar(`/rotinas/fiado/${d.clienteId}`)}
        extra={<CampoCaixa rotulo="Mostrar quem já quitou" marcado={incluirQuitados} aoMudar={setIncluirQuitados} />}
        vazio={
          <EstadoVazio titulo={soAtrasados ? 'Ninguém está atrasado.' : 'Ninguém está devendo.'}>
            As vendas no fiado aparecem aqui sozinhas.
          </EstadoVazio>
        }
      />
      {dialogo === 'encargos' && <DialogoEncargos aoFechar={fechar} />}
      {dialogo === 'divida' && (
        <DialogoDivida
          aoFechar={fechar}
          aoGravar={(clienteId) => void navegar(`/rotinas/fiado/${clienteId}`)}
        />
      )}
    </Pagina>
  );
}

function DialogoEncargos({ aoFechar }: { aoFechar: () => void }) {
  const config = useConsulta('configuracoes.loja.ler');
  return (
    <Dialogo titulo="Multa e juros do fiado atrasado" aoFechar={aoFechar}>
      {config.erro && <p role="alert">{config.erro}</p>}
      {config.dados && (
        <FormularioEncargos
          multaInicial={config.dados['crediario.multa_pontos']}
          jurosInicial={config.dados['crediario.juros_mes_pontos']}
          aoFechar={aoFechar}
        />
      )}
    </Dialogo>
  );
}

/** "2" ou "2,5" → centésimos de por cento. A conta é a mesma dos centavos. */
function CampoPorcento({ rotulo, ajuda, valor, aoMudar }: { rotulo: string; ajuda: string; valor: string; aoMudar: (v: string) => void }) {
  const lido = lerDinheiro(valor);
  const ruim = valor.trim() !== '' && (lido === null || lido < 0 || lido > 10_000);
  return <CampoTexto rotulo={rotulo} ajuda={ajuda} valor={valor} aoMudar={aoMudar} erro={ruim ? 'Digite um número como 2 ou 2,5.' : null} />;
}

function FormularioEncargos({ multaInicial, jurosInicial, aoFechar }: { multaInicial: number; jurosInicial: number; aoFechar: () => void }) {
  const [multa, setMulta] = useState(formatarValor(multaInicial));
  const [juros, setJuros] = useState(formatarValor(jurosInicial));
  const avisos = useAvisos();
  const ler = (texto: string) => (texto.trim() === '' ? 0 : (lerDinheiro(texto) ?? -1));
  return (
    <Formulario
      aoCancelar={aoFechar}
      aoSalvar={async () => {
        const valores = { 'crediario.multa_pontos': ler(multa), 'crediario.juros_mes_pontos': ler(juros) };
        if (Object.values(valores).some((v) => v < 0 || v > 10_000)) return; // a mensagem já está no campo
        await chamar('configuracoes.loja.gravar', valores);
        avisos.sucesso(multa === '' && juros === '' ? 'A loja não cobra multa nem juros.' : 'Multa e juros salvos.');
        aoFechar();
      }}
    >
      <p>Deixe zero para não cobrar. O valor aparece como sugestão na hora de receber, e você pode mudar ou tirar.</p>
      <div className="campos-lado-a-lado">
        <CampoPorcento rotulo="Multa (%)" ajuda="Uma vez, quando atrasa" valor={multa} aoMudar={setMulta} />
        <CampoPorcento rotulo="Juros ao mês (%)" ajuda="Contados por dia de atraso" valor={juros} aoMudar={setJuros} />
      </div>
    </Formulario>
  );
}

function DialogoDivida({ aoFechar, aoGravar }: { aoFechar: () => void; aoGravar: (clienteId: number) => void }) {
  const [pedido] = useState(novoPedido);
  const [cliente, setCliente] = useState<ClienteResumo | null>(null);
  const [valor, setValor] = useState<number | null>(null);
  const [parcelas, setParcelas] = useState<number | null>(1);
  const [vencimento, setVencimento] = useState(() => somarMeses(hojeNaTela(), 1));
  const [observacao, setObservacao] = useState('');
  const [cadastrando, setCadastrando] = useState(false);
  const avisos = useAvisos();
  return (
    <>
      <Dialogo titulo="Lançar dívida do caderno" aoFechar={aoFechar} largo>
        <div className="rotinas-secao">
          <p>Para dívida antiga, de antes de usar o programa. Venda nova no fiado é feita na tela de vender.</p>
          {cliente ? (
            <p>
              Cliente: <strong>{cliente.nome}</strong>{' '}
              <Botao
                tipo="discreto"
                onClick={() => {
                  setCliente(null);
                }}
              >
                Trocar cliente
              </Botao>
            </p>
          ) : (
            <>
              <BuscaCliente aoEscolher={setCliente} autoFocus />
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
          <Formulario
            aoCancelar={aoFechar}
            textoSalvar="Lançar dívida"
            aoSalvar={async () => {
              await chamar('rotinas.fiado.lancarDivida', {
                pedido,
                clienteId: cliente?.id ?? (null as unknown as number),
                valorCentavos: valor ?? (null as unknown as number),
                parcelas: parcelas ?? 0,
                primeiroVencimento: vencimento,
                observacao,
              });
              avisos.sucesso('Dívida lançada.');
              aoGravar(cliente?.id ?? 0);
            }}
          >
            <div className="campos-lado-a-lado">
              <CampoDinheiro rotulo="Valor total que falta pagar" nome="valorCentavos" valor={valor} aoMudar={setValor} />
              <CampoNumero rotulo="Parcelas" nome="parcelas" valor={parcelas} aoMudar={setParcelas} />
              <CampoData rotulo="Primeiro vencimento" nome="primeiroVencimento" valor={vencimento} aoMudar={setVencimento} />
            </div>
            <CampoTexto rotulo="Observação" nome="observacao" valor={observacao} aoMudar={setObservacao} />
          </Formulario>
        </div>
      </Dialogo>
      {/* Ao lado, não dentro: Esc no cadastro não fecha a dívida que está sendo lançada. */}
      {cadastrando && (
        <DialogoCliente
          cliente={null}
          aoFechar={() => {
            setCadastrando(false);
          }}
          aoSalvar={(id, nome) => {
            setCliente({ id, nome, telefone: null, dividaCentavos: 0, creditoCentavos: 0 });
            setCadastrando(false);
          }}
        />
      )}
    </>
  );
}
