import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  AvisoFixo,
  Botao,
  BuscaPeca,
  CampoNumero,
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, mensagemDoErro, useConsulta } from '../../../tela/ponte';
import type { PecaContada } from '../contrato';
import { apitar, CampoLeitor, Cartao, useAcao } from './comuns';

interface Alvo {
  variacaoId: number;
  descricao: string;
  quantidade: number | null;
}

const COLUNAS: Coluna<PecaContada>[] = [
  {
    titulo: 'Peça',
    ordenarPor: (p) => p.descricao,
    conteudo: (p) => (
      <>
        {p.descricao} {p.recontar && <span className="rotinas-atrasado">Contar de novo</span>}
      </>
    ),
  },
  { titulo: 'Código', conteudo: (p) => p.codigoBarras },
  { titulo: 'Contadas', alinhar: 'direita', ordenarPor: (p) => p.quantidade, conteudo: (p) => p.quantidade },
];

export function TelaContagem() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const balanco = useConsulta('rotinas.balanco.obter', { id });
  const [ultima, setUltima] = useState<{ peca: PecaContada } | { erro: string } | null>(null);
  const [digitando, setDigitando] = useState<Alvo | null>(null);
  const b = balanco.dados;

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
      <Pagina titulo="Balanço" acoes={<Botao onClick={() => void navegar('/rotinas/balanco')}>Voltar à lista</Botao>}>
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
  const recontar = b.contagens.filter((p) => p.recontar).length;
  return (
    <Pagina
      titulo={`Contagem: ${b.descricao}`}
      acoes={
        <>
          <Botao disabled={acao.ocupado} onClick={() => void cancelar()}>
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
            Conferir e terminar
          </Botao>
        </>
      }
    >
      {balanco.erro && <AvisoFixo nivel="erro">{balanco.erro}</AvisoFixo>}
      <div className="cartao">
        <CampoLeitor rotulo="Passe o leitor em cada peça" ajuda="Cada leitura soma uma peça. Tudo fica guardado na hora." aoLer={ler} autoFocus />
        <div aria-live="assertive">
          {ultima && 'erro' in ultima && <div className="rotinas-leitura rotinas-leitura-erro">{ultima.erro}</div>}
          {ultima && 'peca' in ultima && (
            <div className={ultima.peca.recontar ? 'rotinas-leitura rotinas-leitura-erro' : 'rotinas-leitura'}>
              <span>
                {ultima.peca.descricao}
                {ultima.peca.recontar && (
                  <> — o estoque desta peça mudou no meio da contagem. Conte todas de novo e digite a quantidade.</>
                )}
              </span>
              <strong>{ultima.peca.quantidade}</strong>
            </div>
          )}
        </div>
        <BuscaPeca
          rotulo="Peça sem etiqueta, ou para digitar a quantidade"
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
      <div className="rotinas-cartoes">
        <Cartao rotulo="Peças contadas" valor={String(b.pecasContadas)} detalhe={`${b.modelosContados} tamanhos e cores`} />
        <Cartao rotulo="Falta contar" valor={String(b.naoContados)} detalhe="tamanhos e cores com estoque" />
        {recontar > 0 && <Cartao rotulo="Contar de novo" valor={String(recontar)} alerta detalhe="mudaram no meio da contagem" />}
      </div>
      <Tabela
        rotulo="Já contadas"
        linhas={b.contagens}
        carregando={balanco.carregando}
        colunas={COLUNAS}
        chave={(p) => p.variacaoId}
        textoBusca={(p) => `${p.descricao} ${p.codigoBarras}`}
        dicaBusca="Buscar nas já contadas"
        aoAbrir={setDigitando}
        vazio={<EstadoVazio titulo="Nenhuma peça contada ainda.">Peça que está com cliente em condicional não entra na conta.</EstadoVazio>}
      />
      {digitando && (
        <DigitarQuantidade
          balancoId={id}
          alvo={digitando}
          jaContada={b.contagens.some((c) => c.variacaoId === digitando.variacaoId)}
          aoFechar={() => {
            setDigitando(null);
          }}
          aoGravar={(peca) => {
            setDigitando(null);
            setUltima(peca && { peca });
            balanco.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function DigitarQuantidade({
  balancoId,
  alvo,
  jaContada,
  aoFechar,
  aoGravar,
}: {
  balancoId: number;
  alvo: Alvo;
  jaContada: boolean;
  aoFechar: () => void;
  aoGravar: (peca: PecaContada | null) => void;
}) {
  const [quantidade, setQuantidade] = useState(alvo.quantidade);
  const { variacaoId } = alvo;
  return (
    <Dialogo titulo={alvo.descricao} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar="Guardar contagem"
        aoSalvar={async () => {
          aoGravar(
            await chamar('rotinas.balanco.definirQuantidade', {
              id: balancoId,
              variacaoId,
              quantidade: quantidade ?? (null as unknown as number),
            }),
          );
        }}
      >
        <CampoNumero
          rotulo="Quantas há na loja agora"
          nome="quantidade"
          ajuda={jaContada ? 'Vale no lugar do que já tinha sido contado.' : 'Conte todas as que estão na loja.'}
          valor={quantidade}
          aoMudar={setQuantidade}
          autoFocus
        />
        {jaContada && (
          <div>
            <Botao
              tipo="discreto"
              onClick={() => {
                void chamar('rotinas.balanco.apagarContagem', { id: balancoId, variacaoId }).then(() => {
                  aoGravar(null);
                });
              }}
            >
              Apagar a contagem desta peça
            </Botao>
          </div>
        )}
      </Formulario>
    </Dialogo>
  );
}
