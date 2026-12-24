import { useState } from 'react';
import { CampoData, CampoDinheiro, CampoTexto, CampoTextoLongo, Dialogo, Formulario, Recolhido, useAvisos } from '../../../tela/componentes';
import { chamar } from '../../../tela/ponte';
import type { DadosCliente } from '../contrato';

/** Cadastro do cliente. Usado na lista, no detalhe e no meio da venda. */
export function DialogoCliente({
  cliente,
  nomeInicial = '',
  aoFechar,
  aoSalvar,
}: {
  cliente: DadosCliente | null;
  /** Cliente novo: o que já foi digitado na busca. */
  nomeInicial?: string;
  aoFechar: () => void;
  aoSalvar: (id: number, nome: string) => void;
}) {
  const [dados, setDados] = useState<DadosCliente>(cliente ?? { nome: nomeInicial });
  const avisos = useAvisos();
  const texto = (campo: 'nome' | 'telefone' | 'documento' | 'email' | 'endereco' | 'observacao') => ({
    nome: campo,
    valor: dados[campo] ?? '',
    aoMudar: (v: string) => {
      setDados((d) => ({ ...d, [campo]: v }));
    },
  });
  return (
    <Dialogo titulo={cliente ? 'Editar cliente' : 'Novo cliente'} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          const id = await chamar('vendas.clientes.salvar', {
            id: dados.id ?? null,
            nome: dados.nome,
            telefone: dados.telefone,
            documento: dados.documento,
            email: dados.email,
            endereco: dados.endereco,
            nascimento: dados.nascimento || null,
            limiteFiadoCentavos: dados.limiteFiadoCentavos ?? null,
            observacao: dados.observacao,
          });
          avisos.sucesso(`Cliente "${dados.nome.trim()}" salvo.`);
          aoSalvar(id, dados.nome.trim());
        }}
      >
        <CampoTexto rotulo="Nome" {...texto('nome')} />
        <div className="campos-lado-a-lado">
          <CampoTexto rotulo="Telefone" {...texto('telefone')} />
          <CampoDinheiro
            rotulo="Limite de fiado"
            nome="limiteFiadoCentavos"
            ajuda="Vazio = sem limite."
            valor={dados.limiteFiadoCentavos ?? null}
            aoMudar={(limiteFiadoCentavos) => {
              setDados((d) => ({ ...d, limiteFiadoCentavos }));
            }}
          />
        </div>
        <Recolhido titulo="Mais dados" resumo="CPF, nascimento, endereço, e-mail e observação">
          <div className="campos-lado-a-lado">
            <CampoTexto rotulo="CPF" {...texto('documento')} />
            <CampoData
              rotulo="Nascimento"
              nome="nascimento"
              valor={dados.nascimento ?? ''}
              aoMudar={(nascimento) => {
                setDados((d) => ({ ...d, nascimento }));
              }}
            />
          </div>
          <CampoTexto rotulo="Endereço" {...texto('endereco')} />
          <CampoTexto rotulo="E-mail" {...texto('email')} />
          <CampoTextoLongo rotulo="Observação" {...texto('observacao')} />
        </Recolhido>
      </Formulario>
    </Dialogo>
  );
}
