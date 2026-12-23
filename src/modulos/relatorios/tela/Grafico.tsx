import type { Grafico as Dados } from '../contrato';
import { formatarValorDe } from '../formatar';

/** Um gráfico simples, de uma cor só. Os números exatos estão sempre na tabela da mesma tela. */
export function Grafico({ dados }: { dados: Dados }) {
  return (
    <figure className="cartao relatorios-grafico">
      <figcaption>{dados.titulo}</figcaption>
      {dados.forma === 'barras' ? <Barras dados={dados} /> : <Colunas dados={dados} />}
    </figure>
  );
}

function Barras({ dados }: { dados: Dados }) {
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

function Colunas({ dados }: { dados: Dados }) {
  const valores = dados.pontos.map((p) => p.valor);
  const topo = topoRedondo(Math.max(...valores, 0));
  // Dia com mais devolução do que venda fica abaixo da linha do zero.
  const fundo = Math.min(...valores, 0);
  const altura = topo - fundo;
  const maior = valores.indexOf(Math.max(...valores));
  const passo = Math.ceil(dados.pontos.length / 12);
  const marcas = [topo, topo / 2, 0];
  const curto = (v: number) => formatarValorDe(dados.tipo, v).replace(/,00$/, '');
  return (
    <div className="relatorios-colunas" role="img" aria-label={`${dados.titulo}. Maior valor: ${dados.pontos[maior]?.rotulo ?? ''}, ${formatarValorDe(dados.tipo, valores[maior] ?? 0)}.`}>
      <div className="relatorios-eixo" aria-hidden="true">
        {marcas.map((m) => (
          <span key={m} style={{ bottom: `${((m - fundo) / altura) * 100}%` }}>
            {curto(m)}
          </span>
        ))}
      </div>
      <div className="relatorios-area" aria-hidden="true">
        {marcas.map((m) => (
          <i key={m} className="relatorios-linha" style={{ bottom: `${((m - fundo) / altura) * 100}%` }} />
        ))}
        {dados.pontos.map((p, i) => (
          <div key={`${i} ${p.rotulo}`} className="relatorios-faixa">
            <span
              className={p.valor < 0 ? 'relatorios-coluna relatorios-coluna-negativa' : 'relatorios-coluna'}
              style={{
                bottom: `${((Math.min(0, p.valor) - fundo) / altura) * 100}%`,
                height: `${(Math.abs(p.valor) / altura) * 100}%`,
              }}
            />
            {i % passo === 0 && <span className="relatorios-data">{p.rotulo}</span>}
            <span className={i > dados.pontos.length / 2 ? 'relatorios-dica relatorios-dica-esquerda' : 'relatorios-dica'}>
              {p.rotulo}: <b>{formatarValorDe(dados.tipo, p.valor)}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
