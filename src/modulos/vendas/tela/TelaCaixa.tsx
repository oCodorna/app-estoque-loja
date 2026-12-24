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
  Dados,
  Dialogo,
  EstadoErro,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Recolhido,
  Situacao,
  Tabela,
  useAvisos,
  type NomeIcone,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { CaixaDetalhe, FormaDoCaixa } from '../contrato';
import { BotoesImprimir, DialogoAbrirCaixa, rotuloForma, SeletorPeriodo, useCodigoNoValor, useEnviar, ValorComSinal, Voltar } from './comum';
import { datasDoPeriodo, periodo, useGuardado } from './guardado';

const diferenca = (centavos: number) =>
  centavos === 0 ? 'Bateu' : `${centavos < 0 ? 'Faltam' : 'Sobram'} ${formatarDinheiro(Math.abs(centavos))}`;
const faltaOuSobra = (centavos: number) => diferenca(centavos).toLowerCase().replace('r$', 'R$');

/** Depois de fechado, só a forma que não bateu chama a atenção. */
const DiferencaFechada = ({ centavos }: { centavos: number }) =>
  centavos === 0 ? <span className="secundario">Bateu</span> : <SituacaoDaDiferenca centavos={centavos} />;

const SituacaoDaDiferenca = ({ centavos }: { centavos: number }) => (
  <Situacao nivel={centavos === 0 ? 'certo' : centavos < 0 ? 'erro' : 'atencao'}>{diferenca(centavos)}</Situacao>
);
const dinheiroNaGaveta = (caixa: CaixaDetalhe) => caixa.formas.find((f) => f.forma === 'dinheiro')?.esperadoCentavos ?? 0;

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
          <Botao onClick={() => void navegar('/vendas/caixa/anteriores')}>
            <Icone nome="relogio" tamanho={18} /> Ver caixas anteriores
          </Botao>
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
      {situacao.erro && <EstadoErro aoTentarDeNovo={situacao.recarregar}>{situacao.erro}</EstadoErro>}
      {situacao.dados && !caixa && (
        <EstadoVazio
          icone="caixa"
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
              <Icone nome="menos" /> Sangria (tirar dinheiro)
            </Botao>
            <Botao
              onClick={() => {
                setJanela('suprimento');
              }}
            >
              <Icone nome="mais" /> Suprimento (pôr dinheiro)
            </Botao>
          </Gaveta>
          <Movimento caixa={caixa} titulo="Movimento" />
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
      {(janela === 'sangria' || janela === 'suprimento') && caixa && (
        <DialogoLancar
          tipo={janela}
          naGavetaCentavos={dinheiroNaGaveta(caixa)}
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
  const maior = Math.max(1, ...caixa.formas.map((f) => f.esperadoCentavos));
  return (
    <div className="cartao vendas-gaveta">
      <section>
        <h2>Dinheiro na gaveta</h2>
        <strong className="numero-grande">{formatarDinheiro(dinheiroNaGaveta(caixa))}</strong>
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

/** Conferência por forma. Com o caixa aberto, só o que deve haver. */
function Conferencia({ caixa }: { caixa: CaixaDetalhe }) {
  const fechado = caixa.fechadoEm !== null;
  return (
    <Tabela<FormaDoCaixa>
      rotulo="Valores por forma de pagamento"
      titulo={fechado ? 'Conferência' : 'Quanto deve haver em cada forma'}
      linhas={caixa.formas}
      chave={(f) => f.forma}
      colunas={[
        {
          titulo: 'Forma',
          conteudo: (f) => (
            <span className="vendas-forma">
              <Icone nome={ICONE_FORMA[f.forma] ?? 'moedas'} />
              {f.forma === 'dinheiro' ? 'Dinheiro na gaveta (com o troco inicial)' : rotuloForma(f.forma)}
            </span>
          ),
        },
        { titulo: 'No sistema', alinhar: 'direita', conteudo: (f) => formatarDinheiro(f.esperadoCentavos) },
        ...(fechado
          ? [
              { titulo: 'Contado', alinhar: 'direita' as const, conteudo: (f: FormaDoCaixa) => formatarDinheiro(f.contadoCentavos ?? 0) },
              {
                titulo: 'Diferença',
                alinhar: 'direita' as const,
                conteudo: (f: FormaDoCaixa) => <DiferencaFechada centavos={(f.contadoCentavos ?? 0) - f.esperadoCentavos} />,
              },
            ]
          : []),
      ]}
    />
  );
}

/** "10:42" no próprio dia do caixa; com a data quando é de outro dia. */
const hora = (momento: string, abertoEm: string) => (momento.slice(0, 10) === abertoEm.slice(0, 10) ? momento.slice(11, 16) : formatarMomento(momento));

function Movimento({ caixa, titulo }: { caixa: CaixaDetalhe; titulo?: string }) {
  return (
    <Tabela
      rotulo="Movimento do caixa"
      titulo={titulo}
      linhas={caixa.lancamentos}
      chave={(l) => l.id}
      textoBusca={(l) => `${l.descricao} ${TIPOS_LANCAMENTO[l.tipo]} ${rotuloForma(l.forma)}`}
      vazio={<EstadoVazio titulo="Nenhum movimento ainda." />}
      colunas={[
        { titulo: 'Hora', conteudo: (l) => hora(l.criadoEm, caixa.abertoEm) },
        { titulo: 'O que foi', conteudo: (l) => <b>{TIPOS_LANCAMENTO[l.tipo]}</b> },
        { titulo: 'Detalhe', conteudo: (l) => l.descricao },
        { titulo: 'Forma', conteudo: (l) => rotuloForma(l.forma) },
        { titulo: 'Valor', alinhar: 'direita', conteudo: (l) => <ValorComSinal centavos={l.valorCentavos} /> },
      ]}
    />
  );
}

const TEXTOS = {
  sangria: { titulo: 'Sangria: tirar dinheiro do caixa', salvar: 'Tirar dinheiro', exemplo: 'Ex.: depósito no banco', feito: 'tirados do caixa' },
  suprimento: { titulo: 'Suprimento: pôr dinheiro no caixa', salvar: 'Pôr dinheiro', exemplo: 'Ex.: mais troco', feito: 'postos no caixa' },
} as const;

function DialogoLancar({
  tipo,
  naGavetaCentavos,
  aoFechar,
  aoLancar,
}: {
  tipo: 'sangria' | 'suprimento';
  naGavetaCentavos: number;
  aoFechar: () => void;
  aoLancar: () => void;
}) {
  const [valor, setValor] = useState<number | null>(null);
  const [descricao, setDescricao] = useState('');
  const avisos = useAvisos();
  const textos = TEXTOS[tipo];
  const leitura = useCodigoNoValor();
  const fica = naGavetaCentavos + (tipo === 'sangria' ? -1 : 1) * (valor ?? 0);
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
        <div className="vendas-valor-grande">
          <CampoDinheiro
            rotulo="Valor"
            nome="valorCentavos"
            valor={valor}
            aoMudar={(v) => {
              leitura.limpar();
              setValor(v);
            }}
          />
          {leitura.aviso}
        </div>
        <p className="vendas-de-por" aria-live="polite">
          <span>{valor ? 'Fica na gaveta' : 'Na gaveta agora'}</span>
          <strong key={fica} className={fica < 0 ? 'numero-vivo vendas-saiu' : 'numero-vivo'}>
            {formatarDinheiro(fica)}
          </strong>
        </p>
        <CampoTexto rotulo="Motivo" nome="descricao" valor={descricao} aoMudar={(v) => { leitura.limpar(); setDescricao(v); }} ajuda={textos.exemplo} />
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
  const leitura = useCodigoNoValor();
  const definir = (forma: FormaPagamento, valor: number | null) => {
    leitura.limpar();
    setContado((c) => ({ ...c, [forma]: valor }));
  };
  return (
    <Dialogo titulo={`Fechar o caixa de ${formatarDia(caixa.abertoEm)}`} aoFechar={aoFechar} largo>
      <div className="vendas-fechar">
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
                <p className="vendas-conferencia-estorno">
                  <b>{rotuloForma(f.forma)}</b>
                  <small className="campo-ajuda">{formatarDinheiro(f.esperadoCentavos)} de estornos. Confira na maquininha ou no banco.</small>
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
              <p>No sistema: {formatarDinheiro(f.esperadoCentavos)}</p>
              <p>{valor === null ? <span className="secundario">Falta conferir</span> : <SituacaoDaDiferenca centavos={valor - f.esperadoCentavos} />}</p>
            </div>
          );
        })}
        {leitura.aviso}
        <CampoTexto rotulo="Observação" nome="observacao" valor={observacao} aoMudar={(v) => { leitura.limpar(); setObservacao(v); }} ajuda="Se houve diferença, escreva o que pode ter sido." />
      </Formulario>
      </div>
    </Dialogo>
  );
}

export function TelaCaixasAnteriores() {
  const [quando, setQuando] = useGuardado('caixas.periodo', periodo('30dias'));
  const caixas = useConsulta('vendas.caixa.listar', datasDoPeriodo(quando));
  const navegar = useNavigate();
  return (
    <Pagina titulo="Caixas anteriores" acoes={<Voltar para="/vendas/caixa">Voltar ao caixa do dia</Voltar>}>
      <div className="vendas-filtros">
        <SeletorPeriodo valor={quando} aoMudar={setQuando} />
      </div>
      {caixas.erro && <EstadoErro aoTentarDeNovo={caixas.recarregar}>{caixas.erro}</EstadoErro>}
      <Tabela
        rotulo="Caixas"
        linhas={caixas.dados}
        carregando={caixas.carregando}
        chave={(c) => c.id}
        aoAbrir={(c) => void navegar(`/vendas/caixa/${c.id}`)}
        vazio={<EstadoVazio titulo="Nenhum caixa neste período." />}
        colunas={[
          { titulo: 'Dia', ordenarPor: (c) => c.abertoEm, conteudo: (c) => <b>{formatarDia(c.abertoEm)}</b> },
          { titulo: 'Abriu', conteudo: (c) => c.abertoEm.slice(11, 16) },
          { titulo: 'Fechou', conteudo: (c) => (c.fechadoEm ? hora(c.fechadoEm, c.abertoEm) : <Situacao>Aberto</Situacao>) },
          {
            titulo: 'Movimento',
            alinhar: 'direita',
            ordenarPor: (c) => c.movimentoCentavos,
            conteudo: (c) => <b>{formatarDinheiro(c.movimentoCentavos)}</b>,
          },
          {
            titulo: 'Diferença',
            alinhar: 'direita',
            ordenarPor: (c) => c.diferencaCentavos ?? 0,
            conteudo: (c) =>
              c.diferencaCentavos === null ? (
                '—'
              ) : c.diferencas.length === 0 ? (
                <DiferencaFechada centavos={0} />
              ) : (
                <span className="vendas-diferencas">
                  {c.diferencas.map((d) => (
                    <Situacao key={d.forma} nivel={d.centavos < 0 ? 'erro' : 'atencao'}>
                      {`${rotuloForma(d.forma)}: ${faltaOuSobra(d.centavos)}`}
                    </Situacao>
                  ))}
                </span>
              ),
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
      acoes={
        <>
          <Voltar para="/vendas/caixa/anteriores">Ver caixas anteriores</Voltar>
          {c && <BotoesImprimir documento={{ tipo: 'caixa', id: c.id }} rotulo="Resumo" />}
        </>
      }
    >
      {!c && (consulta.erro ? <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro> : <p className="carregando">Carregando…</p>)}
      {c && (
        <>
          {outroDia && <AvisoFixo nivel="info">Este caixa ficou aberto e foi fechado em outro dia.</AvisoFixo>}
          {c.diferencaCentavos !== null && (
            <p className={`vendas-veredito ${c.diferencas.length === 0 ? 'vendas-entrou' : c.diferencas.some((d) => d.centavos < 0) ? 'vendas-saiu' : 'vendas-deve'}`}>
              {c.diferencas.length === 0
                ? 'O caixa bateu.'
                : `O caixa não bateu: ${c.diferencas.map((d) => `${rotuloForma(d.forma)}, ${faltaOuSobra(d.centavos)}.`).join(' ')}`}
            </p>
          )}
          {c.observacao && <p className="vendas-observacao">Observação: {c.observacao}</p>}
          <Conferencia caixa={c} />
          <Dados
            itens={[
              ['Troco inicial', formatarDinheiro(c.trocoInicialCentavos)],
              ['Vendas feitas', c.vendas],
              ['Vendido no fiado', formatarDinheiro(c.fiadoCentavos)],
              ['Pago com crédito da loja', formatarDinheiro(c.creditoLojaCentavos)],
            ]}
          />
          <Recolhido
            titulo="Movimento"
            resumo={c.lancamentos.length === 1 ? '1 lançamento' : `${c.lancamentos.length} lançamentos`}
            aberto={c.fechadoEm === null}
          >
            <Movimento caixa={c} />
          </Recolhido>
        </>
      )}
    </Pagina>
  );
}
