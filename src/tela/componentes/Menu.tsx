import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import type { SituacaoBackup } from '../../compartilhado/backup';
import type { ModuloTela, RotaTela } from '../modulo';
import { aplicarTema, useTema } from '../tema';
import { Icone, type NomeIcone } from './Icone';
import { EtiquetaDaLoja } from './Marca';

const ICONES: Record<string, NomeIcone> = {
  '/': 'inicio',
  '/vendas/nova': 'vender',
  '/vendas/trocas': 'troca',
  '/vendas/feitas': 'recibo',
  '/vendas/caixa': 'caixa',
  '/vendas/clientes': 'pessoas',
  '/vendas/vendedores': 'vendedor',
  '/estoque/produtos': 'camiseta',
  '/estoque/entradas': 'entrada',
  '/estoque/consulta': 'busca',
  '/estoque/ajustes': 'filtros',
  '/estoque/remarcacao': 'remarcar',
  '/estoque/etiquetas': 'etiquetas',
  '/estoque/fornecedores': 'fornecedor',
  '/estoque/importar': 'planilha',
  '/cadastros/categorias': 'pasta',
  '/cadastros/marcas': 'marca',
  '/cadastros/colecoes': 'colecao',
  '/cadastros/tamanhos': 'tamanhos',
  '/cadastros/cores': 'cores',
  '/rotinas/condicional': 'condicional',
  '/rotinas/fiado': 'fiado',
  '/rotinas/contas': 'contas',
  '/rotinas/balanco': 'balanco',
  '/relatorios': 'relatorios',
  '/configuracoes/loja': 'loja',
  '/configuracoes/backup': 'copiaOk',
};
const ICONES_GRUPO: Record<string, NomeIcone> = { Estoque: 'caixas', Cadastros: 'pasta', Rotinas: 'calendario', Configurações: 'ajustes' };
/** O dia a dia da loja, sempre à vista e nesta ordem. A tela que não estiver aqui vai para a gaveta do grupo dela: nunca some. */
const A_VISTA = [
  '/',
  '/vendas/nova',
  '/vendas/trocas',
  '/vendas/feitas',
  '/vendas/caixa',
  '/vendas/clientes',
  '/estoque/produtos',
  '/estoque/consulta',
  '/rotinas/fiado',
  '/rotinas/condicional',
  '/relatorios',
];
/** Tela que mora na gaveta de outro grupo. */
const OUTRA_GAVETA: Record<string, string> = { '/vendas/vendedores': 'Cadastros' };
const GAVETAS = ['Estoque', 'Cadastros', 'Rotinas', 'Configurações'];
const ALTURA_NA_GAVETA = 44;

function separar(telas: readonly ModuloTela[]) {
  const todas = telas.flatMap((t) => t.rotas.filter((r) => !r.foraDoMenu).map((rota) => ({ rota, grupo: OUTRA_GAVETA[rota.caminho] ?? t.grupo })));
  const aVista = A_VISTA.flatMap((caminho) => todas.filter((t) => t.rota.caminho === caminho).map((t) => t.rota));
  const resto = todas.filter((t) => !A_VISTA.includes(t.rota.caminho));
  const nomes = [...new Set([...GAVETAS, ...resto.map((t) => t.grupo)])];
  const gavetas = nomes.map((grupo) => ({ grupo, rotas: resto.filter((t) => t.grupo === grupo).map((t) => t.rota) }));
  return { aVista, gavetas: gavetas.filter((g) => g.rotas.length > 0) };
}

const estaEm = (pathname: string, r: RotaTela) => pathname === r.caminho || pathname.startsWith(`${r.caminho}/`);

function Item({ rota, aoEscolher, aoLado }: { rota: RotaTela; aoEscolher?: () => void; aoLado?: ReactNode }) {
  return (
    <li className={aoLado ? 'menu-com-lupa' : undefined}>
      <NavLink className="menu-item" to={rota.caminho} end={rota.caminho === '/'} onClick={aoEscolher}>
        <Icone nome={ICONES[rota.caminho] ?? 'etiqueta'} />
        <span>{rota.titulo}</span>
      </NavLink>
      {aoLado}
    </li>
  );
}

/** O que a seta de "há mais itens" cobre no pé da lista, com uma folga. */
const COBERTO_PELA_SETA = 34;

/** O lugar onde a pessoa está fica à vista e inteiro, mesmo quando é o último da lista e a janela é baixa. */
function mostrarOndeEstou(lista: HTMLElement) {
  const daqui = lista.querySelector<HTMLElement>('[aria-current]')?.getBoundingClientRect();
  if (!daqui) return;
  const moldura = lista.getBoundingClientRect();
  const falta = daqui.bottom + COBERTO_PELA_SETA - moldura.bottom;
  const sobra = daqui.top - moldura.top;
  // jsdom não tem scrollBy.
  if (falta > 0 || sobra < 0) lista.scrollBy?.(0, falta > 0 ? falta : sobra);
}

/** Diz se há item escondido embaixo e se a lista já rolou (algum escondido em cima). */
function useEscondidos(): [RefObject<HTMLDivElement | null>, boolean, boolean] {
  const lista = useRef<HTMLDivElement>(null);
  const [temMais, setTemMais] = useState(false);
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const el = lista.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const medir = () => {
      setTemMais(el.scrollHeight - el.clientHeight - el.scrollTop > 8);
      setRolou(el.scrollTop > 4);
    };
    // A janela mudou de tamanho: o item escolhido pode ter saído da vista.
    const olho = new ResizeObserver(() => {
      mostrarOndeEstou(el);
      medir();
    });
    olho.observe(el);
    el.addEventListener('scroll', medir, { passive: true });
    return () => {
      olho.disconnect();
      el.removeEventListener('scroll', medir);
    };
  }, []);
  return [lista, temMais, rolou];
}

