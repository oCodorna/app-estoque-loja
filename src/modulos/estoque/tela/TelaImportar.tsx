import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  BarraPresa,
  Botao,
  CampoCaixa,
  Icone,
  Numeros,
  Pagina,
  Passos,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { LinhaConferida, PlanilhaLida } from '../contrato';
import { pecas, plural } from './comum';

export function TelaImportar() {
  const avisos = useAvisos();
  const [planilha, setPlanilha] = useState<PlanilhaLida | null>(null);
  const [vez, setVez] = useState(0);
  const [abrindo, setAbrindo] = useState(false);

  const escolher = async () => {
    setAbrindo(true);
    try {
      const lida = await chamar('estoque.importacao.escolher');
      if (lida) {
        setPlanilha(lida);
        setVez((v) => v + 1);
      }
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      setAbrindo(false);
    }
  };
  const baixar = async () => {
    try {
      const caminho = await chamar('estoque.importacao.baixarModelo');
      if (caminho) avisos.sucesso(`Modelo salvo em ${caminho}`);
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  return (
    <Pagina
      titulo="Importar planilha"
      descricao="Traga de uma vez tudo o que a loja já tem, do Excel ou de um arquivo CSV."
      acoes={
        planilha && (
          <Botao onClick={() => void escolher()} disabled={abrindo}>
            <Icone nome="planilha" tamanho={18} /> {abrindo ? 'Lendo…' : 'Escolher outra planilha'}
          </Botao>
        )
      }
    >
      <Passos
        emLinha
        passos={[
          { titulo: 'Baixe o modelo', feito: planilha !== null },
          { titulo: 'Preencha no Excel', feito: planilha !== null },
          { titulo: 'Confira e importe', feito: false },
        ]}
      />
      {!planilha && (
        <div className="cartao estoque-importar">
          <div>
            <h2>Ainda não tem a planilha?</h2>
            <p>
              Preencha uma linha para cada tamanho e cor, com a quantidade que tem na loja hoje. A segunda aba do modelo explica cada coluna e
              a terceira tem um exemplo.
            </p>
            <Botao onClick={() => void baixar()}>
              <Icone nome="entrou" tamanho={18} /> Baixar o modelo
            </Botao>
          </div>
          <div>
            <h2>Já preencheu e salvou?</h2>
            <p>Escolha o arquivo. O programa mostra o que vai entrar, e nada é gravado antes de você conferir.</p>
            <Botao tipo="principal" onClick={() => void escolher()} disabled={abrindo}>
              <Icone nome="planilha" /> {abrindo ? 'Lendo…' : 'Escolher a planilha'}
            </Botao>
          </div>
        </div>
      )}
      {planilha && (
        <Conferencia
          key={vez}
          planilha={planilha}
          aoTerminar={() => {
            setPlanilha(null);
          }}
        />
      )}
    </Pagina>
  );
}

const COLUNAS: Coluna<LinhaConferida>[] = [
  { titulo: 'Linha', ordenarPor: (l) => l.numero, conteudo: (l) => <span className="secundario">{l.numero}</span> },
  {
    titulo: 'Produto',
    ordenarPor: (l) => l.produto,
    conteudo: (l) => (
      <span className="estoque-duas-linhas">
        <span>
          <b>{l.produto || 'Sem nome'}</b> <span className="secundario">{[l.cor, l.tamanho].filter(Boolean).join(' ')}</span>{' '}
          {l.pulada && <Situacao>Fica de fora</Situacao>}
        </span>
        {l.erros.map((e) => (
          <span key={e} className="estoque-erro">
            {e}
          </span>
        ))}
        {l.avisos.map((a) => (
          <span key={a} className="estoque-falta">
            {a}
          </span>
        ))}
      </span>
    ),
  },
  { titulo: 'Quantidade', alinhar: 'direita', conteudo: (l) => l.quantidade },
  { titulo: 'Custo', alinhar: 'direita', conteudo: (l) => formatarDinheiro(l.custoCentavos) },
  { titulo: 'Preço', alinhar: 'direita', conteudo: (l) => formatarDinheiro(l.precoCentavos) },
];
/** Quem precisa de conserto vem primeiro, na ordem da planilha. */
const urgencia = (l: LinhaConferida) => (l.erros.length > 0 ? 0 : l.avisos.length > 0 ? 1 : 2);

function Conferencia({ planilha, aoTerminar }: { planilha: PlanilhaLida; aoTerminar: () => void }) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const navegar = useNavigate();
  const [pularExistentes, setPular] = useState(false);
  const [soErros, setSoErros] = useState(false);
  const [gravando, setGravando] = useState(false);
  const pedido = { nomeArquivo: planilha.nomeArquivo, linhas: planilha.linhas, pularExistentes };
  const previa = useConsulta('estoque.importacao.conferir', pedido);
  if (!previa.dados) return previa.erro ? <p role="alert">{previa.erro}</p> : <p className="carregando">Conferindo a planilha…</p>;
  const { linhas, comErro, resumo, novos, jaImportadaEm } = previa.dados;
  const pode = comErro === 0 && !jaImportadaEm && resumo.puladas < linhas.length && !previa.carregando;

  const importar = async () => {
    const sim = await confirmar({
      titulo: `Importar ${pecas(resumo.pecas)}?`,
      mensagem: `${plural(resumo.produtosNovos, 'produto novo', 'produtos novos')} de "${planilha.nomeArquivo}". O programa faz uma cópia de segurança antes.`,
      confirmar: 'Importar',
    });
    if (!sim) return;
    setGravando(true);
    try {
      const feito = await chamar('estoque.importacao.aplicar', pedido);
      const etiquetar =
        feito.pecas > 0 &&
        (await confirmar({
          titulo: `Pronto: ${pecas(feito.pecas)} no estoque.`,
          mensagem: 'Quer fazer as etiquetas agora? O programa traz todas as peças com estoque, na quantidade que há de cada uma.',
          confirmar: 'Fazer etiquetas',
          cancelar: 'Depois',
        }));
      aoTerminar();
      void navegar(etiquetar ? '/estoque/etiquetas?todas=1' : '/estoque/consulta');
    } catch (erro) {
      avisos.erro(erro);
      previa.recarregar();
    } finally {
      setGravando(false);
    }
  };

  return (
    <>
      {jaImportadaEm ? (
        <AvisoFixo nivel="erro">
          Esta planilha já foi importada em {formatarMomento(jaImportadaEm)}. Importar de novo contaria tudo em dobro, por isso está bloqueado.
        </AvisoFixo>
      ) : comErro > 0 ? (
        <AvisoFixo nivel="erro">
          {plural(comErro, 'linha com problema', 'linhas com problema')}. Corrija na planilha, salve e escolha de novo. Nada foi gravado.
        </AvisoFixo>
      ) : (
        <>
          <p className="secundario">Tudo certo em {planilha.nomeArquivo}. Confira os números e clique em importar.</p>
          <Numeros
            itens={[
              { rotulo: 'Peças', valor: resumo.pecas.toLocaleString('pt-BR') },
              { rotulo: 'Produtos novos', valor: resumo.produtosNovos.toLocaleString('pt-BR') },
              { rotulo: 'Custo total', valor: formatarDinheiro(resumo.custoTotalCentavos) },
              ...(resumo.puladas > 0 ? [{ rotulo: 'Linhas deixadas de fora', valor: resumo.puladas }] : []),
            ]}
          />
        </>
      )}
      {(novos.length > 0 || planilha.colunasIgnoradas.length > 0) && !jaImportadaEm && (
        <div className="estoque-novos">
          {novos.map((n) => (
            <p key={n.rotulo}>
              <b>{n.rotulo} que o programa vai criar:</b> {n.nomes.join(', ')}
            </p>
          ))}
          {planilha.colunasIgnoradas.length > 0 && (
            <p className="secundario">Colunas que o programa não usa: {planilha.colunasIgnoradas.join(', ')}.</p>
          )}
        </div>
      )}
      <Tabela
        rotulo="Linhas da planilha"
        titulo={planilha.nomeArquivo}
        linhas={(soErros ? linhas.filter((l) => l.erros.length > 0) : [...linhas]).sort((a, b) => urgencia(a) - urgencia(b))}
        carregando={previa.carregando}
        colunas={COLUNAS}
        chave={(l) => l.numero}
        textoBusca={(l) => `${l.produto} ${l.tamanho} ${l.cor}`}
        extra={comErro > 0 && <CampoCaixa rotulo="Só as linhas com problema" marcado={soErros} aoMudar={setSoErros} />}
      />
      <BarraPresa>
        <CampoCaixa rotulo="Deixar de fora as peças que já têm estoque" marcado={pularExistentes} aoMudar={setPular} />
        <Botao tipo="principal" disabled={!pode || gravando} onClick={() => void importar()}>
          {gravando ? 'Importando…' : `Importar ${pecas(resumo.pecas)}`}
        </Botao>
      </BarraPresa>
    </>
  );
}
