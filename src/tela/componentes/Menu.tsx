import { useEffect, useState } from 'react';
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
/** O dia a dia do balcão fica sempre à vista. Os outros grupos abrem uma gaveta ao lado. */
const SEMPRE_ABERTO = 'Vendas';
const ALTURA_ITEM = 44;

const doMenu = (modulo: ModuloTela) => modulo.rotas.filter((r) => r.caminho !== '/' && !r.foraDoMenu);
const estaEm = (pathname: string, r: RotaTela) => pathname === r.caminho || pathname.startsWith(`${r.caminho}/`);

function Item({ rota, aoEscolher }: { rota: RotaTela; aoEscolher?: () => void }) {
  return (
    <li>
      <NavLink className="menu-item" to={rota.caminho} end={rota.caminho === '/'} onClick={aoEscolher}>
        <Icone nome={ICONES[rota.caminho] ?? 'etiqueta'} />
        <span>{rota.titulo}</span>
      </NavLink>
    </li>
  );
}

export function Menu({ telas, loja, backup }: { telas: readonly ModuloTela[]; loja: string; backup: SituacaoBackup }) {
  const [aberto, setAberto] = useState<{ grupo: string; topo: number } | null>(null);
  const { pathname } = useLocation();
  const inicio = telas.flatMap((t) => t.rotas).find((r) => r.caminho === '/');
  const fechar = () => {
    setAberto(null);
  };

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.menu-grupo-aberto')) setAberto(null);
    };
    document.addEventListener('pointerdown', fora);
    return () => {
      document.removeEventListener('pointerdown', fora);
    };
  }, [aberto]);

  const gaveta = (modulo: ModuloTela, rotas: RotaTela[]) => {
    const deste = aberto?.grupo === modulo.grupo;
    const atual = rotas.find((r) => estaEm(pathname, r));
    const id = `menu-${modulo.grupo}`;
    return (
      <div
        key={modulo.grupo}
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
          className={atual ? 'menu-item menu-item-aqui' : 'menu-item'}
          aria-expanded={deste}
          aria-controls={id}
          onClick={(e) => {
            const altura = rotas.length * ALTURA_ITEM + 22;
            const topo = Math.max(8, Math.min(e.currentTarget.getBoundingClientRect().top - 10, window.innerHeight - altura - 8));
            setAberto(deste ? null : { grupo: modulo.grupo, topo });
          }}
        >
          <Icone nome={ICONES_GRUPO[modulo.grupo] ?? 'etiqueta'} />
          <span>
            {modulo.grupo}
            {atual && <small>{atual.titulo}</small>}
          </span>
          <Icone nome="direita" tamanho={16} className="menu-seta" />
        </button>
        {deste && (
          <ul id={id} className="menu-gaveta" aria-label={modulo.grupo} style={{ top: aberto.topo }}>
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
      <div className="menu-rolagem">
        {inicio && (
          <ul>
            <Item rota={inicio} />
          </ul>
        )}
        {telas.map((modulo) => {
          const rotas = doMenu(modulo);
          const [unica] = rotas;
          if (!unica) return null;
          if (modulo.grupo === SEMPRE_ABERTO) {
            return (
              <section key={modulo.grupo}>
                <h2>{modulo.grupo}</h2>
                <ul>
                  {rotas.map((r) => (
                    <Item key={r.caminho} rota={r} />
                  ))}
                </ul>
                <div className="menu-separa" />
              </section>
            );
          }
          if (rotas.length > 1) return gaveta(modulo, rotas);
          return (
            <ul key={modulo.grupo}>
              <Item rota={unica} />
            </ul>
          );
        })}
      </div>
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
    <div className="menu-pe">
      <button
        type="button"
        className={`menu-item menu-copia-${backup.nivel}`}
        title={backup.mensagem ?? undefined}
        onClick={() => void navegar('/configuracoes/backup')}
      >
        <Icone nome={backup.nivel === 'ok' ? 'copiaOk' : 'copiaAtencao'} />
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
