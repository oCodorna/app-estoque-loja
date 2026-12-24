import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { formatarDinheiro } from '../../compartilhado/dinheiro';
import { normalizar } from '../../compartilhado/texto';
import type { ModuloTela } from '../modulo';
import { chamar, mensagemDoErro } from '../ponte';
import { Dialogo } from './Dialogo';
import { Icone, type NomeIcone } from './Icone';
import { codigoDesconhecido } from './leitor';

const ESPERA_MS = 200;
const POR_GRUPO = 5;
/** O mesmo do CampoBusca: só números, do tamanho de um código de barras. */
const CODIGO = /^\d{6,}$/;

interface Achado {
  destino: string;
  titulo: string;
  detalhe?: string;
  icone: NomeIcone;
}
interface Grupo {
  nome: string;
  achados: Achado[];
}

/** Telas do menu em que todas as palavras digitadas começam alguma palavra do nome. */
function acharTelas(telas: readonly ModuloTela[], texto: string): Achado[] {
  const palavras = normalizar(texto).split(/\s+/).filter(Boolean);
  return telas
    .flatMap((t) => t.rotas.filter((r) => !r.foraDoMenu).map((r) => ({ rota: r, grupo: t.grupo })))
    .filter(({ rota }) => {
      const nome = normalizar(rota.titulo).split(/\s+/);
      return palavras.every((p) => nome.some((n) => n.startsWith(p)));
    })
    .slice(0, POR_GRUPO)
    .map(({ rota }) => ({ destino: rota.caminho, titulo: rota.titulo, icone: 'direita' as const }));
}

async function acharTudo(telas: readonly ModuloTela[], texto: string): Promise<Grupo[]> {
  const [produtos, clientes] = await Promise.all([
    chamar('estoque.produtos.listar', { texto }),
    chamar('comum.clientes.buscar', { texto, limite: POR_GRUPO }),
  ]);
  return [
    { nome: 'Telas', achados: acharTelas(telas, texto) },
    {
      nome: 'Produtos',
      achados: produtos.slice(0, POR_GRUPO).map((p) => ({
        destino: `/estoque/consulta/${p.id}`,
        titulo: p.nome,
        detalhe: [p.referencia, formatarDinheiro(p.precoMinCentavos), `${p.disponivel} na loja`].filter(Boolean).join(' · '),
        icone: 'camiseta' as const,
      })),
    },
    {
      nome: 'Clientes',
      achados: clientes.map((c) => ({
        destino: `/vendas/clientes/${c.id}`,
        titulo: c.nome,
        detalhe: [c.telefone, c.dividaCentavos > 0 && `deve ${formatarDinheiro(c.dividaCentavos)}`].filter(Boolean).join(' · '),
        icone: 'pessoas' as const,
      })),
    },
  ].filter((g) => g.achados.length > 0);
}

/**
 * Busca de telas, produtos e clientes, com Ctrl+K ou pela lupa do menu. Não abre por cima de outro diálogo. Aberta, o leitor de
 * código de barras escreve no campo dela e leva à peça; fechada, só escuta o Ctrl+K.
 */
export function Procurar({ telas, aberta, aoMudar }: { telas: readonly ModuloTela[]; aberta: boolean; aoMudar: (aberta: boolean) => void }) {
  useEffect(() => {
    const ouvir = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) aoMudar(true);
    };
    window.addEventListener('keydown', ouvir);
    return () => {
      window.removeEventListener('keydown', ouvir);
    };
  }, [aoMudar]);
  if (!aberta) return null;
  return (
    <Janela
      telas={telas}
      aoFechar={() => {
        aoMudar(false);
      }}
    />
  );
}

