import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  AvisoFixo,
  Botao,
  BuscaPeca,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  Miniatura,
  Pagina,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { chamar, mensagemDoErro, useConsulta } from '../../../tela/ponte';
import type { PecaContada } from '../contrato';
import { CampoContagem } from './CampoContagem';
import { apitar, CampoLeitor, plural, useAcao } from './comuns';
import './contas-balanco.css';
import { corNaDescricao, PecaDoBalanco, useCoresDaLoja, type CoresDaLoja } from './pecas-do-balanco';

interface Alvo {
  variacaoId: number;
  descricao: string;
  quantidade: number | null;
}

const colunas = (cores: CoresDaLoja): Coluna<PecaContada>[] => [
  {
    titulo: 'Peça',
    ordenarPor: (p) => p.descricao,
    conteudo: (p) => (
      <PecaDoBalanco
        descricao={p.descricao}
        cores={cores}
        detalhe={p.recontar ? <Situacao nivel="atencao">Contar de novo</Situacao> : p.codigoBarras}
      />
    ),
  },
  { titulo: 'Contadas', alinhar: 'direita', ordenarPor: (p) => p.quantidade, conteudo: (p) => <b className="rotinas-contagem-quantas">{p.quantidade}</b> },
];

type Leitura = { peca: PecaContada } | { erro: string };

/** A última leitura, para ser lida de longe, com a peça na mão. Sem animação: a próxima pode vir em seguida. */
function UltimaLeitura({ leitura, cores }: { leitura: Leitura | null; cores: CoresDaLoja }) {
  if (!leitura) {
    return (
      <div className="rotinas-ultima rotinas-ultima-espera">
        <Icone nome="codigo" tamanho={72} />
        <p>A última peça lida aparece aqui.</p>
      </div>
    );
  }
  if ('erro' in leitura) {
    return (
      <div className="rotinas-ultima rotinas-ultima-erro">
        <Icone nome="alerta" tamanho={72} />
        <p className="rotinas-ultima-nome">{leitura.erro}</p>
      </div>
    );
  }
  const { peca } = leitura;
  return (
    <div className={peca.recontar ? 'rotinas-ultima rotinas-ultima-atencao' : 'rotinas-ultima'}>
      <div className="rotinas-ultima-numero">
        <Miniatura nome={peca.descricao} corHex={corNaDescricao(peca.descricao, cores)} lado={168} />
        <p>
          <strong>{peca.quantidade}</strong>
          <span>{peca.quantidade === 1 ? 'contada' : 'contadas'}</span>
        </p>
      </div>
      <p className="rotinas-ultima-nome">{peca.descricao}</p>
      {peca.recontar && <p>O estoque desta peça mudou depois de contada. Conte todas de novo e digite a quantidade.</p>}
    </div>
  );
}

