import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { TIPOS_LANCAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import {
  AvisoFixo,
  Botao,
  CampoDinheiro,
  CampoTexto,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Tabela,
  useAvisos,
  type NomeIcone,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { CaixaDetalhe, FormaDoCaixa } from '../contrato';
import { BotoesImprimir, Dados, DialogoAbrirCaixa, rotuloForma, SeletorPeriodo, useEnviar, Voltar } from './comum';
import { datasDoPeriodo, periodo, useGuardado } from './guardado';

const diferenca = (centavos: number) =>
  centavos === 0 ? 'Bateu' : `${centavos < 0 ? 'Faltam' : 'Sobram'} ${formatarDinheiro(Math.abs(centavos))}`;

export function TelaCaixa() {
  const situacao = useConsulta('vendas.caixa.situacao');
  const [janela, setJanela] = useState<'abrir' | 'sangria' | 'suprimento' | 'fechar' | null>(null);
  const navegar = useNavigate();
  const fechar = () => {
    setJanela(null);
  };
  const caixa = situacao.dados?.aberto;
  return (
    <Pagina
      titulo="Caixa do dia"
      descricao={caixa ? `Aberto em ${formatarMomento(caixa.abertoEm)}` : undefined}
      acoes={
        <>
          <Voltar para="/vendas/caixa/anteriores">Ver caixas anteriores</Voltar>
          {caixa && (
            <Botao
              tipo="principal"
              onClick={() => {
                setJanela('fechar');
              }}
            >
              Fechar o caixa
            </Botao>
          )}
        </>
      }
    >
      {situacao.erro && <p role="alert">{situacao.erro}</p>}
      {situacao.dados && !caixa && (
        <EstadoVazio
          titulo="O caixa está fechado."
          acao={
            <Botao
              tipo="principal"
              onClick={() => {
                setJanela('abrir');
              }}
            >
              Abrir o caixa
            </Botao>
          }
        >
          Conte o dinheiro da gaveta e abra o caixa para começar a vender.
        </EstadoVazio>
      )}
      {caixa && (
        <>
          {situacao.dados?.esquecido && (
            <AvisoFixo nivel="atencao">
              Este caixa é do dia {formatarDia(caixa.abertoEm)} e ficou aberto. Conte o dinheiro, feche este caixa e abra o de hoje.
            </AvisoFixo>
          )}
          <Gaveta caixa={caixa}>
            <Botao
              onClick={() => {
                setJanela('sangria');
              }}
            >
              <Icone nome="saiu" /> Sangria (tirar dinheiro)
            </Botao>
            <Botao
              onClick={() => {
                setJanela('suprimento');
              }}
            >
              <Icone nome="entrou" /> Suprimento (pôr dinheiro)
            </Botao>
          </Gaveta>
          <Movimento caixa={caixa} />
        </>
      )}
      {janela === 'abrir' && (
        <DialogoAbrirCaixa
          sugestaoCentavos={situacao.dados?.sugestaoTrocoCentavos ?? null}
          aoFechar={fechar}
          aoAbrir={() => {
            fechar();
            situacao.recarregar();
          }}
        />
      )}
      {(janela === 'sangria' || janela === 'suprimento') && (
        <DialogoLancar
          tipo={janela}
          aoFechar={fechar}
          aoLancar={() => {
            fechar();
            situacao.recarregar();
          }}
        />
      )}
      {janela === 'fechar' && caixa && (
        <DialogoFechar caixa={caixa} aoFechar={fechar} aoConcluir={() => void navegar(`/vendas/caixa/${caixa.id}`)} />
      )}
    </Pagina>
  );
}

const ICONE_FORMA: Partial<Record<FormaPagamento, NomeIcone>> = { dinheiro: 'dinheiro', pix: 'pix', debito: 'cartao', credito: 'cartao', transferencia: 'banco', boleto: 'codigo' };

/** Caixa aberto: o dinheiro que tem de estar na gaveta é o assunto; as outras formas e o dia ficam ao lado. */
function Gaveta({ caixa, children }: { caixa: CaixaDetalhe; children: ReactNode }) {
  const dinheiro = caixa.formas.find((f) => f.forma === 'dinheiro')?.esperadoCentavos ?? 0;
  const maior = Math.max(1, ...caixa.formas.map((f) => f.esperadoCentavos));
  return (
    <div className="cartao vendas-gaveta">
      <section>
        <h2>Dinheiro na gaveta</h2>
        <strong className="numero-grande">{formatarDinheiro(dinheiro)}</strong>
        <p className="secundario">Com o troco inicial de {formatarDinheiro(caixa.trocoInicialCentavos)}</p>
        <div className="vendas-gaveta-acoes">{children}</div>
      </section>
      <section>
        <h2>Quanto deve haver em cada forma</h2>
        <ul className="vendas-gaveta-formas">
          {caixa.formas.map((f) => (
            <li key={f.forma}>
              <Icone nome={ICONE_FORMA[f.forma] ?? 'moedas'} />
              <span>{rotuloForma(f.forma)}</span>
              <i aria-hidden="true">
                <i style={{ width: `${(Math.max(0, f.esperadoCentavos) / maior) * 100}%` }} />
              </i>
              <b>{formatarDinheiro(f.esperadoCentavos)}</b>
            </li>
          ))}
        </ul>
      </section>
      <Dados
        itens={[
          ['Vendas feitas', caixa.vendas],
          ['Vendido no fiado', formatarDinheiro(caixa.fiadoCentavos)],
          ['Pago com crédito da loja', formatarDinheiro(caixa.creditoLojaCentavos)],
        ]}
      />
    </div>
  );
}

function ResumoCaixa({ caixa }: { caixa: CaixaDetalhe }) {
  const fechado = caixa.fechadoEm !== null;
  return (
    <>
      <div className="cartao">
        <Dados
          itens={[
            ['Troco inicial', formatarDinheiro(caixa.trocoInicialCentavos)],
            ['Vendas feitas', caixa.vendas],
            ['Vendido no fiado', formatarDinheiro(caixa.fiadoCentavos)],
            ['Pago com crédito da loja', formatarDinheiro(caixa.creditoLojaCentavos)],
          ]}
        />
      </div>
      <h2>{fechado ? 'Conferência' : 'Quanto deve haver em cada forma'}</h2>
      <Tabela<FormaDoCaixa>
        rotulo="Valores por forma de pagamento"
        linhas={caixa.formas}
        chave={(f) => f.forma}
        colunas={[
          {
            titulo: 'Forma',
            conteudo: (f) => (f.forma === 'dinheiro' ? 'Dinheiro na gaveta (com o troco inicial)' : rotuloForma(f.forma)),
          },
          { titulo: 'No sistema', alinhar: 'direita', conteudo: (f) => formatarDinheiro(f.esperadoCentavos) },
          ...(fechado
            ? [
                { titulo: 'Contado', alinhar: 'direita' as const, conteudo: (f: FormaDoCaixa) => formatarDinheiro(f.contadoCentavos ?? 0) },
                {
                  titulo: 'Diferença',
                  alinhar: 'direita' as const,
                  conteudo: (f: FormaDoCaixa) => diferenca((f.contadoCentavos ?? 0) - f.esperadoCentavos),
                },
              ]
            : []),
        ]}
      />
      <Movimento caixa={caixa} />
    </>
  );
}

/** "10:42" no próprio dia do caixa; com a data quando é de outro dia. */
const hora = (momento: string, caixa: CaixaDetalhe) =>
  momento.slice(0, 10) === caixa.abertoEm.slice(0, 10) ? momento.slice(11, 16) : formatarMomento(momento);

function Movimento({ caixa }: { caixa: CaixaDetalhe }) {
  return (
    <>
      <h2>Movimento</h2>
      <Tabela
        rotulo="Movimento do caixa"
        linhas={caixa.lancamentos}
        chave={(l) => l.id}
        textoBusca={(l) => `${l.descricao} ${TIPOS_LANCAMENTO[l.tipo]} ${rotuloForma(l.forma)}`}
        vazio={<EstadoVazio titulo="Nenhum movimento ainda." />}
        colunas={[
          { titulo: 'Hora', conteudo: (l) => hora(l.criadoEm, caixa) },
          { titulo: 'O que foi', 
            conteudo: (l) => (
              <span className={l.valorCentavos < 0 ? 'vendas-movimento vendas-movimento-saiu' : 'vendas-movimento'}>
                <Icone nome={l.valorCentavos < 0 ? 'saiu' : 'entrou'} tamanho={16} /> {TIPOS_LANCAMENTO[l.tipo]}
              </span>
            ),
          },
          { titulo: 'Detalhe', conteudo: (l) => l.descricao },
          { titulo: 'Forma', conteudo: (l) => rotuloForma(l.forma) },
          { titulo: 'Valor', alinhar: 'direita', conteudo: (l) => <b>{formatarDinheiro(l.valorCentavos)}</b> },
        ]}
      />
    </>
  );
}

const TEXTOS = {
  sangria: { titulo: 'Sangria: tirar dinheiro do caixa', salvar: 'Tirar dinheiro', exemplo: 'Ex.: depósito no banco', feito: 'tirados do caixa' },
  suprimento: { titulo: 'Suprimento: pôr dinheiro no caixa', salvar: 'Pôr dinheiro', exemplo: 'Ex.: mais troco', feito: 'postos no caixa' },
} as const;

function DialogoLancar({ tipo, aoFechar, aoLancar }: { tipo: 'sangria' | 'suprimento'; aoFechar: () => void; aoLancar: () => void }) {
  const [valor, setValor] = useState<number | null>(null);
  const [descricao, setDescricao] = useState('');
  const avisos = useAvisos();
  const textos = TEXTOS[tipo];
  return (
    <Dialogo titulo={textos.titulo} aoFechar={aoFechar}>
      <Formulario
        textoSalvar={textos.salvar}
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('vendas.caixa.lancar', { tipo, valorCentavos: valor ?? 0, descricao });
          avisos.sucesso(`${formatarDinheiro(valor ?? 0)} ${textos.feito}.`);
          aoLancar();
        }}
      >
        <CampoDinheiro rotulo="Valor" nome="valorCentavos" valor={valor} aoMudar={setValor} />
        <CampoTexto rotulo="Motivo" nome="descricao" valor={descricao} aoMudar={setDescricao} ajuda={textos.exemplo} />
      </Formulario>
    </Dialogo>
  );
}

