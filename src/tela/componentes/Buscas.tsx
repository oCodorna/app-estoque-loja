import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { formatarDinheiro } from '../../compartilhado/dinheiro';
import type { ClienteResumo, Peca } from '../../modulos/comum/contrato';
import { chamar } from '../ponte';
import { CampoBusca } from './CampoBusca';
import { codigoDesconhecido, codigoRepetido, useFilaDeLeitura } from './leitor';

interface Props<T> {
  aoEscolher: (item: T) => void;
  rotulo?: string;
  autoFocus?: boolean;
}

/** Peça por nome, referência, cor, tamanho ou leitor de código de barras. */
export function BuscaPeca({
  aoEscolher,
  aoLerEtiqueta,
  rotulo = 'Peça',
  autoFocus,
}: Props<Peca> & {
  /** Código de barras lido no campo (8 a 14 números) vem para cá, em vez de escolher a peça. */
  aoLerEtiqueta?: (codigo: string) => void;
}) {
  // A resposta pode chegar depois de a tela mudar: vale o que fazer agora, não o da hora da leitura.
  const escolher = useRef(aoEscolher);
  useEffect(() => {
    escolher.current = aoEscolher;
  });
  // Desenha já: em computador lento, a leitura seguinte da fila agiria com a tela de antes desta.
  const entregar = (peca: Peca) => {
    flushSync(() => {
      escolher.current(peca);
    });
  };
  const lerCodigo = useFilaDeLeitura(async (codigo) => {
    const peca = await chamar('comum.pecas.porCodigo', { codigo });
    if (peca) {
      entregar(peca);
      return null;
    }
    // Referência só de números também é digitada aqui.
    const [achada, outra] = (await chamar('comum.pecas.buscar', { texto: codigo, limite: 100 })).filter((p) => p.referencia === codigo);
    if (!achada) return codigoDesconhecido(codigo);
    if (outra) return codigoRepetido(codigo);
    entregar(achada);
    return null;
  });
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
      aoLerCodigo={(codigo) => {
        if (aoLerEtiqueta && /^\d{8,14}$/.test(codigo)) aoLerEtiqueta(codigo);
        else lerCodigo(codigo);
      }}
    />
  );
}

export function BuscaCliente({
  aoEscolher,
  aoCadastrar,
  rotulo = 'Cliente',
  autoFocus,
}: Props<ClienteResumo> & {
  /** Mostra "Cadastrar cliente novo". Recebe o nome digitado, ou vazio se era telefone ou CPF. */
  aoCadastrar?: (nome: string) => void;
}) {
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
      novo={
        aoCadastrar && {
          rotulo: 'Cadastrar cliente novo',
          aoPedir: (texto) => {
            aoCadastrar(/\d/.test(texto) ? '' : texto);
          },
        }
      }
    />
  );
}
