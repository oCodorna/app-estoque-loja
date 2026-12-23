import { formatarDinheiro } from '../../compartilhado/dinheiro';
import type { ClienteResumo, Peca } from '../../modulos/comum/contrato';
import { chamar } from '../ponte';
import { CampoBusca } from './CampoBusca';

interface Props<T> {
  aoEscolher: (item: T) => void;
  rotulo?: string;
  autoFocus?: boolean;
}

/** Peça por nome, referência, cor, tamanho ou leitor de código de barras. */
export function BuscaPeca({ aoEscolher, rotulo = 'Peça', autoFocus }: Props<Peca>) {
  return (
    <CampoBusca<Peca>
      rotulo={rotulo}
      dica="Passe o leitor ou digite o nome"
      autoFocus={autoFocus}
      buscar={(texto) => chamar('comum.pecas.buscar', { texto, limite: 20 })}
      chave={(p) => p.variacaoId}
      mostrar={(p) => (
        <>
          <span>{p.descricao}</span>
          <span className="secundario">
            {formatarDinheiro(p.precoCentavos)} · {p.disponivel} disponível(is)
          </span>
        </>
      )}
      aoEscolher={aoEscolher}
    />
  );
}

export function BuscaCliente({ aoEscolher, rotulo = 'Cliente', autoFocus }: Props<ClienteResumo>) {
  return (
    <CampoBusca<ClienteResumo>
      rotulo={rotulo}
      dica="Nome, telefone ou CPF"
      autoFocus={autoFocus}
      buscar={(texto) => chamar('comum.clientes.buscar', { texto, limite: 20 })}
      chave={(c) => c.id}
      mostrar={(c) => (
        <>
          <span>{c.nome}</span>
          <span className="secundario">
            {c.telefone ?? 'sem telefone'}
            {c.dividaCentavos > 0 && ` · deve ${formatarDinheiro(c.dividaCentavos)}`}
          </span>
        </>
      )}
      aoEscolher={aoEscolher}
    />
  );
}