export function Menu({
  telas,
  loja,
  backup,
  aoProcurar,
}: {
  telas: readonly ModuloTela[];
  loja: string;
  backup: SituacaoBackup;
  /** Põe a lupa na linha do Início. */
  aoProcurar?: (abrir: true) => void;
}) {
  const lupa = aoProcurar && (
    <button
      type="button"
      className="menu-item menu-lupa"
      aria-label="Buscar tela, produto ou cliente"
      title="Buscar (Ctrl+K)"
      onClick={() => {
        aoProcurar(true);
      }}
    >
      <Icone nome="busca" />
    </button>
  );
  const [aberto, setAberto] = useState<{ grupo: string; topo: number } | null>(null);
  const { pathname } = useLocation();
  const [lista, temMais, rolou] = useEscondidos();
  const { aVista, gavetas } = useMemo(() => separar(telas), [telas]);
  const fechar = () => {
    setAberto(null);
  };

  useEffect(() => {
    if (lista.current) mostrarOndeEstou(lista.current);
  }, [pathname, lista]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.menu-grupo-aberto')) setAberto(null);
    };
    // A altura da gaveta foi calculada para a janela de antes: noutra, ela poderia abrir fora da vista.
    const mudou = () => {
      setAberto(null);
    };
    document.addEventListener('pointerdown', fora);
    window.addEventListener('resize', mudou);
    return () => {
      document.removeEventListener('pointerdown', fora);
      window.removeEventListener('resize', mudou);
    };
  }, [aberto]);

  const gaveta = ({ grupo, rotas }: { grupo: string; rotas: RotaTela[] }) => {
    const deste = aberto?.grupo === grupo;
    const aqui = rotas.some((r) => estaEm(pathname, r));
    const id = `menu-${grupo}`;
    return (
      <div
        key={grupo}
        className={deste ? 'menu-grupo-aberto' : undefined}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !deste) return;
          e.stopPropagation();
          e.currentTarget.querySelector('button')?.focus();
          fechar();
        }}
        onBlur={(e) => {
          if (deste && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) fechar();
        }}
      >
        <button
          type="button"
          className={aqui ? 'menu-item menu-item-aqui' : 'menu-item'}
          aria-expanded={deste}
          aria-controls={id}
          aria-current={aqui || undefined}
          onClick={(e) => {
            const altura = rotas.length * ALTURA_NA_GAVETA + 22;
            const topo = Math.max(8, Math.min(e.currentTarget.getBoundingClientRect().top - 10, window.innerHeight - altura - 8));
            setAberto(deste ? null : { grupo, topo });
          }}
        >
          <Icone nome={ICONES_GRUPO[grupo] ?? 'etiqueta'} />
          <span>{grupo}</span>
          <Icone nome="direita" tamanho={16} className="menu-seta" />
        </button>
        {deste && (
          <ul id={id} className="menu-gaveta" aria-label={grupo} style={{ top: aberto.topo }}>
            {rotas.map((r) => (
              <Item key={r.caminho} rota={r} aoEscolher={fechar} />
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <nav className="menu" aria-label="Menu principal">
      <EtiquetaDaLoja nome={loja} />
      <div className={rolou ? 'menu-rolagem menu-rolou' : 'menu-rolagem'} ref={lista}>
        <ul>
          {aVista.map((r) => (
            <Item key={r.caminho} rota={r} aoLado={r.caminho === '/' ? lupa : undefined} />
          ))}
        </ul>
        <div className="menu-gavetas">{gavetas.map(gaveta)}</div>
      </div>
      {temMais && (
        // Só para o mouse: com Tab, o navegador já rola até o item.
        <div className="menu-mais" aria-hidden="true">
          <button type="button" tabIndex={-1} onClick={() => lista.current?.scrollTo({ top: lista.current.scrollHeight })}>
            <Icone nome="baixo" tamanho={18} />
          </button>
        </div>
      )}
      <Pe backup={backup} />
    </nav>
  );
}

const TEXTO_COPIA = { ok: 'Em dia', atencao: 'Precisa de atenção', erro: 'Não foi feita' } as const;

/** Pé do menu: a situação da cópia de segurança, sempre à vista e fora do caminho, e a troca de tema. */
function Pe({ backup }: { backup: SituacaoBackup }) {
  const navegar = useNavigate();
  const tema = useTema();
  const outro = tema === 'claro' ? 'escuro' : 'claro';
  return (
    <div className={`menu-pe menu-pe-${backup.nivel}`}>
      <button type="button" className="menu-item" title={backup.mensagem ?? undefined} onClick={() => void navegar('/configuracoes/backup')}>
        <Icone nome={backup.nivel === 'ok' ? 'copiaOk' : 'copiaAtencao'} tamanho={18} />
        <span>
          Cópia de segurança
          <small>{TEXTO_COPIA[backup.nivel]}</small>
        </span>
      </button>
      <button
        type="button"
        className="menu-item menu-tema"
        aria-label={`Usar tema ${outro}`}
        title={`Usar tema ${outro}`}
        onClick={() => {
          aplicarTema(outro);
        }}
      >
        <Icone nome={tema === 'claro' ? 'lua' : 'sol'} />
      </button>
    </div>
  );
}
