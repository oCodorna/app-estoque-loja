import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { formatarDia } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  CampoSelecao,
  EstadoVazio,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { VISOES_CONTAS, type Conta, type VisaoContas } from '../contrato';
import { Cartao, plural, Prazo } from './comuns';
import { DialogoConta, DialogoNovaConta } from './DialogosConta';

const EM_CARTAO = ['atrasadas', 'semana', 'mes', 'abertas'] as const;

const COLUNAS: Coluna<Conta>[] = [
  {
    titulo: 'Vencimento',
    ordenarPor: (c) => c.vencimento,
    conteudo: (c) => <Prazo diasAtraso={c.diasAtraso}>{formatarDia(c.vencimento)}</Prazo>,
  },
  {
    titulo: 'Conta',
    ordenarPor: (c) => c.descricao,
    conteudo: (c) => (
      <>
        {c.descricao}
        {c.totalParcelas > 1 && ` (${c.parcela} de ${c.totalParcelas})`} {c.fixa && <span className="etiqueta">Todo mês</span>}
        {c.fornecedorNome && <div className="secundario">{c.fornecedorNome}</div>}
      </>
    ),
  },
  { titulo: 'Categoria', ordenarPor: (c) => c.categoriaNome ?? '', conteudo: (c) => c.categoriaNome ?? '—' },
  {
    titulo: 'Valor',
    alinhar: 'direita',
    ordenarPor: (c) => c.abertoCentavos || c.pagoCentavos,
    conteudo: (c) => (
      <>
        {formatarDinheiro(c.status === 'aberta' ? c.abertoCentavos : c.status === 'paga' ? c.pagoCentavos : c.valorCentavos)}
        {c.status === 'aberta' && c.pagoCentavos > 0 && <div className="secundario">já pagou {formatarDinheiro(c.pagoCentavos)}</div>}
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
          <Botao onClick={() => void navegar('/rotinas/contas/fixas')}>Despesas de todo mês</Botao>
          <Botao
            tipo="principal"
            onClick={() => {
              setJanela('nova');
            }}
          >
            Nova conta
          </Botao>
        </>
      }
    >
      {(lista.erro ?? resumo.erro) && <AvisoFixo nivel="erro">{lista.erro ?? resumo.erro}</AvisoFixo>}
      <div className="rotinas-cartoes">
        {EM_CARTAO.map((v) => {
          const t = resumo.dados?.[v];
          return (
            <Cartao
              key={v}
              rotulo={VISOES_CONTAS[v]}
              valor={formatarDinheiro(t?.totalCentavos ?? 0)}
              detalhe={plural(t?.quantidade ?? 0, 'conta', 'contas')}
              alerta={v === 'atrasadas' && (t?.quantidade ?? 0) > 0}
              escolhido={visao === v}
              aoEscolher={() => {
                setVisao(v);
              }}
            />
          );
        })}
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
            <>
              <CampoSelecao
                rotulo="Mostrar"
                opcoes={(Object.keys(VISOES_CONTAS) as VisaoContas[]).map((v) => ({ valor: v, rotulo: VISOES_CONTAS[v] }))}
                valor={visao}
                aoMudar={(v) => {
                  if (v) setVisao(v);
                }}
              />
              <CampoSelecao
                rotulo="Categoria"
                vazio="Todas"
                opcoes={(categorias.dados ?? []).map((c) => ({ valor: c.id, rotulo: c.nome }))}
                valor={categoriaId}
                aoMudar={setCategoriaId}
              />
            </>
          }
          vazio={<EstadoVazio titulo="Nenhuma conta aqui.">Toque em “Nova conta” para lançar um boleto ou despesa.</EstadoVazio>}
        />
      </div>
      {resumo.dados && resumo.dados.porCategoria.length > 0 && (
        <section className="rotinas-secao">
          <h2>Em aberto por categoria</h2>
          <Tabela
            rotulo="Em aberto por categoria"
            linhas={resumo.dados.porCategoria}
            chave={(c) => c.categoriaId ?? 0}
            colunas={[
              { titulo: 'Categoria', conteudo: (c) => c.nome },
              { titulo: 'Contas', alinhar: 'direita', conteudo: (c) => c.quantidade },
              { titulo: 'Total', alinhar: 'direita', conteudo: (c) => formatarDinheiro(c.totalCentavos) },
            ]}
          />
        </section>
      )}
      {janela === 'nova' && <DialogoNovaConta aoFechar={fechar} aoGravar={aoGravar} />}
      {typeof janela === 'number' && <DialogoConta id={janela} aoFechar={fechar} aoGravar={aoGravar} />}
    </Pagina>
  );
}
