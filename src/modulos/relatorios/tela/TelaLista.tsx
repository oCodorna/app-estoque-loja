import { Link } from 'react-router';
import { Icone, Pagina, type NomeIcone } from '../../../tela/componentes';
import { RELATORIOS, type DefinicaoRelatorio, type IdRelatorio } from '../contrato';
import './relatorios.css';

const GRUPOS: { nome: DefinicaoRelatorio['grupo']; icone: NomeIcone }[] = [
  { nome: 'Vendas', icone: 'vender' },
  { nome: 'Estoque', icone: 'caixas' },
  { nome: 'Dinheiro', icone: 'moedas' },
];
const ICONES: Record<IdRelatorio, NomeIcone> = {
  'vendas-periodo': 'relatorios',
  'vendas-por': 'pizza',
  'vendas-formas': 'cartao',
  'mais-vendidos': 'camiseta',
  'curva-abc': 'estrela',
  'estoque-posicao': 'caixas',
  'pecas-paradas': 'parada',
  'grade-furada': 'gradeFurada',
  reposicao: 'entrada',
  resultado: 'acerto',
  lucro: 'subiu',
  caixas: 'caixa',
  fiado: 'fiado',
  contas: 'contas',
  condicionais: 'condicional',
};

export function TelaLista() {
  return (
    <Pagina titulo="Relatórios" descricao="Escolha o que quer saber. Todos podem ser salvos em Excel ou PDF.">
      <div className="relatorios-grupos">
        {GRUPOS.map(({ nome, icone }) => (
          <section key={nome} className="relatorios-grupo">
            <h2>
              <Icone nome={icone} /> {nome}
            </h2>
            <ul>
              {(Object.entries(RELATORIOS) as [IdRelatorio, DefinicaoRelatorio][])
                .filter(([, r]) => r.grupo === nome)
                .map(([id, r]) => (
                  <li key={id}>
                    <Link className="relatorios-atalho" to={`/relatorios/${id}`}>
                      <Icone nome={ICONES[id]} tamanho={22} />
                      <b>{r.titulo}</b>
                      <span>{r.descricao}</span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </Pagina>
  );
}
