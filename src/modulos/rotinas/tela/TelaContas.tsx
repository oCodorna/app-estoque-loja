import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { formatarDia, somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  CampoSelecao,
  EstadoVazio,
  Icone,
  Pagina,
  Recolhido,
  Situacao,
  Tabela,
  Trocador,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { VISOES_CONTAS, type Conta, type VisaoContas } from '../contrato';
import { hojeNaTela, plural } from './comuns';
import './contas-balanco.css';
import { DialogoConta, DialogoNovaConta } from './DialogosConta';

/** Só o que pede atenção ganha etiqueta: atrasada, hoje e amanhã. */
function QuandoVence({ conta: c }: { conta: Conta }) {
  const hoje = hojeNaTela();
  const perto = c.status !== 'aberta' ? null : c.vencimento === hoje ? 'Vence hoje' : c.vencimento === somarDias(hoje, 1) ? 'Vence amanhã' : null;
  return (
    <span className="rotinas-vence">
      {formatarDia(c.vencimento)}
      {c.diasAtraso > 0 && <Situacao nivel="erro">Atrasada {plural(c.diasAtraso, 'dia', 'dias')}</Situacao>}
      {perto && <Situacao nivel="atencao">{perto}</Situacao>}
    </span>
  );
}

/** Fornecedor, "Todo mês" e, na tela estreita, a categoria, que lá perde a coluna. */
function SegundaLinha({ conta: c }: { conta: Conta }) {
  const sempre = [c.fornecedorNome, c.fixa ? 'Todo mês' : null].filter(Boolean).join(' · ');
  const categoria = c.categoriaNome === c.descricao ? null : c.categoriaNome;
  if (!sempre && !categoria) return null;
  return (
    <div className={sempre ? 'secundario' : 'secundario so-na-estreita'}>
      {sempre}
      {categoria && (
        <span className="so-na-estreita">
          {sempre && ' · '}
          {categoria}
        </span>
      )}
    </div>
  );
}

const COLUNAS: Coluna<Conta>[] = [
  {
    titulo: 'Vencimento',
    ordenarPor: (c) => c.vencimento,
    conteudo: (c) => <QuandoVence conta={c} />,
  },
  {
    titulo: 'Conta',
    ordenarPor: (c) => c.descricao,
    conteudo: (c) => (
      <>
        <b>
          {c.descricao}
          {c.totalParcelas > 1 && ` (${c.parcela}\u00a0de\u00a0${c.totalParcelas})`}
        </b>
        <SegundaLinha conta={c} />
      </>
    ),
  },
  { titulo: 'Categoria', soNaLarga: true, ordenarPor: (c) => c.categoriaNome ?? '', conteudo: (c) => c.categoriaNome ?? '—' },
  {
    titulo: 'Valor',
    alinhar: 'direita',
    ordenarPor: (c) => c.abertoCentavos || c.pagoCentavos,
    conteudo: (c) => (
      <>
        <b className="rotinas-valor">{formatarDinheiro(c.status === 'aberta' ? c.abertoCentavos : c.status === 'paga' ? c.pagoCentavos : c.valorCentavos)}</b>
        {c.status === 'aberta' && c.pagoCentavos > 0 && <div className="secundario rotinas-valor-detalhe">já pagou {formatarDinheiro(c.pagoCentavos)}</div>}
        {c.pagaEm && <div className="secundario">paga em {formatarDia(c.pagaEm)}</div>}
      </>
    ),
  },
];

export function TelaContas() {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const [endereco] = useSearchParams();
  const [visao, setVisao] = useState<VisaoContas>(() => {
    const pedida = endereco.get('mostrar') ?? '';
    return pedida in VISOES_CONTAS ? (pedida as VisaoContas) : 'abertas';
  });
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [janela, setJanela] = useState<number | 'nova' | null>(null);
  const lista = useConsulta('rotinas.contas.listar', { visao, categoriaId });
  const resumo = useConsulta('rotinas.contas.resumo');
  const categorias = useConsulta('rotinas.contas.categorias');
  const { recarregar: recarregarLista } = lista;
  const { recarregar: recarregarResumo } = resumo;
  const { erro: avisarErro } = avisos;

  // As despesas de todo mês entram sozinhas quando a tela abre. Repetir não duplica.
  useEffect(() => {
    chamar('rotinas.contas.gerarFixas').then((criadas) => {
      if (criadas === 0) return;
      recarregarLista();
      recarregarResumo();
    }, avisarErro);
  }, [recarregarLista, recarregarResumo, avisarErro]);

  const fechar = () => {
    setJanela(null);
  };
  const aoGravar = () => {
    fechar();
    recarregarLista();
    recarregarResumo();
    categorias.recarregar();
  };
  return (
    <Pagina
      titulo="Contas a pagar"
      descricao="Boletos de fornecedor, aluguel, luz e outras despesas."
      acoes={
        <>
          <Botao onClick={() => void navegar('/rotinas/contas/fixas')}><Icone nome="calendario" />Despesas de todo mês</Botao>
          <Botao
            tipo="principal"
            onClick={() => {
              setJanela('nova');
            }}
          >
            <Icone nome="mais" />
            Nova conta
          </Botao>
        </>
      }
    >
      {(lista.erro ?? resumo.erro) && <AvisoFixo nivel="erro">{lista.erro ?? resumo.erro}</AvisoFixo>}
      <div className="rotinas-visoes">
        <Trocador
          rotulo="Mostrar"
          valor={visao}
          aoMudar={setVisao}
          opcoes={(Object.keys(VISOES_CONTAS) as VisaoContas[]).map((v) => {
            const t = v === 'pagas' || v === 'canceladas' ? undefined : resumo.dados?.[v];
            return {
              valor: v,
              rotulo: VISOES_CONTAS[v],
              detalhe: t && (
                <span className={v === 'atrasadas' && t.quantidade > 0 ? 'rotinas-visao rotinas-visao-alerta' : 'rotinas-visao'}>
                  <b>{formatarDinheiro(t.totalCentavos)}</b> {plural(t.quantidade, 'conta', 'contas')}
                </span>
              ),
            };
          })}
        />
      </div>
      <div className="rotinas-contas">
        <Tabela
          rotulo="Contas"
          linhas={lista.dados}
          carregando={lista.carregando}
          colunas={COLUNAS}
          chave={(c) => c.id}
          textoBusca={(c) => `${c.descricao} ${c.fornecedorNome ?? ''} ${c.numeroDocumento ?? ''}`}
          dicaBusca="Buscar conta ou fornecedor"
          aoAbrir={(c) => {
            setJanela(c.id);
          }}
          extra={
            <CampoSelecao
              rotulo="Categoria"
              vazio="Todas"
              opcoes={(categorias.dados ?? []).map((c) => ({ valor: c.id, rotulo: c.nome }))}
              valor={categoriaId}
              aoMudar={setCategoriaId}
            />
          }
          vazio={<EstadoVazio icone="contas" titulo="Nenhuma conta aqui.">
              {visao === 'atrasadas' && categoriaId === null ? 'Nada vencido. Está tudo em dia.' : 'Toque em “Nova conta” para lançar um boleto ou despesa.'}
            </EstadoVazio>}
        />
      </div>
      {resumo.dados && resumo.dados.porCategoria.length > 0 && (
        <Recolhido titulo="Em aberto por categoria" resumo={resumo.dados.porCategoria.slice(0, 3).map((c) => `${c.nome} ${formatarDinheiro(c.totalCentavos)}`).join(' · ')}>
          <div className="rotinas-por-categoria">
            <Tabela
              rotulo="Em aberto por categoria"
              linhas={resumo.dados.porCategoria}
              chave={(c) => c.categoriaId ?? 0}
              colunas={[
                { titulo: 'Categoria', conteudo: (c) => c.nome },
                { titulo: 'Contas', alinhar: 'direita', conteudo: (c) => c.quantidade },
                { titulo: 'Total', alinhar: 'direita', conteudo: (c) => <b className="rotinas-valor">{formatarDinheiro(c.totalCentavos)}</b> },
              ]}
            />
          </div>
        </Recolhido>
      )}
      {janela === 'nova' && <DialogoNovaConta aoFechar={fechar} aoGravar={aoGravar} />}
      {typeof janela === 'number' && <DialogoConta id={janela} aoFechar={fechar} aoGravar={aoGravar} />}
    </Pagina>
  );
}