const COMO_CONFERIR: Partial<Record<FormaPagamento, string>> = {
  dinheiro: 'Conte tudo o que está na gaveta.',
  pix: 'Some os recebidos no aplicativo do banco.',
  debito: 'Veja o total de débito na maquininha.',
  credito: 'Veja o total de crédito na maquininha.',
};

function DialogoFechar({ caixa, aoFechar, aoConcluir }: { caixa: CaixaDetalhe; aoFechar: () => void; aoConcluir: () => void }) {
  // Forma que fechou negativa é só estorno: não há o que contar, vale o do sistema.
  const [contado, setContado] = useState<Partial<Record<FormaPagamento, number | null>>>(() =>
    Object.fromEntries(caixa.formas.filter((f) => f.forma !== 'dinheiro' && f.esperadoCentavos < 0).map((f) => [f.forma, f.esperadoCentavos])),
  );
  const [observacao, setObservacao] = useState('');
  const enviar = useEnviar();
  const avisos = useAvisos();
  const definir = (forma: FormaPagamento, valor: number | null) => {
    setContado((c) => ({ ...c, [forma]: valor }));
  };
  return (
    <Dialogo titulo={`Fechar o caixa de ${formatarDia(caixa.abertoEm)}`} aoFechar={aoFechar} largo>
      <Formulario
        textoSalvar="Fechar o caixa"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          const valores = Object.fromEntries(Object.entries(contado).filter(([, v]) => v !== null)) as Partial<Record<FormaPagamento, number>>;
          const feito = await enviar((confirmacoes) =>
            chamar('vendas.caixa.fechar', { caixaId: caixa.id, contado: valores, observacao, confirmacoes }),
          );
          if (!feito) return;
          avisos.sucesso('Caixa fechado.');
          aoConcluir();
        }}
      >
        <p>Confira cada forma e digite o valor que você encontrou.</p>
        {caixa.formas.map((f) => {
          const valor = contado[f.forma] ?? null;
          const soEstorno = f.forma !== 'dinheiro' && f.esperadoCentavos < 0;
          return (
            <div key={f.forma} className="vendas-conferencia">
              {soEstorno ? (
                <p>
                  <strong>{rotuloForma(f.forma)}</strong>: {formatarDinheiro(f.esperadoCentavos)} de estornos. Confira na maquininha ou no
                  banco.
                </p>
              ) : (
                <CampoDinheiro
                  rotulo={rotuloForma(f.forma)}
                  nome={`contado.${f.forma}`}
                  ajuda={COMO_CONFERIR[f.forma]}
                  valor={valor}
                  aoMudar={(v) => {
                    definir(f.forma, v);
                  }}
                />
              )}
              <p>
                No sistema: {formatarDinheiro(f.esperadoCentavos)}
                <br />
                <strong className={valor !== null && valor !== f.esperadoCentavos ? 'campo-erro' : ''}>
                  {valor === null ? 'Falta conferir' : diferenca(valor - f.esperadoCentavos)}
                </strong>
              </p>
            </div>
          );
        })}
        <CampoTexto rotulo="Observação" nome="observacao" valor={observacao} aoMudar={setObservacao} ajuda="Se houve diferença, escreva o que pode ter sido." />
      </Formulario>
    </Dialogo>
  );
}

