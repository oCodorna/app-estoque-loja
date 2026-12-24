import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import {
  AvisoFixo,
  Botao,
  CampoSelecao,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Situacao,
  Tabela,
} from '../../../tela/componentes';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import type { BalancoResumo } from '../contrato';
import './contas-balanco.css';

export function TelaBalancos() {
  const navegar = useNavigate();
  const lista = useConsulta('rotinas.balanco.listar');
  const [criando, setCriando] = useState(false);
  const aberto = lista.dados?.find((b) => b.status === 'em_andamento');
  const anteriores = lista.dados?.filter((b) => b.status !== 'em_andamento');
  const abrir = (b: BalancoResumo) =>
    void navegar(b.status === 'em_andamento' ? `/rotinas/balanco/${b.id}` : `/rotinas/balanco/${b.id}/revisao`);
  return (
    <Pagina
      titulo="Balanço"
      descricao="Conte as peças da loja e acerte o estoque do programa."
      acoes={
        lista.dados &&
        !aberto && (
          <Botao
            tipo="principal"
            onClick={() => {
              setCriando(true);
            }}
          >
            <Icone nome="mais" />
            Começar balanço
          </Botao>
        )
      }
    >
      {lista.erro && <AvisoFixo nivel="erro">{lista.erro}</AvisoFixo>}
      {aberto && (
        <section className="rotinas-balanco-aberto" aria-label="Balanço em andamento">
          <p className="rotinas-balanco-contadas">
            <strong>{aberto.pecasContadas}</strong>
            <span>{aberto.pecasContadas === 1 ? 'peça contada' : 'peças contadas'}</span>
          </p>
          <div>
            <h2>{aberto.descricao}</h2>
            <p>Balanço em andamento desde {formatarMomento(aberto.criadoEm)}. A contagem está guardada.</p>
          </div>
          <Botao
            tipo="principal"
            onClick={() => {
              abrir(aberto);
            }}
          >
            Continuar contagem
            <Icone nome="direita" />
          </Botao>
        </section>
      )}
      {!(aberto && anteriores?.length === 0) && (
        <Tabela
          rotulo="Balanços"
          titulo={aberto && 'Balanços anteriores'}
          linhas={anteriores}
          carregando={lista.carregando}
          chave={(b) => b.id}
          aoAbrir={abrir}
          colunas={[
            {
              titulo: 'O que foi contado',
              conteudo: (b) => (
                <>
                  <b>{b.descricao}</b> {b.status === 'cancelado' && <Situacao>Cancelado</Situacao>}
                  <div className="secundario">Balanço nº {b.id}</div>
                </>
              ),
            },
            { titulo: 'Começou', conteudo: (b) => formatarMomento(b.criadoEm) },
            { titulo: 'Terminou', conteudo: (b) => (b.concluidoEm ? formatarMomento(b.concluidoEm) : '—') },
            { titulo: 'Peças contadas', alinhar: 'direita', conteudo: (b) => b.pecasContadas },
          ]}
          vazio={
            <EstadoVazio icone="balanco" titulo="Nenhum balanço feito ainda.">
              Dá para contar a loja inteira ou só uma categoria ou marca, e parar para continuar outro dia.
            </EstadoVazio>
          }
        />
      )}
      {criando && (
        <NovoBalanco
          aoFechar={() => {
            setCriando(false);
          }}
          aoCriar={(id) => void navegar(`/rotinas/balanco/${id}`)}
        />
      )}
    </Pagina>
  );
}

type Parte = 'tudo' | 'categoria' | 'marca';
const PARTES: { valor: Parte; titulo: string; detalhe: string }[] = [
  { valor: 'tudo', titulo: 'A loja inteira', detalhe: 'Todas as peças, de uma vez ou em vários dias.' },
  { valor: 'categoria', titulo: 'Uma categoria', detalhe: 'Só as calças, por exemplo. Dá para escolher também a marca.' },
  { valor: 'marca', titulo: 'Uma marca', detalhe: 'Tudo o que a loja tem de uma marca.' },
];

function NovoBalanco({ aoFechar, aoCriar }: { aoFechar: () => void; aoCriar: (id: number) => void }) {
  const filtros = useConsulta('rotinas.balanco.filtros');
  const [parte, setParte] = useState<Parte>('tudo');
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [marcaId, setMarcaId] = useState<number | null>(null);
  const grupo = useId();
  return (
    <Dialogo titulo="Começar balanço" aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar="Começar a contar"
        aoSalvar={async () => {
          if (parte === 'categoria' && categoriaId === null) throw new ErroOperacao({ codigo: 'validacao', mensagem: 'Escolha a categoria.', campo: 'categoriaId' });
          if (parte === 'marca' && marcaId === null) throw new ErroOperacao({ codigo: 'validacao', mensagem: 'Escolha a marca.', campo: 'marcaId' });
          aoCriar(
            await chamar('rotinas.balanco.criar', {
              categoriaId: parte === 'categoria' ? categoriaId : null,
              marcaId: parte === 'tudo' ? null : marcaId,
            }),
          );
        }}
      >
        <fieldset className="rotinas-partes">
          <legend>O que você vai contar?</legend>
          {PARTES.map((p) => (
            <label key={p.valor}>
              <input
                type="radio"
                name={grupo}
                checked={parte === p.valor}
                onChange={() => {
                  setParte(p.valor);
                  setMarcaId(null);
                }}
              />
              <span>
                <b>{p.titulo}</b>
                <small>{p.detalhe}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {parte !== 'tudo' && (
          <div className="campos-lado-a-lado">
            {parte === 'categoria' && (
              <CampoSelecao
                rotulo="Categoria"
                nome="categoriaId"
                vazio="Escolha"
                opcoes={(filtros.dados?.categorias ?? []).map((c) => ({ valor: c.id, rotulo: c.nome }))}
                valor={categoriaId}
                aoMudar={setCategoriaId}
              />
            )}
            <CampoSelecao
              rotulo="Marca"
              nome="marcaId"
              vazio={parte === 'marca' ? 'Escolha' : 'Todas'}
              opcoes={(filtros.dados?.marcas ?? []).map((m) => ({ valor: m.id, rotulo: m.nome }))}
              valor={marcaId}
              aoMudar={setMarcaId}
            />
          </div>
        )}
        <p className="secundario">A loja pode continuar vendendo durante a contagem. O estoque só muda no fim, depois que você conferir.</p>
      </Formulario>
    </Dialogo>
  );
}