export function TelaContagem() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const leitor = useLeitorNaTela<HTMLDivElement>();
  const balanco = useConsulta('rotinas.balanco.obter', { id });
  const cores = useCoresDaLoja();
  const [ultima, setUltima] = useState<Leitura | null>(null);
  const [digitando, setDigitando] = useState<Alvo | null>(null);
  const b = balanco.dados;
  // Contagem guardada: o cursor volta para onde a pessoa está trabalhando. Quem procura pelo nome continua na busca; nos outros
  // casos vai para o leitor. Etiqueta lida na busca também soma 1.
  const guardou = useRef(false);
  const busca = useRef<HTMLDivElement>(null);
  const peloNome = useRef(false);
  useEffect(() => {
    if (digitando || !guardou.current) return;
    guardou.current = false;
    focarLeitor(peloNome.current ? busca : leitor);
  }, [digitando, leitor]);

  const ler = async (codigo: string) => {
    try {
      const peca = await chamar('rotinas.balanco.contarCodigo', { id, codigo });
      setUltima({ peca });
      if (peca.recontar) apitar();
      balanco.recarregar();
    } catch (erro) {
      setUltima({ erro: mensagemDoErro(erro) });
      apitar();
    }
  };
  // Uma de cada vez, na ordem em que foram lidas.
  const filaDaBusca = useRef<Promise<void>>(Promise.resolve());
  const cancelar = () =>
    acao.executar(async () => {
      const sim = await confirmar({
        titulo: 'Cancelar este balanço?',
        mensagem: 'A contagem é descartada e o estoque continua como está. Não dá para desfazer. Para continuar outro dia, use “Parar por agora”.',
        confirmar: 'Cancelar balanço',
        perigo: true,
      });
      if (!sim) return;
      await chamar('rotinas.balanco.cancelar', { id });
      avisos.sucesso('Balanço cancelado. O estoque não mudou.');
      void navegar('/rotinas/balanco');
    });

  if (!b) {
    return (
      <Pagina titulo="Balanço" acoes={<Botao onClick={() => void navegar('/rotinas/balanco')}><Icone nome="direita" className="rotinas-seta-volta" />Voltar à lista</Botao>}>
        {balanco.erro && <AvisoFixo nivel="erro">{balanco.erro}</AvisoFixo>}
      </Pagina>
    );
  }
  if (b.status !== 'em_andamento') {
    return (
      <Pagina titulo={`Balanço nº ${id}`}>
        <EstadoVazio
          titulo="Este balanço já terminou."
          acao={<Botao onClick={() => void navegar(`/rotinas/balanco/${id}/revisao`)}>Ver o resultado</Botao>}
        />
      </Pagina>
    );
  }
  const recontar = b.contagens.filter((p) => p.recontar);
  // As que pedem nova contagem primeiro; no resto, a mais recente em cima.
  const contagens = [...recontar, ...b.contagens.filter((p) => !p.recontar)];
  const modelos = b.modelosContados + b.naoContados;
  return (
    <Pagina
      titulo={`Contagem: ${b.descricao}`}
      acoes={
        <>
          <Botao tipo="discreto" disabled={acao.ocupado} onClick={() => void cancelar()}>
            Cancelar balanço
          </Botao>
          <Botao
            onClick={() => {
              avisos.sucesso('A contagem está guardada. Continue quando quiser.');
              void navegar('/rotinas/balanco');
            }}
          >
            Parar por agora
          </Botao>
          <Botao tipo="principal" onClick={() => void navegar(`/rotinas/balanco/${id}/revisao`)}>
            <Icone nome="certo" />
            Conferir e terminar
          </Botao>
        </>
      }
    >
      {balanco.erro && <AvisoFixo nivel="erro">{balanco.erro}</AvisoFixo>}
      <div className="rotinas-contagem">
        <div className="rotinas-contagem-leitura">
          <div className="rotinas-contagem-campo" ref={leitor}>
            <CampoLeitor rotulo="Passe o leitor em cada peça" aoLer={ler} autoFocus />
          </div>
          <div className="rotinas-contagem-palco" aria-live="assertive">
            <UltimaLeitura leitura={ultima} cores={cores} />
          </div>
          <div className="rotinas-andamento">
            <p>
              <span>Peças contadas</span> <b>{b.pecasContadas}</b>
            </p>
            <p>
              <span>Falta contar</span> <b>{b.naoContados}</b> <small>{b.naoContados === 1 ? 'tamanho e cor' : 'tamanhos e cores'}</small>
            </p>
            <span className="rotinas-andamento-barra" aria-hidden="true">
              <i style={{ width: `${modelos === 0 ? 0 : (100 * b.modelosContados) / modelos}%` }} />
            </span>
          </div>
        </div>
        <div className="rotinas-contagem-lista">
          <div
            ref={busca}
            onKeyDownCapture={(e) => {
              if (e.key === 'Enter' && e.target instanceof HTMLInputElement) peloNome.current = !/^\d{6,}$/.test(e.target.value.trim());
            }}
            onClickCapture={() => {
              peloNome.current = true;
            }}
          >
            <BuscaPeca
              rotulo="Peça sem etiqueta, ou para digitar a quantidade"
              aoLerEtiqueta={(codigo) => {
                filaDaBusca.current = filaDaBusca.current.then(() => ler(codigo));
              }}
              aoEscolher={(p) => {
                // Leitura que chegou com a janela da anterior aberta não pode tomar o lugar dela.
                if (digitando) {
                  apitar();
                  avisos.erro(`Guarde primeiro a contagem de ${digitando.descricao}. Depois passe ${p.descricao} de novo.`);
                  return;
                }
                setDigitando({
                  variacaoId: p.variacaoId,
                  descricao: p.descricao,
                  quantidade: b.contagens.find((c) => c.variacaoId === p.variacaoId)?.quantidade ?? null,
                });
              }}
            />
          </div>
          {recontar.length > 0 && (
            <p className="rotinas-contagem-recontar">
              <b>Contar de novo: {plural(recontar.length, 'peça', 'peças')}.</b> O estoque mudou depois de contar. Toque na peça e digite quantas há.
            </p>
          )}
          <Tabela
            rotulo="Já contadas"
            linhas={contagens}
            carregando={balanco.carregando}
            colunas={colunas(cores)}
            chave={(p) => p.variacaoId}
            textoBusca={contagens.length > 8 ? (p) => `${p.descricao} ${p.codigoBarras}` : undefined}
            dicaBusca="Buscar nas já contadas"
            aoAbrir={(p) => {
              peloNome.current = false;
              setDigitando(p);
            }}
            vazio={<EstadoVazio titulo="Nenhuma peça contada ainda.">Peça que está com cliente em condicional não entra na conta.</EstadoVazio>}
          />
        </div>
      </div>
      {digitando && (
        <DigitarQuantidade
          balancoId={id}
          alvo={digitando}
          corHex={corNaDescricao(digitando.descricao, cores)}
          jaContada={b.contagens.some((c) => c.variacaoId === digitando.variacaoId)}
          aoFechar={() => {
            setDigitando(null);
          }}
          aoGravar={(peca) => {
            guardou.current = true;
            setDigitando(null);
            setUltima(peca && { peca });
            balanco.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

/** Um tamanho e cor com tanta peça é raro numa loja: pode ser um pedaço de código de barras. */
const QUANTIDADE_INCOMUM = 100;

function DigitarQuantidade({
  balancoId,
  alvo,
  corHex,
  jaContada,
  aoFechar,
  aoGravar,
}: {
  balancoId: number;
  alvo: Alvo;
  corHex: string | null;
  jaContada: boolean;
  aoFechar: () => void;
  aoGravar: (peca: PecaContada | null) => void;
}) {
  const [quantidade, setQuantidade] = useState(alvo.quantidade);
  const { variacaoId } = alvo;
  const acao = useAcao();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  return (
    <Dialogo titulo={alvo.descricao} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar="Guardar contagem"
        aoSalvar={async () => {
          if (quantidade !== null && quantidade >= QUANTIDADE_INCOMUM && quantidade !== alvo.quantidade) {
            const sim = await confirmar({
              titulo: `São mesmo ${quantidade} peças?`,
              mensagem: `É muita peça para um tamanho e cor só: ${alvo.descricao}. Confira se o leitor não escreveu no campo.`,
              confirmar: `Sim, são ${quantidade}`,
            });
            if (!sim) return;
          }
          aoGravar(
            await chamar('rotinas.balanco.definirQuantidade', {
              id: balancoId,
              variacaoId,
              quantidade: quantidade ?? (null as unknown as number),
            }),
          );
        }}
      >
        <div className="rotinas-quantas">
          <Miniatura nome={alvo.descricao} corHex={corHex} lado={112} />
          <CampoContagem
            rotulo="Quantas há na loja agora"
            nome="quantidade"
            ajuda={jaContada ? 'Vale no lugar do que já tinha sido contado.' : 'Conte todas as que estão na loja.'}
            valor={quantidade}
            aoMudar={setQuantidade}
            aoLerCodigo={() => {
              apitar();
              avisos.erro(`A leitura não foi contada. Guarde primeiro a contagem de ${alvo.descricao} e depois passe a peça de novo.`);
            }}
          />
        </div>
        {jaContada && (
          <div>
            <Botao
              tipo="discreto"
              disabled={acao.ocupado}
              onClick={() =>
                void acao.executar(async () => {
                  await chamar('rotinas.balanco.apagarContagem', { id: balancoId, variacaoId });
                  aoGravar(null);
                })
              }
            >
              Apagar a contagem desta peça
            </Botao>
          </div>
        )}
      </Formulario>
    </Dialogo>
  );
}
