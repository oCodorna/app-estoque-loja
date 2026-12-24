import { useState } from 'react';
import { formatarDia, formatarMomento, somarMeses } from '../../../compartilhado/datas';
import { dividirEmParcelas, formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import {
  AvisoFixo,
  Botao,
  CampoCaixa,
  CampoData,
  CampoDinheiro,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  Dados,
  Dialogo,
  Formulario,
  Icone,
  Numeros,
  Recolhido,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
} from '../../../tela/componentes';
import { chamar, mensagemDoErro, useConsulta } from '../../../tela/ponte';
import type { ContaDetalhe } from '../contrato';
import { hojeNaTela, novoPedido, plural } from './comuns';
import './contas-balanco.css';

const FORMAS: FormaPagamento[] = ['pix', 'boleto', 'dinheiro', 'transferencia', 'debito', 'credito'];

export interface Classificacao {
  categoriaId: number | null;
  fornecedorId: number | null;
}

/** Categoria e fornecedor, com criação de categoria ali mesmo. */
export function CamposClassificacao({ valor, aoMudar }: { valor: Classificacao; aoMudar: (v: Classificacao) => void }) {
  const categorias = useConsulta('rotinas.contas.categorias');
  const fornecedores = useConsulta('comum.fornecedores.listar');
  const [nova, setNova] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const criar = async () => {
    try {
      const id = await chamar('rotinas.contas.salvarCategoria', { nome: nova ?? '' });
      setNova(null);
      setErro(null);
      categorias.recarregar();
      aoMudar({ ...valor, categoriaId: id });
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  };
  return (
    <>
      <div className="campos-lado-a-lado">
        <CampoSelecao
          rotulo="Categoria"
          nome="categoriaId"
          vazio="Sem categoria"
          opcoes={(categorias.dados ?? []).map((c) => ({ valor: c.id, rotulo: c.nome }))}
          valor={valor.categoriaId}
          aoMudar={(categoriaId) => {
            aoMudar({ ...valor, categoriaId });
          }}
        />
        <CampoSelecao
          rotulo="Fornecedor"
          nome="fornecedorId"
          vazio="Sem fornecedor"
          opcoes={(fornecedores.dados ?? []).map((f) => ({ valor: f.id, rotulo: f.nome }))}
          valor={valor.fornecedorId}
          aoMudar={(fornecedorId) => {
            aoMudar({ ...valor, fornecedorId });
          }}
        />
      </div>
      {nova === null ? (
        <div>
          <Botao
            tipo="discreto"
            onClick={() => {
              setNova('');
            }}
          >
            Criar outra categoria
          </Botao>
        </div>
      ) : (
        <div
          className="rotinas-linha"
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault(); // Enter aqui cria a categoria, não grava a conta
            void criar();
          }}
        >
          <CampoTexto rotulo="Nome da categoria nova" valor={nova} erro={erro} aoMudar={setNova} autoFocus />
          <Botao onClick={() => void criar()}>Criar categoria</Botao>
        </div>
      )}
    </>
  );
}

export function DialogoNovaConta({ aoFechar, aoGravar }: { aoFechar: () => void; aoGravar: () => void }) {
  const avisos = useAvisos();
  const [pedido] = useState(novoPedido);
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState<number | null>(null);
  const [parcelas, setParcelas] = useState<number | null>(1);
  const [vencimento, setVencimento] = useState(hojeNaTela);
  const [classificacao, setClassificacao] = useState<Classificacao>({ categoriaId: null, fornecedorId: null });
  const [documento, setDocumento] = useState('');
  const [observacao, setObservacao] = useState('');
  const varias = parcelas !== null && parcelas > 1 && parcelas <= 120 && valor !== null && valor >= parcelas && vencimento !== '';
  return (
    <Dialogo titulo="Nova conta a pagar" aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar="Lançar conta"
        aoSalvar={async () => {
          const ids = await chamar('rotinas.contas.criar', {
            pedido,
            descricao,
            valorCentavos: valor ?? (null as unknown as number),
            parcelas: parcelas ?? 0,
            primeiroVencimento: vencimento,
            ...classificacao,
            numeroDocumento: documento,
            observacao,
          });
          avisos.sucesso(plural(ids.length, 'conta lançada.', 'contas lançadas.'));
          aoGravar();
        }}
      >
        <CampoTexto rotulo="Descrição" nome="descricao" ajuda="Ex.: Boleto da malharia, conserto da vitrine" valor={descricao} aoMudar={setDescricao} autoFocus />
        <div className="rotinas-conta-campos">
          <CampoDinheiro rotulo="Valor total" nome="valorCentavos" valor={valor} aoMudar={setValor} />
          <CampoData
            rotulo={(parcelas ?? 1) > 1 ? 'Primeiro vencimento' : 'Vencimento'}
            nome="primeiroVencimento"
            valor={vencimento}
            aoMudar={setVencimento}
          />
          <CampoNumero rotulo="Em quantas parcelas" nome="parcelas" valor={parcelas} aoMudar={setParcelas} />
        </div>
        {varias && (
          <ol className="rotinas-parcelas" aria-label="Parcelas">
            {dividirEmParcelas(valor, parcelas)
              .slice(0, 12)
              .map((v, i) => (
                <li key={i}>
                  <span>{formatarDia(somarMeses(vencimento, i))}</span> <b>{formatarDinheiro(v)}</b>
                </li>
              ))}
            {parcelas > 12 && <li>e mais {parcelas - 12}</li>}
          </ol>
        )}
        <Recolhido titulo="Mais dados" resumo="Categoria, fornecedor, número do boleto e observação">
          <CamposClassificacao valor={classificacao} aoMudar={setClassificacao} />
          <div className="campos-lado-a-lado">
            <CampoTexto rotulo="Número do boleto ou nota" nome="numeroDocumento" valor={documento} aoMudar={setDocumento} />
            <CampoTexto rotulo="Observação" nome="observacao" valor={observacao} aoMudar={setObservacao} />
          </div>
        </Recolhido>
      </Formulario>
    </Dialogo>
  );
}