export function TelaCaixasAnteriores() {
  const [quando, setQuando] = useGuardado('caixas.periodo', periodo('30dias'));
  const caixas = useConsulta('vendas.caixa.listar', datasDoPeriodo(quando));
  const navegar = useNavigate();
  return (
    <Pagina titulo="Caixas anteriores" acoes={<Voltar para="/vendas/caixa">Voltar ao caixa do dia</Voltar>}>
      <div className="campos-lado-a-lado">
        <SeletorPeriodo valor={quando} aoMudar={setQuando} />
      </div>
      {caixas.erro && <p role="alert">{caixas.erro}</p>}
      <Tabela
        rotulo="Caixas"
        linhas={caixas.dados}
        carregando={caixas.carregando}
        chave={(c) => c.id}
        aoAbrir={(c) => void navegar(`/vendas/caixa/${c.id}`)}
        vazio={<EstadoVazio titulo="Nenhum caixa neste período." />}
        colunas={[
          { titulo: 'Aberto', ordenarPor: (c) => c.abertoEm, conteudo: (c) => formatarMomento(c.abertoEm) },
          { titulo: 'Fechado', conteudo: (c) => (c.fechadoEm ? formatarMomento(c.fechadoEm) : <span className="etiqueta">Aberto</span>) },
          { titulo: 'Troco inicial', alinhar: 'direita', conteudo: (c) => formatarDinheiro(c.trocoInicialCentavos) },
          { titulo: 'Movimento', alinhar: 'direita', ordenarPor: (c) => c.movimentoCentavos, conteudo: (c) => formatarDinheiro(c.movimentoCentavos) },
          {
            titulo: 'Diferença',
            alinhar: 'direita',
            ordenarPor: (c) => c.diferencaCentavos ?? 0,
            conteudo: (c) => (c.diferencaCentavos === null ? '—' : diferenca(c.diferencaCentavos)),
          },
        ]}
      />
    </Pagina>
  );
}

