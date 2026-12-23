import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  CampoCaixa,
  CampoDinheiro,
  CampoNumero,
  CampoTexto,
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { DespesaFixa } from '../contrato';
import { novoPedido, useAcao } from './comuns';
import { CamposClassificacao, type Classificacao } from './DialogosConta';

export function TelaDespesasFixas() {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const fixas = useConsulta('rotinas.contas.fixas');
  const [editando, setEditando] = useState<DespesaFixa | 'nova' | null>(null);
  const mudarAtiva = (d: DespesaFixa) =>
    acao.executar(async () => {
      if (d.ativa) {
        const sim = await confirmar({
          titulo: `Parar de lançar "${d.descricao}"?`,
          mensagem: 'A conta deste mês continua na lista. A do mês que vem é cancelada, se ainda não foi paga. Dá para voltar a lançar depois.',
          confirmar: 'Parar de lançar',
        });
        if (!sim) return;
      }
      await chamar('rotinas.contas.definirFixaAtiva', { id: d.id, ativa: !d.ativa });
      avisos.sucesso(d.ativa ? `"${d.descricao}" não será mais lançada.` : `"${d.descricao}" volta a ser lançada todo mês.`);
      fixas.recarregar();
    });
  const colunas: Coluna<DespesaFixa>[] = [
    {
      titulo: 'Despesa',
      ordenarPor: (d) => d.descricao,
      conteudo: (d) => (
        <>
          {d.descricao} {!d.ativa && <span className="etiqueta">Parada</span>}
        </>
      ),
    },
    { titulo: 'Categoria', conteudo: (d) => d.categoriaNome ?? '—' },
    { titulo: 'Vence todo dia', alinhar: 'direita', ordenarPor: (d) => d.diaVencimento, conteudo: (d) => d.diaVencimento },
    { titulo: 'Valor', alinhar: 'direita', ordenarPor: (d) => d.valorCentavos, conteudo: (d) => formatarDinheiro(d.valorCentavos) },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (d) => (
        <Botao tipo="discreto" disabled={acao.ocupado} aria-label={`${d.ativa ? 'Parar' : 'Voltar a lançar'} ${d.descricao}`} onClick={() => void mudarAtiva(d)}>
          {d.ativa ? 'Parar' : 'Voltar a lançar'}
        </Botao>
      ),
    },
  ];
  return (
    <Pagina
      titulo="Despesas de todo mês"
      descricao="Aluguel, internet, contador... O programa lança a conta deste mês e a do próximo sozinho."
      acoes={
        <>
          <Botao onClick={() => void navegar('/rotinas/contas')}>Voltar às contas</Botao>
          <Botao
            tipo="principal"
            onClick={() => {
              setEditando('nova');
            }}
          >
            Nova despesa fixa
          </Botao>
        </>
      }
    >
      {fixas.erro && <AvisoFixo nivel="erro">{fixas.erro}</AvisoFixo>}
      <Tabela
        rotulo="Despesas fixas"
        linhas={fixas.dados}
        carregando={fixas.carregando}
        colunas={colunas}
        chave={(d) => d.id}
        aoAbrir={setEditando}
        vazio={<EstadoVazio titulo="Nenhuma despesa fixa.">Cadastre o que se repete todo mês para não precisar lançar de novo.</EstadoVazio>}
      />
      {editando && (
        <DialogoFixa
          despesa={editando === 'nova' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoGravar={() => {
            setEditando(null);
            fixas.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function DialogoFixa({ despesa, aoFechar, aoGravar }: { despesa: DespesaFixa | null; aoFechar: () => void; aoGravar: () => void }) {
  const avisos = useAvisos();
  const [pedido] = useState(novoPedido);
  const [descricao, setDescricao] = useState(despesa?.descricao ?? '');
  const [valor, setValor] = useState<number | null>(despesa?.valorCentavos ?? null);
  const [dia, setDia] = useState<number | null>(despesa?.diaVencimento ?? null);
  const [classificacao, setClassificacao] = useState<Classificacao>({
    categoriaId: despesa?.categoriaId ?? null,
    fornecedorId: despesa?.fornecedorId ?? null,
  });
  const [proximo, setProximo] = useState(false);
  return (
    <Dialogo titulo={despesa ? 'Alterar despesa fixa' : 'Nova despesa fixa'} aoFechar={aoFechar} largo>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('rotinas.contas.salvarFixa', {
            pedido,
            id: despesa?.id ?? null,
            descricao,
            valorCentavos: valor ?? (null as unknown as number),
            diaVencimento: dia ?? (null as unknown as number),
            ...classificacao,
            comecarNoProximoMes: proximo,
          });
          avisos.sucesso(despesa ? 'Despesa alterada. As contas que ainda vão vencer foram atualizadas.' : 'Despesa fixa criada e lançada nas contas.');
          aoGravar();
        }}
      >
        <CampoTexto rotulo="Descrição" nome="descricao" ajuda="Ex.: Aluguel, internet, contador" valor={descricao} aoMudar={setDescricao} autoFocus />
        <div className="campos-lado-a-lado">
          <CampoDinheiro rotulo="Valor por mês" nome="valorCentavos" ajuda="Se varia, ponha a média e corrija na conta do mês" valor={valor} aoMudar={setValor} />
          <CampoNumero rotulo="Dia do vencimento" nome="diaVencimento" ajuda="31 vira o último dia nos meses curtos" valor={dia} aoMudar={setDia} />
        </div>
        <CamposClassificacao valor={classificacao} aoMudar={setClassificacao} />
        {!despesa && <CampoCaixa rotulo="A conta deste mês já foi paga: começar no mês que vem" marcado={proximo} aoMudar={setProximo} />}
      </Formulario>
    </Dialogo>
  );
}