function Janela({ telas, aoFechar }: { telas: readonly ModuloTela[]; aoFechar: () => void }) {
  const navegar = useNavigate();
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const pedido = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Texto a que a lista na tela se refere. */
  const [resposta, setResposta] = useState<{ texto: string; grupos: Grupo[] } | null>(null);
  const [texto, setTexto] = useState('');
  const [ativo, setAtivo] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const todos = useMemo(() => (resposta?.grupos ?? []).flatMap((g) => g.achados), [resposta]);

  useEffect(
    () => () => {
      clearTimeout(espera.current);
      pedido.current += 1;
    },
    [],
  );
  useEffect(() => {
    document.getElementById(`${id}-${ativo}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, ativo]);

  const ir = (destino: string) => {
    aoFechar();
    void navegar(destino);
  };
  /** `enter`: a pessoa (ou o leitor) não esperou a lista. Achado único abre direto. */
  const procurar = async (termo: string, enter: boolean) => {
    clearTimeout(espera.current);
    const numero = ++pedido.current;
    try {
      if (enter && CODIGO.test(termo)) {
        const peca = await chamar('comum.pecas.porCodigo', { codigo: termo });
        if (numero !== pedido.current) return;
        if (peca) {
          ir(`/estoque/consulta/${peca.produtoId}`);
          return;
        }
      }
      const grupos = await acharTudo(telas, termo);
      if (numero !== pedido.current) return;
      const achados = grupos.flatMap((g) => g.achados);
      const unico = achados[0];
      if (enter && unico && achados.length === 1) {
        ir(unico.destino);
        return;
      }
      setResposta({ texto: termo, grupos });
      setAtivo(0);
      setErro(enter && achados.length === 0 && CODIGO.test(termo) ? codigoDesconhecido(termo) : null);
      // A próxima leitura entra no lugar deste texto, não no fim dele.
      if (enter) campo.current?.select();
    } catch (falha) {
      if (numero !== pedido.current) return;
      setResposta(null);
      setErro(mensagemDoErro(falha));
    }
  };

  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (todos.length > 0) setAtivo((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + todos.length) % todos.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Lê do campo, não do estado: o leitor digita mais rápido do que a tela se redesenha.
      const termo = e.currentTarget.value.trim();
      const escolhido = resposta?.texto === termo ? todos[ativo] : undefined;
      if (escolhido) ir(escolhido.destino);
      else if (termo) void procurar(termo, true);
    }
  };

  let indice = -1;
  return (
    <Dialogo titulo="Buscar" aoFechar={aoFechar}>
      {/* As teclas da tela de trás (F9 em Vender) não valem com a busca aberta. */}
      <div
        className="procurar"
        onKeyDown={(e) => {
          e.stopPropagation();
        }}
      >
        <input
          ref={campo}
          type="text"
          role="combobox"
          className="procurar-campo"
          aria-label="Tela, produto ou cliente"
          placeholder="Tela, produto ou cliente"
          autoComplete="off"
          aria-expanded={todos.length > 0}
          aria-controls={id}
          aria-activedescendant={todos.length > 0 ? `${id}-${ativo}` : undefined}
          value={texto}
          onChange={(e) => {
            const novo = e.target.value;
            setTexto(novo);
            setErro(null);
            clearTimeout(espera.current);
            pedido.current += 1;
            if (novo.trim() === '') setResposta(null);
            else espera.current = setTimeout(() => void procurar(novo.trim(), false), ESPERA_MS);
          }}
          onKeyDown={tecla}
          onBlur={(e) => {
            // Clique num canto vazio do diálogo não pode deixar o leitor sem onde escrever.
            if (!e.relatedTarget) e.currentTarget.focus();
          }}
        />
        <div className="procurar-achados">
          {erro ? (
            <p role="alert">{erro}</p>
          ) : !resposta ? (
            <p className="secundario">Digite o começo do nome, ou passe o leitor numa peça.</p>
          ) : (
            todos.length === 0 && <p role="status">Nada encontrado para "{resposta.texto}".</p>
          )}
          <div id={id} role="listbox" aria-label="Encontrados">
            {!erro &&
              resposta?.grupos.map((g) => (
                <div key={g.nome} role="group" aria-label={g.nome}>
                  <p className="procurar-grupo" aria-hidden="true">
                    {g.nome}
                  </p>
                  {g.achados.map((a) => {
                    const i = ++indice;
                    return (
                      <div
                        key={a.destino}
                        id={`${id}-${i}`}
                        role="option"
                        aria-selected={i === ativo}
                        className="procurar-achado"
                        onMouseDown={(e) => {
                          e.preventDefault(); // não tirar o foco do campo antes do clique
                        }}
                        onMouseMove={() => {
                          setAtivo(i);
                        }}
                        onClick={() => {
                          ir(a.destino);
                        }}
                      >
                        <Icone nome={a.icone} />
                        <span>
                          <b>{a.titulo}</b>
                          {a.detalhe && <small>{a.detalhe}</small>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        </div>
        <p className="secundario procurar-teclas">
          <kbd>↑</kbd> <kbd>↓</kbd> escolher <kbd>Enter</kbd> abrir <kbd>Esc</kbd> fechar
        </p>
      </div>
    </Dialogo>
  );
}
