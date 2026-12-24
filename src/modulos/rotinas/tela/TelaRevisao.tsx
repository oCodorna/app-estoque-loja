import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import { AvisoFixo, BarraPresa, Botao, EstadoVazio, Icone, Numeros, Pagina, Recolhido, Situacao, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { LinhaRevisao } from '../contrato';
import { plural, useAcao } from './comuns';
import './contas-balanco.css';
import { PecaDoBalanco, useCoresDaLoja, type CoresDaLoja } from './pecas-do-balanco';

const colunaPeca = (cores: CoresDaLoja): Coluna<LinhaRevisao> => ({
  titulo: 'Peça',
  ordenarPor: (l) => l.descricao,
  conteudo: (l) => (
    <PecaDoBalanco descricao={l.descricao} cores={cores} detalhe={l.emCondicional > 0 && `mais ${l.emCondicional} em condicional, fora da conta`} />
  ),
});
const NO_PROGRAMA: Coluna<LinhaRevisao> = { titulo: 'No programa', alinhar: 'direita', conteudo: (l) => l.sistema };
const VALOR: Coluna<LinhaRevisao> = {
  titulo: 'Valor a custo',
  alinhar: 'direita',
  ordenarPor: (l) => Math.abs(l.diferenca) * l.custoCentavos,
  conteudo: (l) => formatarDinheiro(Math.abs(l.diferenca) * l.custoCentavos),
};
const DIFERENCAS: Coluna<LinhaRevisao>[] = [
  NO_PROGRAMA,
  { titulo: 'Contada', alinhar: 'direita', conteudo: (l) => l.contada },
  {
    titulo: 'Diferença',
    alinhar: 'direita',
    ordenarPor: (l) => l.diferenca,
    conteudo: (l) => <Situacao nivel={l.diferenca < 0 ? 'erro' : 'atencao'}>{l.diferenca < 0 ? `Faltam ${-l.diferenca}` : `Sobram ${l.diferenca}`}</Situacao>,
  },
  VALOR,
];
const NAO_CONTADAS: Coluna<LinhaRevisao>[] = [NO_PROGRAMA, { ...VALOR, titulo: 'Valor a custo do estoque' }];
const RECONTAR: Coluna<LinhaRevisao>[] = [{ titulo: 'Contada', alinhar: 'direita', conteudo: (l) => (l.contada > 0 ? l.contada : '—') }];

function EmReais({ custoCentavos, vendaCentavos }: { custoCentavos: number; vendaCentavos: number }) {
  return (
    <span className="rotinas-em-reais">
      <span>{formatarDinheiro(custoCentavos)} a custo</span>
      <span className="so-na-larga"> · </span>
      <span>{formatarDinheiro(vendaCentavos)} na venda</span>
    </span>
  );
}

export function TelaRevisao() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const revisao = useConsulta('rotinas.balanco.revisao', { id });
  const [naoContadas, setNaoContadas] = useState<'manter' | 'zerar'>('manter');
  const r = revisao.dados;
  const cores = useCoresDaLoja();
  if (!r) {
    return (
      <Pagina titulo="Conferir balanço" acoes={<Botao onClick={() => void navegar('/rotinas/balanco')}><Icone nome="igual" tamanho={18} className="rotinas-seta-volta" />Voltar à lista</Botao>}>
        {revisao.erro && <AvisoFixo nivel="erro">{revisao.erro}</AvisoFixo>}
      </Pagina>
    );
  }
  const aberto = r.status === 'em_andamento';
  const contouAlgo = r.modelosContados > 0;
  // Estoque negativo (loja que vende sem saldo) não é peça que existe: tem contagem e frase próprias.
  const pecasNaoContadas = r.naoContadas.reduce((s, l) => s + Math.max(0, l.sistema), 0);
  const negativos = r.naoContadas.filter((l) => l.sistema < 0).length;

  const aplicar = () =>
    acao.executar(async () => {
      const zerar = naoContadas === 'zerar' && r.naoContadas.length > 0;
      const partes = [
        r.diferencas.length === 0
          ? 'Nenhuma diferença nas peças contadas.'
          : `Contadas: tira ${plural(r.falta.pecas, 'peça que falta', 'peças que faltam')} e põe ${plural(r.sobra.pecas, 'peça que sobra', 'peças que sobram')}.`,
        pecasNaoContadas > 0 &&
          (zerar
            ? `${plural(pecasNaoContadas, 'peça não foi contada e sai', 'peças não foram contadas e saem')} do estoque, como perda.`
            : `${plural(pecasNaoContadas, 'peça não foi contada e continua', 'peças não foram contadas e continuam')} no estoque. Se você contou tudo e não achou, volte e escolha “Zerar”.`),
        negativos > 0 &&
          (zerar
            ? `${plural(negativos, 'item está com estoque negativo e vai', 'itens estão com estoque negativo e vão')} para zero.`
            : `${plural(negativos, 'item está com estoque negativo e continua', 'itens estão com estoque negativo e continuam')} assim. Para acertar, volte a contar e digite quantas peças há na loja.`),
        r.recontar.length > 0 &&
          `${plural(r.recontar.length, 'item marcado', 'itens marcados')} para contar de novo não será acertado.`,
        'Não dá para desfazer.',
      ].filter((p) => p !== false);
      const sim = await confirmar({
        titulo: 'Acertar o estoque e terminar?',
        mensagem: partes.map((p) => <p key={p}>{p}</p>),
        confirmar: 'Acertar estoque',
        perigo: zerar,
      });
      if (!sim) return;
      try {
        const { reativados } = await chamar('rotinas.balanco.aplicar', { id, naoContadas, conferencia: r.conferencia });
        avisos.sucesso('Balanço concluído. O estoque foi acertado.');
        if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
      } finally {
        revisao.recarregar();
      }
    });
  const relatorio = () =>
    acao.executar(async () => {
      if (await chamar('rotinas.balanco.relatorio', { id })) avisos.sucesso('Relatório salvo. Imprima pelo programa que abriu.');
    });

  return (
    <Pagina
      titulo={aberto ? `Conferir: ${r.descricao}` : `Balanço nº ${id}: ${r.descricao}`}
      descricao={
        aberto
          ? 'Veja as diferenças antes de acertar o estoque.'
          : r.status === 'concluido'
            ? `Concluído em ${formatarMomento(r.concluidoEm ?? '')}.`
            : 'Balanço cancelado. O estoque não foi alterado.'
      }
      acoes={
        <>
          <Botao onClick={() => void navegar(aberto ? `/rotinas/balanco/${id}` : '/rotinas/balanco')}>
            <Icone nome="igual" tamanho={18} className="rotinas-seta-volta" />
            {aberto ? 'Voltar a contar' : 'Voltar à lista'}
          </Botao>
          <Botao disabled={acao.ocupado} onClick={() => void relatorio()}>
            <Icone nome="impressora" />
            Relatório em PDF
          </Botao>
        </>
      }
    >
      {revisao.erro && <AvisoFixo nivel="erro">{revisao.erro}</AvisoFixo>}
      {aberto && !contouAlgo && <AvisoFixo nivel="atencao">Nenhuma peça foi contada ainda. Volte e conte antes de terminar.</AvisoFixo>}
      {r.recontar.length > 0 && (
        <section className="rotinas-recontar">
          <div>
            <h2>
              Contar de novo: {plural(r.recontar.length, 'peça', 'peças')}
            </h2>
            <p>
              {aberto
                ? 'O estoque destas peças mudou durante o balanço: venda, troca, entrada ou condicional. Volte a contar e digite quantas há na loja agora. Sem isso, o estoque delas não será mexido.'
                : 'O estoque destas peças mudou durante o balanço: venda, troca, entrada ou condicional. Ele não foi acertado.'}
            </p>
          </div>
          <Tabela rotulo="Contar de novo" linhas={r.recontar} colunas={[colunaPeca(cores), ...RECONTAR]} chave={(l) => l.variacaoId} />
        </section>
      )}
      {(contouAlgo || !aberto) && (
        <div className="rotinas-resultado">
          <Numeros
            itens={[
              {
                rotulo: 'Faltando',
                alerta: r.falta.pecas > 0,
                valor: plural(r.falta.pecas, 'peça', 'peças'),
                detalhe: <EmReais {...r.falta} />,
              },
              {
                rotulo: 'Sobrando',
                valor: plural(r.sobra.pecas, 'peça', 'peças'),
                detalhe: <EmReais {...r.sobra} />,
              },
              { rotulo: 'Bateram certinho', valor: r.certas, detalhe: r.certas === 1 ? 'tamanho e cor' : 'tamanhos e cores' },
            ]}
          />
        </div>
      )}
      {(contouAlgo || !aberto) && (
        <Tabela
          rotulo="Diferenças"
          titulo="Diferenças nas peças contadas"
          linhas={r.diferencas}
          colunas={[colunaPeca(cores), ...DIFERENCAS]}
          chave={(l) => l.variacaoId}
          textoBusca={r.diferencas.length > 8 ? (l) => l.descricao : undefined}
          vazio={<EstadoVazio icone="certo" titulo="Nenhuma diferença nas peças contadas." />}
        />
      )}
      {r.naoContadas.length > 0 && (
        <Recolhido
          titulo="Peças que não foram contadas"
          resumo={`${plural(pecasNaoContadas, 'peça', 'peças')}, em ${plural(r.naoContadas.length, 'tamanho e cor', 'tamanhos e cores')}${negativos > 0 ? ` · ${negativos} com estoque negativo` : ''}`}
        >
          {r.status === 'concluido' && <p>{!r.zerouNaoContadas ? 'O estoque delas ficou como estava.' : negativos > 0 ? 'O estoque delas foi zerado.' : 'Foram dadas como perdidas e o estoque foi zerado.'}</p>}
          <Tabela
            rotulo="Não contadas"
            linhas={r.naoContadas}
            colunas={[colunaPeca(cores), ...NAO_CONTADAS]}
            chave={(l) => l.variacaoId}
            textoBusca={(l) => l.descricao}
          />
        </Recolhido>
      )}
      {aberto && contouAlgo && (
        <BarraPresa>
          {r.naoContadas.length > 0 ? (
            <fieldset className="rotinas-destino">
              <legend>
                {pecasNaoContadas > 0 ? `${plural(pecasNaoContadas, 'peça não foi contada', 'peças não foram contadas')}. ` : ''}O que fazer com elas ao terminar?
              </legend>
              <label>
                <input
                  type="radio"
                  name="nao-contadas"
                  checked={naoContadas === 'manter'}
                  onChange={() => {
                    setNaoContadas('manter');
                  }}
                />
                <span>Deixar o estoque delas como está (se você não contou a loja toda)</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="nao-contadas"
                  checked={naoContadas === 'zerar'}
                  onChange={() => {
                    setNaoContadas('zerar');
                  }}
                />
                <span>Zerar: contei tudo e elas não estão na loja</span>
              </label>
            </fieldset>
          ) : (
            <p>Todas as peças foram contadas.</p>
          )}
          <Botao tipo="principal" disabled={acao.ocupado || revisao.carregando} onClick={() => void aplicar()}>
            <Icone nome="certo" />
            Acertar estoque e terminar
          </Botao>
        </BarraPresa>
      )}
    </Pagina>
  );
}
