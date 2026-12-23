import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { AvisoFixo, Botao, Dica, EstadoVazio, Icone, Pagina, Tabela, useAvisos, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { RELATORIOS, definicao, type Filtros, type IdRelatorio, type Linha, type NumeroResumo, type Relatorio } from '../contrato';
import { eNumero, formatarValorDe, textoPeriodo } from '../formatar';
import { BarraFiltros } from './BarraFiltros';
import { Grafico } from './Grafico';
import { datasIncompletas, destinoDaAcao, escreverFiltros, lerFiltros } from './filtros-endereco';
import './relatorios.css';

export function TelaRelatorio() {
  const { id = '' } = useParams();
  const navegar = useNavigate();
  if (!(id in RELATORIOS)) {
    return (
      <Pagina titulo="Relatório não encontrado">
        <EstadoVazio titulo="Escolha um relatório na lista." acao={<Botao tipo="principal" onClick={() => void navegar('/relatorios')}>Ver relatórios</Botao>} />
      </Pagina>
    );
  }
  return <Aberto key={id} id={id as IdRelatorio} />;
}

function Aberto({ id }: { id: IdRelatorio }) {
  const def = definicao(id);
  const [endereco, setEndereco] = useSearchParams();
  const navegar = useNavigate();
  const filtros = lerFiltros(id, endereco);
  const mudar = (parte: Partial<Filtros>) => {
    setEndereco(escreverFiltros({ ...filtros, ...parte }), { replace: true });
  };
  const incompleto = datasIncompletas(filtros);
  return (
    <Pagina
      titulo={def.titulo}
      descricao={def.descricao}
      acoes={
        <>
          <Botao onClick={() => void navegar('/relatorios')}>Outros relatórios</Botao>
          {def.acao && <Botao onClick={() => void navegar(destinoDaAcao(id, filtros))}>{def.acao.rotulo}</Botao>}
        </>
      }
    >
      <BarraFiltros id={id} filtros={filtros} mudar={mudar} />
      {incompleto ? <EstadoVazio titulo="Escolha as duas datas para ver o relatório." /> : <Conteudo id={id} filtros={filtros} />}
    </Pagina>
  );
}

function Conteudo({ id, filtros }: { id: IdRelatorio; filtros: Filtros }) {
  const { dados: r, erro, carregando } = useConsulta('relatorios.relatorio.gerar', { id, filtros });
  if (erro) return <AvisoFixo nivel="erro">{erro}</AvisoFixo>;
  if (!r) return <p className="carregando">Calculando…</p>;
  return (
    <div className="relatorios-corpo" aria-busy={carregando}>
      <div className="relatorios-faixa-periodo">
        <p>
          <b>{textoPeriodo(r)}</b>
        </p>
        <Exportar id={id} filtros={filtros} vazio={r.linhas.length === 0 || carregando} />
      </div>
      <Numeros numeros={r.resumo} />
      {r.avisos.map((a) => (
        <AvisoFixo key={a} nivel="info">
          {a}
        </AvisoFixo>
      ))}
      {r.grafico && <Grafico dados={r.grafico} />}
      {r.linhas.length > 0 && <Significados r={r} />}
      <TabelaRelatorio key={r.colunas.map((c) => c.chave).join()} r={r} />
    </div>
  );
}

export function Numeros({ numeros }: { numeros: readonly NumeroResumo[] }) {
  return (
    <ul className="relatorios-numeros">
      {numeros.map((n) => (
        <li key={n.rotulo}>
          <span>
            {n.rotulo} <Dica sobre={n.rotulo}>{n.significado}</Dica>
          </span>
          <strong className={Number(n.valor) < 0 ? 'numero-grande relatorios-negativo' : 'numero-grande'}>{formatarValorDe(n.tipo, n.valor)}</strong>
        </li>
      ))}
    </ul>
  );
}

function Significados({ r }: { r: Relatorio }) {
  const colunas = r.colunas.filter((c) => c.significado);
  if (colunas.length === 0) return null;
  return (
    <details className="relatorios-significados">
      <summary>O que significa cada coluna</summary>
      <dl>
        {colunas.map((c) => (
          <div key={c.chave}>
            <dt>{c.titulo}:</dt> <dd>{c.significado}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function TabelaRelatorio({ r }: { r: Relatorio }) {
  const linhas = useMemo(() => r.linhas.map((l, indice) => ({ ...l, indice })), [r]);
  const comEstilo = linhas.some((l) => l.estilo);
  const colunas = useMemo(
    () =>
      r.colunas.map((c): Coluna<Linha> => {
        const vazio = eNumero(c.tipo) ? Number.NEGATIVE_INFINITY : '';
        return {
          titulo: c.titulo,
          alinhar: eNumero(c.tipo) ? 'direita' : 'esquerda',
          // Numa conta que se lê de cima para baixo, mudar a ordem tiraria o sentido.
          ...(comEstilo ? {} : { ordenarPor: (l: Linha) => l.valores[c.chave] ?? vazio }),
          conteudo: (l) => {
            const valor = l.valores[c.chave];
            const classe = [l.estilo ? `relatorios-${l.estilo}` : '', typeof valor === 'number' && valor < 0 ? 'relatorios-negativo' : ''].join(' ').trim();
            const texto = formatarValorDe(c.tipo, valor);
            return classe ? <span className={classe}>{texto}</span> : texto;
          },
        };
      }),
    [r, comEstilo],
  );
  return (
    <>
      <Tabela
        rotulo={r.titulo}
        linhas={linhas}
        colunas={colunas}
        chave={(l) => l.indice}
        vazio={<EstadoVazio titulo="Nada para mostrar aqui.">{r.periodo ? 'Tente outro período ou tire algum filtro.' : 'Se usou filtros, tente tirar algum.'}</EstadoVazio>}
      />
      {r.total && r.linhas.length > 0 && (
        <p className="relatorios-total">
          <b>Total</b>
          {r.colunas
            .filter((c) => r.total?.[c.chave] != null)
            .map((c) => (
              <span key={c.chave}>
                {c.titulo}: <b>{formatarValorDe(c.tipo, r.total?.[c.chave])}</b>
              </span>
            ))}
        </p>
      )}
    </>
  );
}

function Exportar({ id, filtros, vazio }: { id: IdRelatorio; filtros: Filtros; vazio: boolean }) {
  const avisos = useAvisos();
  const [ocupado, setOcupado] = useState(false);
  const [salvo, setSalvo] = useState<string | null>(null);
  const salvar = async (formato: 'excel' | 'pdf') => {
    setOcupado(true);
    try {
      const arquivo = await chamar('relatorios.relatorio.exportar', { id, filtros, formato });
      if (arquivo) setSalvo(arquivo.nome);
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="relatorios-exportar">
      {salvo && (
        <span role="status">
          Salvo: {salvo}{' '}
          <Botao tipo="discreto" onClick={() => { chamar('relatorios.relatorio.abrirExportado').catch(avisos.erro); }}>
            Abrir arquivo
          </Botao>
        </span>
      )}
      <Botao disabled={vazio || ocupado} onClick={() => void salvar('excel')}>
        <Icone nome="planilha" /> {ocupado ? 'Salvando…' : 'Salvar em Excel'}
      </Botao>
      <Botao disabled={vazio || ocupado} onClick={() => void salvar('pdf')}>
        <Icone nome="recibo" /> Salvar em PDF
      </Botao>
    </div>
  );
}
