import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { AvisoFixo, Botao, CampoCaixa, Pagina, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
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
    <Pagina titulo="Importar planilha" descricao="Traga de uma vez tudo o que a loja já tem, do Excel ou de um arquivo CSV.">
      <div className="cartao">
        <ol className="estoque-passos">
          <li>Baixe o modelo e abra no Excel. A segunda aba explica cada coluna e a terceira tem um exemplo.</li>
          <li>Preencha uma linha para cada tamanho e cor, com a quantidade que tem na loja hoje.</li>
          <li>Salve, volte aqui e escolha a planilha. Nada é gravado antes de você conferir.</li>
        </ol>
        <div className="estoque-opcoes">
          <Botao onClick={() => void baixar()}>Baixar o modelo</Botao>
          <Botao tipo={planilha ? 'comum' : 'principal'} onClick={() => void escolher()} disabled={abrindo}>
            {abrindo ? 'Lendo…' : planilha ? 'Escolher outra planilha' : 'Escolher a planilha'}
          </Botao>
        </div>
      </div>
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
  { titulo: 'Linha', ordenarPor: (l) => l.numero, conteudo: (l) => l.numero },
  { titulo: 'Produto', ordenarPor: (l) => l.produto, conteudo: (l) => l.produto || '–' },
  { titulo: 'Tamanho', conteudo: (l) => l.tamanho },
  { titulo: 'Cor', conteudo: (l) => l.cor },
  { titulo: 'Quantidade', alinhar: 'direita', conteudo: (l) => l.quantidade },
  { titulo: 'Custo', alinhar: 'direita', conteudo: (l) => formatarDinheiro(l.custoCentavos) },
  { titulo: 'Preço', alinhar: 'direita', conteudo: (l) => formatarDinheiro(l.precoCentavos) },
  {
    titulo: 'Conferência',
    ordenarPor: (l) => (l.erros.length > 0 ? 0 : l.avisos.length > 0 ? 1 : 2),
    conteudo: (l) => (
      <>
        {l.erros.map((e) => (
          <div key={e} className="estoque-erro">
            {e}
          </div>
        ))}
        {l.avisos.map((a) => (
          <div key={a} className="estoque-atencao">
            {a}
          </div>
        ))}
        {l.erros.length + l.avisos.length === 0 && 'Certo'}
      </>
    ),
  },
];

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
      <h2>Conferência de {planilha.nomeArquivo}</h2>
      {jaImportadaEm ? (
        <AvisoFixo nivel="erro">
          Esta planilha já foi importada em {formatarMomento(jaImportadaEm)}. Importar de novo contaria tudo em dobro, por isso está bloqueado.
        </AvisoFixo>
      ) : comErro > 0 ? (
        <AvisoFixo nivel="erro">
          {plural(comErro, 'linha com problema', 'linhas com problema')}. Corrija na planilha, salve e escolha de novo. Nada foi gravado.
        </AvisoFixo>
      ) : (
        <AvisoFixo nivel="info">Tudo certo. Confira os números e clique em importar.</AvisoFixo>
      )}
      <div className="cartao">
        <div className="estoque-totais">
          <span>
            Produtos novos: <b>{resumo.produtosNovos}</b>
          </span>
          <span>
            Peças: <b>{resumo.pecas.toLocaleString('pt-BR')}</b>
          </span>
          <span>
            Custo total: <b>{formatarDinheiro(resumo.custoTotalCentavos)}</b>
          </span>
          {resumo.puladas > 0 && <span>Linhas deixadas de fora: {resumo.puladas}</span>}
        </div>
        {novos.map((n) => (
          <p key={n.rotulo}>
            <b>{n.rotulo} que o programa vai criar:</b> {n.nomes.join(', ')}
          </p>
        ))}
        {planilha.colunasIgnoradas.length > 0 && (
          <p className="secundario">Colunas que o programa não usa: {planilha.colunasIgnoradas.join(', ')}.</p>
        )}
        <div className="estoque-bloco-topo">
          <CampoCaixa rotulo="Deixar de fora as peças que já têm estoque" marcado={pularExistentes} aoMudar={setPular} />
          <Botao tipo="principal" disabled={!pode || gravando} onClick={() => void importar()}>
            {gravando ? 'Importando…' : `Importar ${pecas(resumo.pecas)}`}
          </Botao>
        </div>
      </div>
      <Tabela
        rotulo="Linhas da planilha"
        linhas={soErros ? linhas.filter((l) => l.erros.length > 0) : linhas}
        carregando={previa.carregando}
        colunas={COLUNAS}
        chave={(l) => l.numero}
        textoBusca={(l) => `${l.produto} ${l.tamanho} ${l.cor}`}
        extra={comErro > 0 && <CampoCaixa rotulo="Só as linhas com problema" marcado={soErros} aoMudar={setSoErros} />}
      />
    </>
  );
}
