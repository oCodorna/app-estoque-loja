import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { mensagemDoErro } from '../ponte';
import { Botao } from './Botao';
import { Campo } from './Campos';
import { Icone } from './Icone';

const ESPERA_MS = 200;
/** Só números, do tamanho de um código de barras. */
const CODIGO = /^\d{6,}$/;

/**
 * Digita, escolhe na lista com as setas e Enter. Enter sem esperar a lista também funciona: é o que o leitor
 * de código de barras faz (digita o código e manda Enter), e resultado único é escolhido direto.
 */
export function CampoBusca<T>({
  rotulo,
  nome,
  ajuda,
  dica,
  buscar,
  chave,
  mostrar,
  aoEscolher,
  aoLerCodigo,
  novo,
  autoFocus,
}: {
  rotulo: string;
  nome?: string;
  ajuda?: string;
  dica?: string;
  buscar: (texto: string) => Promise<T[]>;
  chave: (item: T) => string | number;
  mostrar: (item: T) => ReactNode;
  aoEscolher: (item: T) => void;
  /**
   * Leitura em sequência: Enter num código de barras limpa o campo na hora e entrega o código, sem esperar a busca.
   * Assim a próxima leitura não se mistura com a anterior.
   */
  aoLerCodigo?: (codigo: string) => void;
  /**
   * Cadastrar o que não existe. O botão fica embaixo do campo e, com a lista aberta, dentro dela: a lista nunca cobre
   * a saída. Sem nada encontrado, Enter de novo também leva ao cadastro. Recebe o que foi digitado.
   */
  novo?: { rotulo: string; aoPedir: (texto: string) => void };
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [itens, setItens] = useState<T[] | null>(null);
  const [ativo, setAtivo] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const idLista = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const pedido = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Texto a que a lista na tela se refere. */
  const buscado = useRef('');
  useEffect(
    () => () => {
      clearTimeout(espera.current);
    },
    [],
  );

  const fechar = () => {
    clearTimeout(espera.current);
    pedido.current += 1;
    setItens(null);
  };
  const escolher = (item: T) => {
    fechar();
    setTexto('');
    setErro(null);
    aoEscolher(item);
  };
  const procurar = async (termo: string, enter: boolean) => {
    clearTimeout(espera.current);
    const numero = ++pedido.current;
    try {
      const achados = await buscar(termo);
      if (numero !== pedido.current) return;
      const unico = achados[0];
      if (enter && achados.length === 1 && unico !== undefined) {
        escolher(unico);
        return;
      }
      buscado.current = termo;
      setErro(null);
      setItens(achados);
      setAtivo(0);
    } catch (falha) {
      if (numero !== pedido.current) return;
      setItens(null);
      setErro(mensagemDoErro(falha));
    }
  };

  // Por cima de tudo: dentro do papel, a rolagem dele cortaria a lista. O campo é a âncora (estilos.css).
  const lista = useRef<HTMLDivElement>(null);
  const aberta = itens !== null;
  useLayoutEffect(() => {
    const campo = raiz.current?.querySelector('input');
    const caixa = lista.current;
    // O jsdom dos testes não abre popover, e com o atributo esconderia a lista.
    if (!caixa || !campo || !('showPopover' in caixa)) return;
    caixa.popover = 'manual';
    caixa.showPopover({ source: campo });
  }, [aberta]);
  const pedirNovo = () => {
    fechar();
    // Ao desistir do cadastro, o cursor volta para o campo: o botão de dentro da lista já não existe.
    raiz.current?.querySelector('input')?.focus();
    novo?.aoPedir(texto.trim());
  };
  const cadastrar = novo && (
    <Botao tipo="discreto" className="campo-busca-novo" onClick={pedirNovo}>
      <Icone nome="mais" tamanho={18} /> {novo.rotulo}
    </Botao>
  );
  return (
    <div
      ref={raiz}
      className="campo-busca"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) fechar();
      }}
    >
      <Campo rotulo={rotulo} nome={nome} ajuda={ajuda} erro={erro}>
        {(p) => (
          <input
            {...p}
            type="text"
            role="combobox"
            data-le-codigo={aoLerCodigo ? '' : undefined}
            autoComplete="off"
            aria-expanded={aberta}
            aria-controls={idLista}
            aria-activedescendant={itens?.length ? `${idLista}-${ativo}` : undefined}
            placeholder={dica}
            autoFocus={autoFocus}
            value={texto}
            onChange={(e) => {
              const novo = e.target.value;
              setTexto(novo);
              setErro(null);
              clearTimeout(espera.current);
              if (novo.trim() === '') fechar();
              else espera.current = setTimeout(() => void procurar(novo, false), ESPERA_MS);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && aberta) {
                e.preventDefault();
                e.stopPropagation();
                fechar();
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!itens) void procurar(texto, false);
                else setAtivo((a) => Math.max(0, Math.min(itens.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1))));
              } else if (e.key === 'Enter' && texto.trim() !== '') {
                e.preventDefault();
                // Lê do campo, não do estado: o leitor digita mais rápido do que a tela se redesenha.
                const codigo = e.currentTarget.value.trim();
                // Lista já na tela para este mesmo texto (referência só de números): vale a linha escolhida.
                const item = itens && buscado.current === e.currentTarget.value ? itens[ativo] : undefined;
                if (item !== undefined) {
                  escolher(item);
                  return;
                }
                if (novo && itens?.length === 0 && buscado.current === e.currentTarget.value) {
                  pedirNovo();
                  return;
                }
                if (aoLerCodigo && CODIGO.test(codigo)) {
                  fechar();
                  setTexto('');
                  setErro(null);
                  aoLerCodigo(codigo);
                  return;
                }
                void procurar(e.currentTarget.value, true);
              }
            }}
          />
        )}
      </Campo>
      {itens && (
        <div ref={lista} className="campo-busca-lista">
          {itens.length === 0 && (
            <p className="campo-busca-nada" role="status">
              Nada encontrado.
            </p>
          )}
          <ul id={idLista} role="listbox" aria-label={rotulo}>
            {itens.map((item, i) => (
              <li
                key={chave(item)}
                id={`${idLista}-${i}`}
                role="option"
                aria-selected={i === ativo}
                onMouseDown={(e) => {
                  e.preventDefault(); // não tirar o foco do campo antes do clique
                }}
                onClick={() => {
                  escolher(item);
                }}
              >
                {mostrar(item)}
              </li>
            ))}
          </ul>
          {cadastrar}
        </div>
      )}
      {/* Com a lista aberta o lugar continua guardado, para nada pular embaixo dela. */}
      {novo && (aberta ? <div className="campo-busca-novo-lugar" /> : cadastrar)}
    </div>
  );
}
