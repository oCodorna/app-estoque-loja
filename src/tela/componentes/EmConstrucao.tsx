import { useLocation } from 'react-router';
import { telas } from '../../modulos/telas';
import { EstadoVazio } from './EstadoVazio';
import { Pagina } from './Pagina';

/** Lugar reservado para telas que ainda serão feitas. Apagar quando nenhuma rota usar. */
export function EmConstrucao() {
  const { pathname } = useLocation();
  const titulo = telas.flatMap((t) => t.rotas).find((r) => r.caminho === pathname)?.titulo ?? 'Tela';
  return (
    <Pagina titulo={titulo}>
      <EstadoVazio titulo="Esta tela ainda não está pronta." />
    </Pagina>
  );
}