type Modo = 'ver' | 'pagar' | 'alterar' | 'cancelar';

/** Tudo de uma conta na mesma janela: ver, pagar, alterar, cancelar e desfazer pagamento. */
export function DialogoConta({ id, aoFechar, aoGravar }: { id: number; aoFechar: () => void; aoGravar: () => void }) {
  const conta = useConsulta('rotinas.contas.obter', { id });
  const [modo, setModo] = useState<Modo>('ver');
  const c = conta.dados;
  const voltar = () => {
    setModo('ver');
  };
  const titulo = { ver: 'Conta a pagar', pagar: 'Pagar conta', alterar: 'Alterar conta', cancelar: 'Cancelar conta' }[modo];
  return (
    <Dialogo
      titulo={c ? `${titulo}: ${c.descricao}` : titulo}
      aoFechar={aoFechar}
      icone={modo === 'cancelar' ? { nome: 'alerta', nivel: 'erro' } : undefined}
    >
      {conta.erro && <AvisoFixo nivel="erro">{conta.erro}</AvisoFixo>}
      {!c && <Botao onClick={aoFechar}>Fechar</Botao>}
      {c && modo === 'ver' && <VerConta conta={c} aoFechar={aoFechar} aoGravar={aoGravar} aoMudarModo={setModo} />}
      {c && modo === 'pagar' && <PagarConta conta={c} aoVoltar={voltar} aoGravar={aoGravar} />}
      {c && modo === 'alterar' && <AlterarConta conta={c} aoVoltar={voltar} aoGravar={aoGravar} />}
      {c && modo === 'cancelar' && <CancelarConta conta={c} aoVoltar={voltar} aoGravar={aoGravar} />}
    </Dialogo>
  );
}

