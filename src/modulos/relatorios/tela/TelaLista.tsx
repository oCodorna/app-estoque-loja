import { Link } from 'react-router';
import { Pagina } from '../../../tela/componentes';
import { RELATORIOS, type DefinicaoRelatorio } from '../contrato';
import './relatorios.css';

const GRUPOS: DefinicaoRelatorio['grupo'][] = ['Vendas', 'Estoque', 'Dinheiro'];

export function TelaLista() {
  return (
    <Pagina titulo="Relatórios" descricao="Escolha o que quer saber. Todos podem ser salvos em Excel ou PDF.">
      {GRUPOS.map((grupo) => (
        <section key={grupo} className="relatorios-grupo">
          <h2>{grupo}</h2>
          <ul>
            {Object.entries(RELATORIOS)
              .filter(([, r]) => r.grupo === grupo)
              .map(([id, r]) => (
                <li key={id}>
                  <Link className="relatorios-atalho" to={`/relatorios/${id}`}>
                    <b>{r.titulo}</b>
                    <span>{r.descricao}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Pagina>
  );
}
