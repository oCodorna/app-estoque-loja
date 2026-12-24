import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import { Botao, CampoDinheiro, CampoSelecao, Icone, type NomeIcone } from '../../../tela/componentes';
import './condicional-fiado.css';
import { linhaInicial, valoresDasLinhas, type LinhaPagamento } from './pagamentos';

/** Os mesmos da tela Receber, em Vender. */
const ICONES: Partial<Record<FormaPagamento, NomeIcone>> = {
  dinheiro: 'dinheiro',
  pix: 'pix',
  debito: 'cartao',
  credito: 'cartao',
  crediario: 'fiado',
  transferencia: 'banco',
  credito_loja: 'credito',
};

/** Uma ou mais formas de pagamento. A primeira já vem com o total; o que for digitado nas outras sai dela. */
export function Pagamentos({
  totalCentavos,
  formas,
  linhas,
  aoMudar,
  emBotoes = false,
}: {
  /** Onde há largura, as formas ficam à vista. No papel, numa lista. */
  emBotoes?: boolean;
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
  const escolher = (chave: number, forma: FormaPagamento) => {
    mudar(chave, { forma, entregue: null, parcelasCartao: 1 });
  };
  const opcoes = formas.map((f) => ({ valor: f, rotulo: FORMAS_PAGAMENTO[f].rotulo }));
  return (
    <div className={emBotoes ? 'rotinas-formas rotinas-formas-largas' : 'rotinas-formas'}>
      {linhas.map((l, i) => {
        const valor = valores[i] ?? 0;
        return (
          <div key={l.chave} className="rotinas-forma" role="group" aria-label={`Pagamento ${i + 1}`}>
            {emBotoes ? (
              <div className="rotinas-forma-botoes" role="group" aria-label="Forma de pagamento">
                {opcoes.map((o) => (
                  <Botao
                    key={o.valor}
                    aria-pressed={o.valor === l.forma}
                    onClick={() => {
                      if (o.valor !== l.forma) escolher(l.chave, o.valor);
                    }}
                  >
                    <Icone nome={ICONES[o.valor] ?? 'moedas'} tamanho={18} /> {o.rotulo}
                  </Botao>
                ))}
              </div>
            ) : (
              <CampoSelecao
                rotulo="Forma de pagamento"
                opcoes={opcoes}
                valor={l.forma}
                aoMudar={(forma) => {
                  if (forma) escolher(l.chave, forma);
                }}
              />
            )}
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
                tipo="discreto"
                aria-label={`Tirar pagamento ${i + 1}`}
                onClick={() => {
                  const resto = linhas.filter((x) => x.chave !== l.chave);
                  // Sobrou uma linha só: ela volta a acompanhar o total.
                  aoMudar(resto.length === 1 ? resto.map((x) => ({ ...x, valor: null })) : resto);
                }}
              >
                <Icone nome="fechar" tamanho={18} /> Tirar
              </Botao>
            )}
          </div>
        );
      })}
      <div className="rotinas-linha">
        <Botao
          tipo="discreto"
          onClick={() => {
            const chave = Math.max(0, ...linhas.map((l) => l.chave)) + 1;
            const usada = new Set(linhas.map((l) => l.forma));
            aoMudar([...linhas, { ...linhaInicial(formas.find((f) => !usada.has(f)) ?? 'dinheiro', chave), valor: 0 }]);
          }}
        >
          <Icone nome="mais" tamanho={18} /> Dividir em mais uma forma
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
