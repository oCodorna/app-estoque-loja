import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import { AvisoFixo, Botao, EstadoVazio, Pagina, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { LinhaRevisao } from '../contrato';
import { Cartao, plural, useAcao } from './comuns';

const COLUNAS: Coluna<LinhaRevisao>[] = [
  {
    titulo: 'Peça',
    ordenarPor: (l) => l.descricao,
    conteudo: (l) => (
      <>
        {l.descricao}
        {l.emCondicional > 0 && <div className="secundario">mais {l.emCondicional} em condicional, fora da conta</div>}
      </>
    ),
  },
  { titulo: 'No programa', alinhar: 'direita', conteudo: (l) => l.sistema },
  { titulo: 'Contada', alinhar: 'direita', conteudo: (l) => l.contada },
  {
    titulo: 'Diferença',
    alinhar: 'direita',
    ordenarPor: (l) => l.diferenca,
    conteudo: (l) => (
      <span className={l.diferenca < 0 ? 'rotinas-atrasado' : 'rotinas-ok'}>
        {l.diferenca < 0 ? `Faltam ${-l.diferenca}` : `Sobram ${l.diferenca}`}
      </span>
    ),
  },
  {
    titulo: 'Valor a custo',
    alinhar: 'direita',
    ordenarPor: (l) => Math.abs(l.diferenca) * l.custoCentavos,
    conteudo: (l) => formatarDinheiro(Math.abs(l.diferenca) * l.custoCentavos),
  },
];
const COLUNAS_NAO_CONTADAS = COLUNAS.filter((c) => c.titulo !== 'Contada' && c.titulo !== 'Diferença').map((c) =>
  c.titulo === 'Valor a custo' ? { ...c, titulo: 'Valor a custo do estoque' } : c,
);
const COLUNAS_RECONTAR = COLUNAS.filter((c) => c.titulo === 'Peça' || c.titulo === 'Contada').map((c) =>
  c.titulo === 'Contada' ? { ...c, conteudo: (l: LinhaRevisao) => (l.contada > 0 ? l.contada : '—') } : c,
);

export function TelaRevisao() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const revisao = useConsulta('rotinas.balanco.revisao', { id });
  const [naoContadas, setNaoContadas] = useState<'manter' | 'zerar'>('manter');
  const r = revisao.dados;
  if (!r) {
    return (
      <Pagina titulo="Conferir balanço" acoes={<Botao onClick={() => void navegar('/rotinas/balanco')}>Voltar à lista</Botao>}>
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
            {aberto ? 'Voltar a contar' : 'Voltar à lista'}
          </Botao>
          <Botao disabled={acao.ocupado} onClick={() => void relatorio()}>
            Relatório em PDF
          </Botao>
          {aberto && contouAlgo && (
            <Botao tipo="principal" disabled={acao.ocupado || revisao.carregando} onClick={() => void aplicar()}>
              Acertar estoque e terminar
            </Botao>
          )}
        </>
      }
    >
      {revisao.erro && <AvisoFixo nivel="erro">{revisao.erro}</AvisoFixo>}
      {aberto && !contouAlgo && <AvisoFixo nivel="atencao">Nenhuma peça foi contada ainda. Volte e conte antes de terminar.</AvisoFixo>}
      <div className="rotinas-cartoes">
        <Cartao
          rotulo="Faltando"
          alerta={r.falta.pecas > 0}
          valor={plural(r.falta.pecas, 'peça', 'peças')}
          detalhe={`${formatarDinheiro(r.falta.custoCentavos)} a custo · ${formatarDinheiro(r.falta.vendaCentavos)} na venda`}
        />
        <Cartao
          rotulo="Sobrando"
          valor={plural(r.sobra.pecas, 'peça', 'peças')}
          detalhe={`${formatarDinheiro(r.sobra.custoCentavos)} a custo · ${formatarDinheiro(r.sobra.vendaCentavos)} na venda`}
        />
        <Cartao rotulo="Bateram certinho" valor={String(r.certas)} detalhe="tamanhos e cores" />
        <Cartao rotulo="Não contadas" valor={plural(pecasNaoContadas, 'peça', 'peças')} detalhe={`${r.naoContadas.length} tamanhos e cores${negativos > 0 ? ` · ${negativos} com estoque negativo` : ''}`} />
      </div>
      {r.recontar.length > 0 && (
        <section className="rotinas-secao">
          <h2>Contar de novo</h2>
          <AvisoFixo nivel="atencao">
            {aberto
              ? 'O estoque destas peças mudou durante o balanço: venda, troca, entrada ou condicional. Volte a contar e digite quantas há na loja agora. Sem isso, o estoque delas não será mexido.'
              : 'O estoque destas peças mudou durante o balanço: venda, troca, entrada ou condicional. Ele não foi acertado.'}
          </AvisoFixo>
          <Tabela rotulo="Contar de novo" linhas={r.recontar} colunas={COLUNAS_RECONTAR} chave={(l) => l.variacaoId} />
        </section>
      )}
      <section className="rotinas-secao">
        <h2>Diferenças nas peças contadas</h2>
        <Tabela
          rotulo="Diferenças"
          linhas={r.diferencas}
          colunas={COLUNAS}
          chave={(l) => l.variacaoId}
          textoBusca={(l) => l.descricao}
          vazio={<EstadoVazio titulo="Nenhuma diferença nas peças contadas." />}
        />
      </section>
      {r.naoContadas.length > 0 && (
        <section className="rotinas-secao">
          <h2>Peças que não foram contadas</h2>
          {aberto ? (
            <fieldset className="rotinas-opcoes">
              <legend>O que fazer com elas ao terminar?</legend>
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
            r.status === 'concluido' && <p>{!r.zerouNaoContadas ? 'O estoque delas ficou como estava.' : negativos > 0 ? 'O estoque delas foi zerado.' : 'Foram dadas como perdidas e o estoque foi zerado.'}</p>
          )}
          <Tabela
            rotulo="Não contadas"
            linhas={r.naoContadas}
            colunas={COLUNAS_NAO_CONTADAS}
            chave={(l) => l.variacaoId}
            textoBusca={(l) => l.descricao}
          />
        </section>
      )}
    </Pagina>
  );
}
