import { useState } from 'react';
import type { ConfigLoja } from '../../../compartilhado/config-loja';
import { CampoCaixa, CampoNumero, CampoTexto, Formulario, Pagina, useAvisos } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';

export function TelaLoja() {
  const config = useConsulta('configuracoes.loja.ler');
  return (
    <Pagina titulo="Dados da loja" descricao="O nome e o contato saem nos comprovantes e relatórios.">
      {config.erro && <p role="alert">{config.erro}</p>}
      {config.dados && <FormularioLoja inicial={config.dados} />}
    </Pagina>
  );
}

function FormularioLoja({ inicial }: { inicial: ConfigLoja }) {
  const [valores, setValores] = useState(inicial);
  const avisos = useAvisos();
  const mudar = <K extends keyof ConfigLoja>(chave: K, valor: ConfigLoja[K]) => {
    setValores((v) => ({ ...v, [chave]: valor }));
  };
  const texto = (chave: 'loja.nome' | 'loja.documento' | 'loja.telefone' | 'loja.endereco' | 'loja.mensagem_comprovante') => ({
    nome: chave,
    valor: valores[chave],
    aoMudar: (v: string) => {
      mudar(chave, v);
    },
  });
  const numero = (chave: 'estoque.dias_peca_parada' | 'vendas.prazo_troca_dias' | 'crediario.max_parcelas' | 'condicional.prazo_dias') => ({
    nome: chave,
    valor: valores[chave],
    aoMudar: (v: number | null) => {
      mudar(chave, v ?? 0);
    },
  });
  return (
    <div className="cartao">
      <Formulario
        aoSalvar={async () => {
          await chamar('configuracoes.loja.gravar', valores);
          avisos.sucesso('Dados da loja salvos.');
        }}
      >
        <div className="campos-lado-a-lado">
          <CampoTexto rotulo="Nome da loja" {...texto('loja.nome')} />
          <CampoTexto rotulo="CNPJ ou CPF" {...texto('loja.documento')} />
          <CampoTexto rotulo="Telefone" {...texto('loja.telefone')} />
          <CampoTexto rotulo="Endereço" {...texto('loja.endereco')} />
        </div>
        <CampoTexto rotulo="Mensagem no fim do comprovante" {...texto('loja.mensagem_comprovante')} />
        <div className="campos-lado-a-lado">
          <CampoNumero rotulo="Prazo para troca (dias)" {...numero('vendas.prazo_troca_dias')} />
          <CampoNumero rotulo="Prazo da condicional (dias)" {...numero('condicional.prazo_dias')} />
          <CampoNumero rotulo="Máximo de parcelas no fiado" {...numero('crediario.max_parcelas')} />
          <CampoNumero rotulo="Peça parada depois de (dias)" {...numero('estoque.dias_peca_parada')} />
          <CampoNumero
            rotulo="Desconto alto: acima de (%)"
            ajuda="Passou disto, o programa pergunta antes de vender."
            nome="vendas.desconto_maximo_pontos"
            valor={Math.round(valores['vendas.desconto_maximo_pontos'] / 100)}
            aoMudar={(v) => {
              mudar('vendas.desconto_maximo_pontos', Math.min(v ?? 0, 100) * 100);
            }}
          />
        </div>
        <CampoCaixa
          rotulo="Permitir vender peça com estoque zerado no sistema"
          marcado={valores['estoque.permitir_negativo']}
          aoMudar={(v) => {
            mudar('estoque.permitir_negativo', v);
          }}
        />
      </Formulario>
    </div>
  );
}
