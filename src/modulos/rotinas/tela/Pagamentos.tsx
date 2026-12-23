import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import { Botao, CampoDinheiro, CampoSelecao } from '../../../tela/componentes';
import { linhaInicial, valoresDasLinhas, type LinhaPagamento } from './pagamentos';

/** Uma ou mais formas de pagamento. A primeira já vem com o total; o que for digitado nas outras sai dela. */
export function Pagamentos({
  totalCentavos,
  formas,
  linhas,
  aoMudar,
}: {
  totalCentavos: number;
  formas: readonly FormaPagamento[];
  linhas: readonly LinhaPagamento[];
  aoMudar: (linhas: LinhaPagamento[]) => void;
}) {
  const valores = valoresDasLinhas(linhas, totalCentavos);
  const diferenca = totalCentavos - valores.reduce((s, v) => s + v, 0);
  const mudar = (chave: number, partes: Partial<LinhaPagamento>) => {
    aoMudar(linhas.map((l) => (l.chave === chave ? { ...l, ...partes } : l)));
  };
  const opcoes = formas.map((f) => ({ valor: f, rotulo: FORMAS_PAGAMENTO[f].rotulo }));
  return (
    <div className="rotinas-secao">
      {linhas.map((l, i) => {
        const valor = valores[i] ?? 0;
        return (
          <div key={l.chave} className="rotinas-pagamento" role="group" aria-label={`Pagamento ${i + 1}`}>
            <CampoSelecao
              rotulo="Forma de pagamento"
              opcoes={opcoes}
              valor={l.forma}
              aoMudar={(forma) => {
                if (forma) mudar(l.chave, { forma, entregue: null, parcelasCartao: 1 });
              }}
            />
            <CampoDinheiro
              rotulo="Valor"
              nome={i === 0 ? 'pagamentos' : undefined}
              valor={valor}
              aoMudar={(v) => {
                mudar(l.chave, { valor: v ?? 0 });
              }}
            />
            {l.forma === 'dinheiro' && (
              <CampoDinheiro
                rotulo="Cliente entregou"
                ajuda={
                  l.entregue !== null && l.entregue > valor
                    ? `Troco: ${formatarDinheiro(l.entregue - valor)}`
                    : 'Opcional, para calcular o troco'
                }
                erro={l.entregue !== null && l.entregue < valor ? 'É menos que o valor.' : null}
                valor={l.entregue}
                aoMudar={(entregue) => {
                  mudar(l.chave, { entregue });
                }}
              />
            )}
            {l.forma === 'credito' && (
              <CampoSelecao
                rotulo="Vezes no cartão"
                opcoes={Array.from({ length: 12 }, (_, n) => ({ valor: n + 1, rotulo: `${n + 1}x` }))}
                valor={l.parcelasCartao}
                aoMudar={(v) => {
                  mudar(l.chave, { parcelasCartao: v ?? 1 });
                }}
              />
            )}
            {linhas.length > 1 && (
              <Botao
                aria-label={`Tirar pagamento ${i + 1}`}
                onClick={() => {
                  const resto = linhas.filter((x) => x.chave !== l.chave);
                  // Sobrou uma linha só: ela volta a acompanhar o total.
                  aoMudar(resto.length === 1 ? resto.map((x) => ({ ...x, valor: null })) : resto);
                }}
              >
                Tirar
              </Botao>
            )}
          </div>
        );
      })}
      <div className="rotinas-linha">
        <Botao
          onClick={() => {
            const chave = Math.max(0, ...linhas.map((l) => l.chave)) + 1;
            const usada = new Set(linhas.map((l) => l.forma));
            aoMudar([...linhas, { ...linhaInicial(formas.find((f) => !usada.has(f)) ?? 'dinheiro', chave), valor: 0 }]);
          }}
        >
          Dividir em mais uma forma
        </Botao>
        {diferenca !== 0 && (
          <strong role="status" className="rotinas-atencao">
            {diferenca > 0 ? `Faltam ${formatarDinheiro(diferenca)}` : `Passou ${formatarDinheiro(-diferenca)}`}
          </strong>
        )}
      </div>
    </div>
  );
}
