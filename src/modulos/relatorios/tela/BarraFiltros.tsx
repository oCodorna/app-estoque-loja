import { useEffect, useId, useRef, useState } from 'react';
import { Botao, CampoData, CampoNumero, CampoSelecao, CampoTexto, Icone } from '../../../tela/componentes';
import { useConsulta } from '../../../tela/ponte';
import { PERIODOS, ROTULO_FILTRO, definicao, usaPeriodo, type Filtros, type IdRelatorio, type TipoPeriodo } from '../contrato';

const ESPERA_DIGITAR_MS = 400;

/**
 * O campo manda no que mostra; o filtro só muda quando a pessoa para de digitar um instante. Se o campo seguisse o
 * filtro, uma letra digitada enquanto o relatório recalcula se perderia.
 */
function useDigitado<T>(inicial: T, aoParar: (valor: T) => void): [T, (valor: T) => void] {
  const [valor, setValor] = useState(inicial);
  const enviado = useRef(inicial);
  const enviar = useRef(aoParar);
  useEffect(() => {
    enviar.current = aoParar;
  });
  useEffect(() => {
    if (enviado.current === valor) return;
    const espera = setTimeout(() => {
      enviado.current = valor;
      enviar.current(valor);
    }, ESPERA_DIGITAR_MS);
    return () => {
      clearTimeout(espera);
    };
  }, [valor]);
  return [valor, setValor];
}

export function BarraFiltros({
  id,
  filtros,
  mudar,
}: {
  id: IdRelatorio;
  filtros: Filtros;
  mudar: (parte: Partial<Filtros>) => void;
}) {
  const def = definicao(id);
  const listas = useConsulta('relatorios.filtros.listar');
  const [busca, setBusca] = useDigitado(filtros.busca ?? '', (v) => { mudar({ busca: v || undefined }); });
  const [dias, setDias] = useDigitado<number | null>(filtros.dias ?? def.dias?.padrao ?? null, (v) => { mudar({ dias: v || undefined }); });
  const [cobrir, setCobrir] = useDigitado<number | null>(filtros.cobrir ?? def.cobrir?.padrao ?? null, (v) => { mudar({ cobrir: v || undefined }); });
  const porLista = def.listas ?? [];
  const usados = porLista.filter((campo) => filtros[campo] !== undefined).length;
  // Chegou já filtrado (pelo Início ou por "voltar"): o filtro que está valendo tem de estar à vista.
  const idMais = useId();
  const [aberto, setAberto] = useState(usados > 0);
  const camposDeLista = porLista.map((campo) => (
    <CampoSelecao
      key={campo}
      rotulo={ROTULO_FILTRO[campo]}
      vazio={campo === 'fornecedorId' || campo === 'vendedorId' ? 'Todos' : 'Todas'}
      valor={filtros[campo] ?? null}
      opcoes={(listas.dados?.[campo] ?? []).map((o) => ({ valor: o.id, rotulo: o.nome }))}
      aoMudar={(v) => { mudar({ [campo]: v ?? undefined }); }}
    />
  ));
  // Um só não vale um botão para esconder.
  const recolhe = porLista.length > 1;
  return (
    <div className="relatorios-filtros" role="group" aria-label="Filtros">
      {usaPeriodo(id, filtros) && <EscolhaPeriodo filtros={filtros} mudar={mudar} />}
      {def.situacao && (
        <CampoSelecao rotulo="Mostrar" valor={filtros.situacao ?? null} opcoes={def.situacao} aoMudar={(v) => { mudar({ situacao: v ?? undefined }); }} />
      )}
      {def.agrupar && (
        <CampoSelecao rotulo="Separar por" valor={filtros.agrupar ?? null} opcoes={def.agrupar} aoMudar={(v) => { mudar({ agrupar: v ?? undefined }); }} />
      )}
      {def.dias && <CampoNumero rotulo={def.dias.rotulo} valor={dias} aoMudar={setDias} {...(def.dias.padrao === undefined ? { ajuda: 'Vazio usa o dos Dados da loja.' } : {})} />}
      {def.cobrir && <CampoNumero rotulo={def.cobrir.rotulo} valor={cobrir} aoMudar={setCobrir} />}
      {def.busca && (
        <div className="relatorios-filtro-busca">
          <CampoTexto rotulo="Buscar" dica={def.busca} valor={busca} aoMudar={setBusca} />
        </div>
      )}
      {recolhe ? (
        <>
          <Botao tipo="discreto" aria-expanded={aberto} aria-controls={idMais} onClick={() => { setAberto(!aberto); }}>
            <Icone nome="filtros" tamanho={18} /> Mais filtros{usados > 0 && ` (${usados})`}
          </Botao>
          <div className="relatorios-mais-filtros" id={idMais} hidden={!aberto}>
            {camposDeLista}
          </div>
        </>
      ) : (
        camposDeLista
      )}
    </div>
  );
}

function EscolhaPeriodo({ filtros, mudar }: { filtros: Filtros; mudar: (parte: Partial<Filtros>) => void }) {
  const nome = useId();
  return (
    <div className="relatorios-periodo">
      <fieldset>
        <legend>Período</legend>
        {(Object.entries(PERIODOS) as [TipoPeriodo, string][]).map(([valor, rotulo]) => (
          <label key={valor}>
            <input type="radio" name={nome} checked={filtros.periodo === valor} onChange={() => { mudar({ periodo: valor }); }} />
            <span>{rotulo}</span>
          </label>
        ))}
      </fieldset>
      {filtros.periodo === 'escolher' && (
        <div className="relatorios-datas">
          <CampoData rotulo="De" valor={filtros.inicio ?? ''} aoMudar={(v) => { mudar({ inicio: v }); }} />
          <CampoData rotulo="Até" valor={filtros.fim ?? ''} aoMudar={(v) => { mudar({ fim: v }); }} />
        </div>
      )}
    </div>
  );
}
