import { useState, type CSSProperties } from 'react';
import type { Grafico as Dados } from '../contrato';
import { formatarValorDe } from '../formatar';

/** Um gráfico simples, de uma cor só. Os números exatos estão sempre na tabela da mesma tela. */
export function Grafico({ dados, comHoje }: { dados: Dados; /** A última coluna é a de agora: fica em destaque. */ comHoje: boolean }) {
  return (
    <figure className="cartao relatorios-grafico">
      <CabecalhoGrafico dados={dados} />
      {dados.forma === 'barras' ? <Barras dados={dados} /> : <Colunas dados={dados} comHoje={comHoje} />}
    </figure>
  );
}

const semCentavos = (tipo: Dados['tipo'], v: number) => formatarValorDe(tipo, tipo === 'dinheiro' ? Math.round(v / 100) * 100 : v).replace(/,00$/, '');

/** Média de quem vendeu: dia fechado não puxa a linha para baixo. */
function mediaDe(dados: Dados): number | null {
  const comVenda = dados.pontos.filter((p) => p.valor !== 0);
  return comVenda.length < 3 ? null : comVenda.reduce((s, p) => s + p.valor, 0) / comVenda.length;
}

const melhorDe = (titulo: string) => (titulo.endsWith('semana') ? 'Melhor semana' : titulo.endsWith('mês') ? 'Melhor mês' : 'Melhor dia');

function CabecalhoGrafico({ dados }: { dados: Dados }) {
  const media = dados.forma === 'colunas' ? mediaDe(dados) : null;
  const melhor = dados.pontos.reduce<Dados['pontos'][number] | null>((m, p) => (m && m.valor >= p.valor ? m : p), null);
  return (
    <figcaption>
      <span>{dados.titulo}</span>
      {media !== null && (
        <span className="relatorios-legenda">
          <span>
            <i aria-hidden="true" /> Média com venda: {semCentavos(dados.tipo, media)}
          </span>
          {melhor && (
            <span>
              {melhorDe(dados.titulo)}: {melhor.rotulo}, <b>{formatarValorDe(dados.tipo, melhor.valor)}</b>
            </span>
          )}
        </span>
      )}
    </figcaption>
  );
}

export function Barras({ dados }: { dados: Dados }) {
  const maior = Math.max(...dados.pontos.map((p) => p.valor), 1);
  return (
    <ul className="relatorios-barras">
      {dados.pontos.map((p, i) => (
        <li key={`${i} ${p.rotulo}`}>
          <span className="relatorios-barra-nome">{p.rotulo}</span>
          <span className="relatorios-barra-trilho">
            <span className="relatorios-barra" style={{ width: `${(Math.max(0, p.valor) / maior) * 100}%` }} />
          </span>
          <span className="relatorios-barra-valor">{formatarValorDe(dados.tipo, p.valor)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Próximo número redondo acima do maior valor: 1, 2, 2,5 ou 5 vezes uma potência de dez. */
export function topoRedondo(maior: number): number {
  if (maior <= 0) return 1;
  const potencia = 10 ** Math.floor(Math.log10(maior));
  return ([1, 2, 2.5, 5, 10].find((n) => n * potencia >= maior) ?? 10) * potencia;
}

/** Colunas no tempo. Mouse em cima ou setas do teclado leem o valor de cada uma; a linha de pesponto é a média. */
function Colunas({ dados, comHoje }: { dados: Dados; comHoje: boolean }) {
  const [lida, setLida] = useState<number | null>(null);
  const valores = dados.pontos.map((p) => p.valor);
  const topo = topoRedondo(Math.max(...valores, 0));
  // Dia com mais devolução do que venda fica abaixo da linha do zero.
  const fundo = Math.min(...valores, 0);
  const altura = topo - fundo;
  const ultima = valores.length - 1;
  const maior = valores.indexOf(Math.max(...valores));
  const media = mediaDe(dados);
  const passo = Math.ceil(dados.pontos.length / 14);
  // Num cartão estreito, muitas datas se atropelam: some uma sim, outra não (relatorios.css).
  const marcas = [topo, topo / 2, 0];
  const pe = (v: number) => `${((v - fundo) / altura) * 100}%`;
  const ponto = lida === null ? undefined : dados.pontos[lida];
  return (
    <>
      <div
        className="relatorios-colunas"
        role="img"
        tabIndex={0}
        aria-label={`${dados.titulo}. Maior valor: ${dados.pontos[maior]?.rotulo ?? ''}, ${formatarValorDe(dados.tipo, valores[maior] ?? 0)}. Use as setas para ler cada valor.`}
        onKeyDown={(e) => {
          const destino = { ArrowLeft: (lida ?? ultima + 1) - 1, ArrowRight: (lida ?? -1) + 1, Home: 0, End: ultima }[e.key];
          if (destino === undefined) return;
          e.preventDefault();
          setLida(Math.max(0, Math.min(ultima, destino)));
        }}
        onFocus={(e) => {
          // Chegou pelo Tab: já mostra a última coluna, para a pessoa ver que as setas andam por elas.
          if (e.currentTarget.matches(':focus-visible')) setLida(ultima);
        }}
        onBlur={() => {
          setLida(null);
        }}
        onMouseLeave={() => {
          setLida(null);
        }}
      >
        <div className="relatorios-eixo" aria-hidden="true">
          {marcas.map((m) => (
            <span key={m} style={{ bottom: pe(m) }}>
              {semCentavos(dados.tipo, m)}
            </span>
          ))}
        </div>
        <div className="relatorios-area" aria-hidden="true">
          {marcas.map((m) => (
            <i key={m} className={m === 0 ? 'relatorios-linha relatorios-linha-zero' : 'relatorios-linha'} style={{ bottom: pe(m) }} />
          ))}
          {dados.pontos.map((p, i) => (
            <div
              key={`${i} ${p.rotulo}`}
              className={['relatorios-faixa', i === lida && 'relatorios-faixa-lida', comHoje && i === ultima && 'relatorios-faixa-ultima', valores.length > 9 && passo === 1 && (ultima - i) % 2 === 1 && 'relatorios-faixa-alterna'].filter(Boolean).join(' ')}
              onMouseEnter={() => {
                setLida(i);
              }}
            >
              <span
                className={p.valor < 0 ? 'relatorios-coluna relatorios-coluna-negativa' : 'relatorios-coluna'}
                style={{ '--vez': i / Math.max(1, ultima), bottom: pe(Math.min(0, p.valor)), height: `${(Math.abs(p.valor) / altura) * 100}%` } as CSSProperties}
              />
              {(ultima - i) % passo === 0 && <span className="relatorios-data">{p.rotulo}</span>}
            </div>
          ))}
          {media !== null && <i className="relatorios-media" style={{ bottom: pe(media) }} />}
          {ponto && lida !== null && (
            <span
              className="relatorios-dica"
              style={{ left: `${Math.min(88, Math.max(12, ((lida + 0.5) / valores.length) * 100))}%`, bottom: `min(calc(${pe(Math.max(0, ponto.valor))} + 10px), 78%)` }}
            >
              {ponto.rotulo}
              <b>{formatarValorDe(dados.tipo, ponto.valor)}</b>
            </span>
          )}
        </div>
      </div>
      {/* Fora do gráfico, que é uma imagem para o leitor de tela: aqui ele ouve a coluna de cada seta. */}
      <span className="so-leitor" role="status">
        {ponto && `${ponto.rotulo}: ${formatarValorDe(dados.tipo, ponto.valor)}`}
      </span>
    </>
  );
}
