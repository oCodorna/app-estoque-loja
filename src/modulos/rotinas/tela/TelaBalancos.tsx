import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import {
  AvisoFixo,
  Botao,
  CampoSelecao,
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { BalancoResumo } from '../contrato';

const SITUACAO = {
  em_andamento: ['rotinas-atencao', 'Contando'],
  concluido: ['rotinas-ok', 'Concluído'],
  cancelado: ['etiqueta', 'Cancelado'],
} as const;

export function TelaBalancos() {
  const navegar = useNavigate();
  const lista = useConsulta('rotinas.balanco.listar');
  const [criando, setCriando] = useState(false);
  const aberto = lista.dados?.find((b) => b.status === 'em_andamento');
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
            Começar balanço
          </Botao>
        )
      }
    >
      {lista.erro && <AvisoFixo nivel="erro">{lista.erro}</AvisoFixo>}
      {aberto && (
        <AvisoFixo
          nivel="info"
          acao={
            <Botao
              tipo="principal"
              onClick={() => {
                abrir(aberto);
              }}
            >
              Continuar contagem
            </Botao>
          }
        >
          Há um balanço em andamento: {aberto.descricao}, com {aberto.pecasContadas} peça(s) contada(s).
        </AvisoFixo>
      )}
      <Tabela
        rotulo="Balanços"
        linhas={lista.dados}
        carregando={lista.carregando}
        chave={(b) => b.id}
        aoAbrir={abrir}
        colunas={[
          { titulo: 'Nº', conteudo: (b) => b.id },
          { titulo: 'O que foi contado', conteudo: (b) => b.descricao },
          { titulo: 'Começou', conteudo: (b) => formatarMomento(b.criadoEm) },
          { titulo: 'Terminou', conteudo: (b) => (b.concluidoEm ? formatarMomento(b.concluidoEm) : '—') },
          { titulo: 'Peças contadas', alinhar: 'direita', conteudo: (b) => b.pecasContadas },
          { titulo: 'Situação', conteudo: (b) => <span className={SITUACAO[b.status][0]}>{SITUACAO[b.status][1]}</span> },
        ]}
        vazio={
          <EstadoVazio titulo="Nenhum balanço feito ainda.">
            Dá para contar a loja inteira ou só uma categoria ou marca, e parar para continuar outro dia.
          </EstadoVazio>
        }
      />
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

function NovoBalanco({ aoFechar, aoCriar }: { aoFechar: () => void; aoCriar: (id: number) => void }) {
  const filtros = useConsulta('rotinas.balanco.filtros');
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [marcaId, setMarcaId] = useState<number | null>(null);
  return (
    <Dialogo titulo="Começar balanço" aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar="Começar a contar"
        aoSalvar={async () => {
          aoCriar(await chamar('rotinas.balanco.criar', { categoriaId, marcaId }));
        }}
      >
        <p>A loja pode continuar vendendo durante a contagem. O estoque só muda no fim, depois que você conferir.</p>
        <CampoSelecao
          rotulo="Categoria"
          vazio="Todas"
          opcoes={(filtros.dados?.categorias ?? []).map((c) => ({ valor: c.id, rotulo: c.nome }))}
          valor={categoriaId}
          aoMudar={setCategoriaId}
        />
        <CampoSelecao
          rotulo="Marca"
          vazio="Todas"
          opcoes={(filtros.dados?.marcas ?? []).map((m) => ({ valor: m.id, rotulo: m.nome }))}
          valor={marcaId}
          aoMudar={setMarcaId}
        />
      </Formulario>
    </Dialogo>
  );
}