export function TelaCaixaDetalhe() {
  const caixaId = Number(useParams()['id']);
  const consulta = useConsulta('vendas.caixa.obter', { caixaId });
  const c = consulta.dados;
  const outroDia = c?.fechadoEm != null && c.fechadoEm.slice(0, 10) !== c.abertoEm.slice(0, 10);
  return (
    <Pagina
      titulo={c ? `Caixa de ${formatarDia(c.abertoEm)}` : 'Caixa'}
      descricao={c ? `Aberto em ${formatarMomento(c.abertoEm)}${c.fechadoEm ? `, fechado em ${formatarMomento(c.fechadoEm)}` : ', ainda aberto'}` : undefined}
      acoes={<Voltar para="/vendas/caixa/anteriores">Ver caixas anteriores</Voltar>}
    >
      {!c && <p role={consulta.erro ? 'alert' : undefined}>{consulta.erro ?? 'Carregando…'}</p>}
      {c && (
        <>
          {outroDia && <AvisoFixo nivel="info">Este caixa ficou aberto e foi fechado em outro dia.</AvisoFixo>}
          {c.diferencaCentavos !== null && c.diferencaCentavos !== 0 && (
            <AvisoFixo nivel="atencao">O caixa não bateu. {diferenca(c.diferencaCentavos)} no total.</AvisoFixo>
          )}
          {c.observacao && <p className="vendas-observacao">Observação: {c.observacao}</p>}
          <div className="pagina-acoes">
            <BotoesImprimir documento={{ tipo: 'caixa', id: c.id }} rotulo="Resumo" />
          </div>
          <ResumoCaixa caixa={c} />
        </>
      )}
    </Pagina>
  );
}
