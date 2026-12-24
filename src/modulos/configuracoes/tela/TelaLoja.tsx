import { useState, type ReactNode } from 'react';
import type { ConfigLoja } from '../../../compartilhado/config-loja';
import { AcoesDoFormulario, CampoCaixa, CampoNumero, CampoTexto, ComPapel, EstadoErro, Formulario, Pagina, Papel, useAvisos } from '../../../tela/componentes';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, useConsulta } from '../../../tela/ponte';
import './configuracoes.css';

export function TelaLoja() {
  const config = useConsulta('configuracoes.loja.ler');
  return (
    <Pagina titulo="Dados da loja" descricao="O nome e o contato saem nos comprovantes e relatórios.">
      {config.erro && <EstadoErro aoTentarDeNovo={config.recarregar}>{config.erro}</EstadoErro>}
      {config.dados && <FormularioLoja inicial={config.dados} />}
    </Pagina>
  );
}

function FormularioLoja({ inicial }: { inicial: ConfigLoja }) {
  const [valores, setValores] = useState(inicial);
  const avisos = useAvisos();
  useLeitorNaQuantidade(() => {
    avisos.erro('O código lido não entrou em Dados da loja. Nada foi salvo.');
  });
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
    <Formulario
      acoesNoPapel
      aoSalvar={async () => {
        await chamar('configuracoes.loja.gravar', valores);
        avisos.sucesso('Dados da loja salvos.');
      }}
    >
      <ComPapel
        papel={
          <Papel rotulo="Como fica no comprovante" pe={<AcoesDoFormulario />}>
            <Comprovante valores={valores} />
          </Papel>
        }
      >
        <Bloco titulo="Loja">
          <div className="configuracoes-par">
            <CampoTexto rotulo="Nome da loja" {...texto('loja.nome')} />
            <CampoTexto rotulo="Telefone" {...texto('loja.telefone')} />
            <CampoTexto rotulo="Endereço" {...texto('loja.endereco')} />
            <CampoTexto rotulo="CNPJ ou CPF" {...texto('loja.documento')} />
          </div>
        </Bloco>
        <Bloco titulo="Comprovante">
          <CampoTexto rotulo="Mensagem no fim do comprovante" {...texto('loja.mensagem_comprovante')} />
        </Bloco>
        <Bloco titulo="Regras">
          <div className="configuracoes-regras">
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
            <CampoCaixa
              rotulo="Permitir vender peça com estoque zerado no sistema"
              marcado={valores['estoque.permitir_negativo']}
              aoMudar={(v) => {
                mudar('estoque.permitir_negativo', v);
              }}
            />
          </div>
        </Bloco>
      </ComPapel>
    </Formulario>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="configuracoes-bloco">
      <h2>{titulo}</h2>
      {children}
    </section>
  );
}

/** O alto e o pé do comprovante, mudando enquanto a pessoa digita. A ordem é a de vendas/principal/documentos.ts. */
function Comprovante({ valores }: { valores: ConfigLoja }) {
  const contato = [valores['loja.documento'], valores['loja.endereco'], valores['loja.telefone']].filter((t) => t.trim());
  const prazo = valores['vendas.prazo_troca_dias'];
  return (
    <div className="configuracoes-comprovante">
      <p className="secundario">Assim sai no comprovante:</p>
      <b>{valores['loja.nome']}</b>
      {contato.map((t, i) => (
        <p key={i}>{t}</p>
      ))}
      <div className="configuracoes-pecas" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      {prazo > 0 && <p>Trocas em até {prazo} dias, com este comprovante.</p>}
      {valores['loja.mensagem_comprovante'].trim() && <p>{valores['loja.mensagem_comprovante']}</p>}
      <p>
        <strong>NÃO É DOCUMENTO FISCAL</strong>
      </p>
    </div>
  );
}