function VerConta({
  conta: c,
  aoFechar,
  aoGravar,
  aoMudarModo,
}: {
  conta: ContaDetalhe;
  aoFechar: () => void;
  aoGravar: () => void;
  aoMudarModo: (modo: Modo) => void;
}) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const [erro, setErro] = useState<string | null>(null);
  const desfazer = async () => {
    const sim = await confirmar({
      titulo: 'Desfazer os pagamentos desta conta?',
      mensagem: `Os ${formatarDinheiro(c.pagoCentavos)} já pagos são desfeitos e a conta volta a ficar em aberto. O que saiu do caixa volta para o caixa de hoje.`,
      confirmar: 'Desfazer pagamentos',
      perigo: true,
    });
    if (!sim) return;
    try {
      await chamar('rotinas.contas.estornar', { id: c.id });
      avisos.sucesso('Pagamentos desfeitos. A conta voltou a ficar em aberto.');
      aoGravar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  };
  const linhas: [string, string | null][] = [
    // Só quando a conta não se resume ao valor grande do alto.
    ['Valor', c.status === 'aberta' && c.abertoCentavos !== c.valorCentavos ? formatarDinheiro(c.valorCentavos) : null],
    ['Juros e multa', c.jurosCentavos > 0 ? formatarDinheiro(c.jurosCentavos) : null],
    ['Desconto', c.descontoCentavos > 0 ? formatarDinheiro(c.descontoCentavos) : null],
    ['Já pago', c.status !== 'paga' && c.pagoCentavos > 0 ? formatarDinheiro(c.pagoCentavos) : null],
    ['Parcela', c.totalParcelas > 1 ? `${c.parcela} de ${c.totalParcelas}` : null],
    ['Categoria', c.categoriaNome],
    ['Fornecedor', c.fornecedorNome],
    ['Boleto ou nota', c.numeroDocumento],
    ['Observação', c.observacao],
    ['Cancelada por', c.motivoCancelamento],
  ];
  const dados = linhas.filter((l): l is [string, string] => l[1] !== null);
  const principal = {
    aberta: { rotulo: 'Falta pagar', valor: c.abertoCentavos },
    paga: { rotulo: 'Já pago', valor: c.pagoCentavos },
    cancelada: { rotulo: 'Valor', valor: c.valorCentavos },
  }[c.status];
  return (
    <div className="rotinas-secao">
      {erro && <AvisoFixo nivel="erro">{erro}</AvisoFixo>}
      <Numeros
        itens={[
          { rotulo: principal.rotulo, valor: formatarDinheiro(principal.valor) },
          {
            rotulo: 'Vencimento',
            valor: formatarDia(c.vencimento),
            detalhe:
              c.diasAtraso > 0 ? <Situacao nivel="erro">Atrasada {plural(c.diasAtraso, 'dia', 'dias')}</Situacao> : c.status === 'cancelada' && <Situacao>Cancelada</Situacao>,
          },
        ]}
      />
      {dados.length > 0 && <Dados itens={dados} />}
      {c.pagamentos.length > 0 && (
        <Tabela
          rotulo="Pagamentos"
          linhas={c.pagamentos}
          chave={(p) => p.id}
          colunas={[
            { titulo: 'Data', conteudo: (p) => formatarMomento(p.criadoEm) },
            { titulo: 'Forma', conteudo: (p) => `${FORMAS_PAGAMENTO[p.forma].rotulo}${p.noCaixa ? ', pelo caixa' : ', fora do caixa'}` },
            {
              titulo: 'Valor',
              alinhar: 'direita',
              conteudo: (p) => (p.valorCentavos < 0 ? `Desfeito ${formatarDinheiro(-p.valorCentavos)}` : formatarDinheiro(p.valorCentavos)),
            },
          ]}
        />
      )}
      <div className="acoes">
        {/* O que desfaz ou cancela fica do outro lado, longe do que se usa todo dia. */}
        {c.pagoCentavos > 0 && (
          <Botao tipo="discreto" className="rotinas-acao-longe" onClick={() => void desfazer()}>
            Desfazer pagamentos
          </Botao>
        )}
        {c.status === 'aberta' && c.pagoCentavos === 0 && (
          <Botao
            tipo="discreto"
            className="rotinas-acao-longe"
            onClick={() => {
              aoMudarModo('cancelar');
            }}
          >
            Cancelar conta
          </Botao>
        )}
        <Botao onClick={aoFechar}>Fechar</Botao>
        {c.status === 'aberta' && (
          <>
            <Botao
              onClick={() => {
                aoMudarModo('alterar');
              }}
            >
              <Icone nome="lapis" />
              Alterar
            </Botao>
            <Botao
              tipo="principal"
              data-foco
              onClick={() => {
                aoMudarModo('pagar');
              }}
            >
              Pagar
            </Botao>
          </>
        )}
      </div>
    </div>
  );
}

interface PropsModo {
  conta: ContaDetalhe;
  aoVoltar: () => void;
  aoGravar: () => void;
}

