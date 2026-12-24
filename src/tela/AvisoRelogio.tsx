import { useState } from 'react';
import { formatarMomento } from '../compartilhado/datas';
import type { SituacaoRelogio } from '../compartilhado/relogio';
import { AvisoFixo, Botao, Dialogo, useAvisos } from './componentes';
import { chamar } from './ponte';

/** Fica por cima do programa até a pessoa acertar o relógio do Windows ou dizer que a data está certa. */
export function AvisoRelogio({
  problema,
  aoResolver,
}: {
  problema: NonNullable<SituacaoRelogio['problema']>;
  aoResolver: (situacao: SituacaoRelogio) => void;
}) {
  const [continua, setContinua] = useState(false);
  const avisos = useAvisos();
  const pedir = async (operacao: 'configuracoes.relogio.situacao' | 'configuracoes.relogio.confirmar') => {
    try {
      const nova = await chamar(operacao);
      setContinua(nova.problema !== null);
      aoResolver(nova);
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  return (
    <Dialogo titulo="Confira a data do computador" icone={{ nome: 'calendario', nivel: 'atencao' }} obrigatorio>
      <div className="dialogo-texto">
        <p>
          O computador está marcando <strong>{formatarMomento(problema.agora)}</strong>, mas o programa foi usado pela última vez em{' '}
          <strong>{formatarMomento(problema.ultimoUso)}</strong>.
        </p>
        <p>Com a data errada, as vendas ficam no dia errado e não dá para corrigir depois.</p>
        <p>
          Para acertar: clique com o botão direito no relógio, no canto da tela do Windows, e escolha a opção de ajustar data e hora.
        </p>
        {continua && <AvisoFixo nivel="erro">A data ainda não combina com o último uso. Confira o dia, o mês e o ano.</AvisoFixo>}
      </div>
      <div className="acoes">
        <Botao onClick={() => void pedir('configuracoes.relogio.confirmar')}>A data {formatarMomento(problema.agora).slice(0, 10)} está certa</Botao>
        <Botao tipo="principal" data-foco onClick={() => void pedir('configuracoes.relogio.situacao')}>
          Já acertei o relógio
        </Botao>
      </div>
    </Dialogo>
  );
}
