import { NavLink } from 'react-router';
import type { ModuloTela, RotaTela } from '../modulo';

export function Menu({ telas }: { telas: readonly ModuloTela[] }) {
  const inicio = telas.flatMap((t) => t.rotas).find((r) => r.caminho === '/');
  const item = (r: RotaTela) => (
    <li key={r.caminho}>
      <NavLink to={r.caminho} end={r.caminho === '/' || r.caminho.split('/').length === 2}>
        {r.titulo}
      </NavLink>
    </li>
  );
  return (
    <nav className="menu" aria-label="Menu principal">
      <p className="menu-titulo">Estoque da Loja</p>
      {inicio && <ul>{item(inicio)}</ul>}
      {telas.map((modulo) => {
        const rotas = modulo.rotas.filter((r) => r.caminho !== '/' && !r.foraDoMenu);
        if (rotas.length === 0) return null;
        return (
          <section key={modulo.grupo}>
            <h2>{modulo.grupo}</h2>
            <ul>{rotas.map(item)}</ul>
          </section>
        );
      })}
    </nav>
  );
}