function PagarConta({ conta, aoVoltar, aoGravar }: PropsModo) {
  const avisos = useAvisos();
  const [pedido] = useState(novoPedido);
  const [juros, setJuros] = useState<number | null>(null);
  const [desconto, setDesconto] = useState<number | null>(null);
  const [pagando, setPagando] = useState<number | null>(null);
  const [forma, setForma] = useState<FormaPagamento>('pix');
  /** null = a pessoa não mexeu: dinheiro costuma sair da gaveta; o resto, do banco. */
  const [doCaixa, setDoCaixa] = useState<boolean | null>(null);
  const falta = Math.max(0, conta.abertoCentavos + (juros ?? 0) - (desconto ?? 0));
  const valor = pagando ?? falta;
  return (
    <Formulario
      aoCancelar={aoVoltar}
      textoSalvar={`Pagar ${formatarDinheiro(valor)}`}
      aoSalvar={async () => {
        await chamar('rotinas.contas.pagar', {
          pedido,
          id: conta.id,
          valorCentavos: valor,
          jurosCentavos: juros ?? 0,
          descontoCentavos: desconto ?? 0,
          forma,
          doCaixa: doCaixa ?? forma === 'dinheiro',
        });
        avisos.sucesso(valor === falta ? 'Conta paga.' : `Pagamento gravado. Ainda faltam ${formatarDinheiro(falta - valor)}.`);
        aoGravar();
      }}
    >
      <Numeros
        itens={[
          { rotulo: 'Falta pagar', valor: formatarDinheiro(falta) },
          { rotulo: 'Vencimento', valor: formatarDia(conta.vencimento), alerta: conta.diasAtraso > 0 },
        ]}
      />
      <div className="campos-lado-a-lado">
        <CampoDinheiro
          rotulo="Valor pago agora"
          nome="valorCentavos"
          ajuda={valor < falta ? `Ficam faltando ${formatarDinheiro(falta - valor)}.` : 'Quita a conta.'}
          valor={valor}
          aoMudar={(v) => {
            setPagando(v ?? 0);
          }}
        />
        <CampoSelecao
          rotulo="Forma de pagamento"
          nome="forma"
          opcoes={FORMAS.map((f) => ({ valor: f, rotulo: FORMAS_PAGAMENTO[f].rotulo }))}
          valor={forma}
          aoMudar={(f) => {
            if (f) setForma(f);
          }}
        />
      </div>
      <div>
        <CampoCaixa rotulo="Saiu do caixa da loja" marcado={doCaixa ?? forma === 'dinheiro'} aoMudar={setDoCaixa} />
        <p className="secundario">Deixe desmarcado se pagou pelo banco ou com dinheiro de fora da loja.</p>
      </div>
      <Recolhido titulo="Juros, multa ou desconto" resumo="Se pagou atrasado ou adiantado" aberto={conta.diasAtraso > 0}>
        <div className="campos-lado-a-lado">
          <CampoDinheiro rotulo="Juros e multa" nome="jurosCentavos" ajuda="Se pagou atrasado" valor={juros} aoMudar={setJuros} />
          <CampoDinheiro rotulo="Desconto" nome="descontoCentavos" ajuda="Opcional" valor={desconto} aoMudar={setDesconto} />
        </div>
      </Recolhido>
    </Formulario>
  );
}

function AlterarConta({ conta, aoVoltar, aoGravar }: PropsModo) {
  const avisos = useAvisos();
  const [descricao, setDescricao] = useState(conta.descricao);
  const [valor, setValor] = useState<number | null>(conta.valorCentavos);
  const [vencimento, setVencimento] = useState(conta.vencimento);
  const [classificacao, setClassificacao] = useState<Classificacao>(conta);
  const [documento, setDocumento] = useState(conta.numeroDocumento ?? '');
  const [observacao, setObservacao] = useState(conta.observacao ?? '');
  return (
    <Formulario
      aoCancelar={aoVoltar}
      aoSalvar={async () => {
        await chamar('rotinas.contas.alterar', {
          id: conta.id,
          descricao,
          valorCentavos: valor ?? (null as unknown as number),
          vencimento,
          categoriaId: classificacao.categoriaId,
          fornecedorId: classificacao.fornecedorId,
          numeroDocumento: documento,
          observacao,
        });
        avisos.sucesso('Conta alterada.');
        aoGravar();
      }}
    >
      <CampoTexto rotulo="Descrição" nome="descricao" valor={descricao} aoMudar={setDescricao} />
      <div className="campos-lado-a-lado">
        <CampoDinheiro
          rotulo="Valor"
          nome="valorCentavos"
          ajuda={conta.pagoCentavos > 0 ? 'Não muda porque já tem pagamento' : undefined}
          desativado={conta.pagoCentavos > 0}
          valor={valor}
          aoMudar={setValor}
        />
        <CampoData rotulo="Vencimento" nome="vencimento" valor={vencimento} aoMudar={setVencimento} />
      </div>
      <Recolhido titulo="Mais dados" resumo="Categoria, fornecedor, número do boleto e observação">
        <CamposClassificacao valor={classificacao} aoMudar={setClassificacao} />
        <div className="campos-lado-a-lado">
          <CampoTexto rotulo="Número do boleto ou nota" nome="numeroDocumento" valor={documento} aoMudar={setDocumento} />
          <CampoTexto rotulo="Observação" nome="observacao" valor={observacao} aoMudar={setObservacao} />
        </div>
      </Recolhido>
    </Formulario>
  );
}

function CancelarConta({ conta, aoVoltar, aoGravar }: PropsModo) {
  const avisos = useAvisos();
  const [motivo, setMotivo] = useState('');
  return (
    <Formulario
      aoCancelar={aoVoltar}
      textoSalvar="Cancelar esta conta"
      textoCancelar="Voltar"
      aoSalvar={async () => {
        await chamar('rotinas.contas.cancelar', { id: conta.id, motivo });
        avisos.sucesso('Conta cancelada.');
        aoGravar();
      }}
    >
      <p>
        A conta de {formatarDinheiro(conta.valorCentavos)} sai da lista do que falta pagar. Não dá para desfazer; se precisar,
        lance outra.
      </p>
      <CampoTexto rotulo="Motivo" nome="motivo" ajuda="Ex.: lançada duas vezes" valor={motivo} aoMudar={setMotivo} autoFocus />
    </Formulario>
  );
}
