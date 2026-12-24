/** As peças comuns em uso, com dados inventados. Serve de exemplo de código e de prova de imagem: node ferramentas/mostruario.mjs */
import '@fontsource-variable/familjen-grotesk/wght.css';
import '@fontsource-variable/figtree/wght.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import type { SituacaoBackup } from '../src/compartilhado/backup';
import { formatarDinheiro } from '../src/compartilhado/dinheiro';
import { telas } from '../src/modulos/telas';
import '../src/tela/tokens.css';
import '../src/tela/estilos.css';
import {
  AcoesDoFormulario,
  BarraPresa,
  Botao,
  CampoDinheiro,
  CampoSelecao,
  CampoTexto,
  ComPapel,
  Dados,
  EstadoErro,
  Formulario,
  LinhaDePeca,
  Miniatura,
  Numeros,
  Pagina,
  Papel,
  Passos,
  ProvedorAvisos,
  Recolhido,
  Regua,
  SeletorGrade,
  Situacao,
  Tabela,
  TotalDoPapel,
  Trocador,
  type Coluna,
  type ValoresGrade,
} from '../src/tela/componentes';
import { Menu } from '../src/tela/componentes/Menu';

interface PecaDeProva {
  id: number;
  nome: string;
  ref: string;
  cor: string;
  hex: string;
  tamanho: string;
  categoria: string;
  preco: number;
  estoque: number;
}
const BASE = [
  ['Camiseta estampada', 'Branco', '#ffffff', 'P', 'Camisetas', 6990],
  ['Vestido midi floral', 'Amarelo', '#f2c230', 'M', 'Vestidos', 19990],
  ['Short jeans', 'Jeans', '#4a6b8a', '36', 'Shorts', 8990],
  ['Jaqueta jeans com forro de pelo e capuz removível', 'Azul-marinho', '#1c2a4a', 'GG', 'Jaquetas', 1234567],
  ['Calça alfaiataria', 'Preto', '#1b1b1b', '40', 'Calças', 18990],
] as const;
const pecas = (quantas: number): PecaDeProva[] =>
  Array.from({ length: quantas }, (_, i) => {
    const [nome, cor, hex, tamanho, categoria, preco] = BASE[i % BASE.length] ?? BASE[0];
    return { id: i, nome, ref: `REF${String(i + 1).padStart(3, '0')}`, cor, hex, tamanho, categoria, preco, estoque: (i * 7) % 23 };
  });

function ListaDePecas({ quantas }: { quantas: number }) {
  return (
    <div className="cartao">
      {pecas(quantas).map((p) => (
        <LinhaDePeca key={p.id} nome={p.nome} detalhe={`${p.cor} · ${formatarDinheiro(p.preco)} cada`} corHex={p.hex} tamanho={p.tamanho} />
      ))}
    </div>
  );
}

function PapelDaVenda({ quantas = 15 }: { quantas?: number }) {
  return (
    <Pagina titulo="Papel: venda" acoes={<Botao tipo="discreto">Limpar venda</Botao>}>
      <ComPapel
        topo={<CampoTexto rotulo="Peça (F2)" valor="" aoMudar={() => undefined} />}
        papel={
          <Papel
            rotulo="Conta da venda"
            pe={
              <>
                <TotalDoPapel rotulo="Total">{formatarDinheiro(1234567)}</TotalDoPapel>
                <Botao tipo="principal">Receber (F9)</Botao>
              </>
            }
          >
            <Dados itens={[['Cliente', 'Elisa Exemplo'], ['Deve', formatarDinheiro(18980)]]} />
            <CampoSelecao rotulo="Vendedor (F6)" valor={1} opcoes={[{ valor: 1, rotulo: 'Vendedora Um' }]} aoMudar={() => undefined} />
            <CampoTexto rotulo="Observação" valor="" aoMudar={() => undefined} />
          </Papel>
        }
      >
        <ListaDePecas quantas={quantas} />
      </ComPapel>
    </Pagina>
  );
}

function PapelNoFormulario() {
  const [frete, setFrete] = useState<number | null>(3500);
  return (
    <Pagina titulo="Papel dentro de um formulário">
      <Formulario aoSalvar={() => Promise.resolve()} textoSalvar="Concluir entrada" acoesNoPapel>
        <ComPapel
          papel={
            <Papel
              rotulo="Conta da entrada"
              pe={
                <>
                  <TotalDoPapel rotulo="Total">{formatarDinheiro(48990 + (frete ?? 0))}</TotalDoPapel>
                  <AcoesDoFormulario>
                    <Botao>Guardar para terminar depois</Botao>
                  </AcoesDoFormulario>
                </>
              }
            >
              <Dados itens={[['Peças', '12'], ['Custo', formatarDinheiro(48990)]]} />
              <CampoDinheiro rotulo="Frete" valor={frete} aoMudar={setFrete} />
            </Papel>
          }
        >
          <ListaDePecas quantas={4} />
          <Recolhido titulo="Observação" resumo="nada escrito">
            <CampoTexto rotulo="Observação" valor="" aoMudar={() => undefined} />
          </Recolhido>
        </ComPapel>
      </Formulario>
    </Pagina>
  );
}

function Organizar() {
  const [mostrar, setMostrar] = useState('atrasadas');
  const [grade, setGrade] = useState<ValoresGrade>({ '1:1': 2, '1:2': 3, '2:3': 1 });
  return (
    <Pagina titulo="Organizar a tela" descricao="Números, trocador, passos, recolhido, situação e régua.">
      <Numeros
        itens={[
          { rotulo: 'Deve no total', valor: formatarDinheiro(112354), detalhe: '3 parcelas', dica: 'Soma do que falta pagar.' },
          { rotulo: 'Atrasado', valor: formatarDinheiro(71853), detalhe: 'há 12 dias', alerta: true },
          { rotulo: 'Crédito na loja', valor: formatarDinheiro(0) },
        ]}
      />
      <Trocador
        rotulo="Mostrar"
        valor={mostrar}
        aoMudar={setMostrar}
        opcoes={[
          { valor: 'atrasadas', rotulo: 'Atrasadas', detalhe: '2 contas, R$ 480,00' },
          { valor: 'semana', rotulo: 'Próximos 7 dias', detalhe: '5 contas, R$ 1.200,00' },
          { valor: 'pagas', rotulo: 'Já pagas' },
        ]}
      />
      <Trocador rotulo="Assunto" valor="a" aoMudar={() => undefined} opcoes={[{ valor: 'a', rotulo: 'Parcelas em aberto' }, { valor: 'b', rotulo: 'Compras' }]} />
      <Passos
        emLinha
        passos={[
          { titulo: 'Baixar o modelo', feito: true },
          { titulo: 'Escolher a planilha', detalhe: 'Excel (.xlsx)', feito: false },
          { titulo: 'Conferir', feito: false },
        ]}
      />
      <div className="cartao">
        <Recolhido titulo="Mais dados" resumo="CPF, nascimento, endereço, e-mail">
          <CampoTexto rotulo="CPF" valor="" aoMudar={() => undefined} />
        </Recolhido>
        <Recolhido titulo="Carnê" resumo="4 parcelas" aberto>
          <Dados itens={[['Telefone', '(00) 90000-0000'], ['Já comprou', formatarDinheiro(250000)], ['Limite de fiado', 'Sem limite']]} />
        </Recolhido>
      </div>
      <p>
        <Situacao nivel="certo">Bateu</Situacao> <Situacao nivel="atencao">Vence hoje</Situacao> <Situacao nivel="erro">Atrasada 3 dias</Situacao> <Situacao>Desfeito</Situacao>
        <Regua rotulo="Com quantidade" tamanhos={[{ nome: 'P', quantidade: 0 }, { nome: 'M', quantidade: 2, baixo: true }, { nome: 'G', quantidade: 9, faltaEmCor: true }, { nome: 'GG', quantidade: 12 }]} />
        <Regua rotulo="Só os nomes" tamanhos={[{ nome: 'P' }, { nome: 'M' }, { nome: 'G' }]} />
      </p>
      <SeletorGrade
        rotulo="Grade"
        cores={[{ id: 1, nome: 'Branco', hex: '#ffffff' }, { id: 2, nome: 'Amarelo', hex: '#f2c230' }]}
        tamanhos={[{ id: 1, nome: 'P' }, { id: 2, nome: 'M' }, { id: 3, nome: 'G' }]}
        valores={grade}
        aoMudar={setGrade}
      />
    </Pagina>
  );
}

const COLUNAS: Coluna<PecaDeProva>[] = [
  {
    titulo: 'Produto',
    ordenarPor: (p) => p.nome,
    conteudo: (p) => (
      <LinhaDePeca
        nome={p.nome}
        categoria={p.categoria}
        corHex={p.hex}
        aoLado={p.id === 2 && <Situacao>Desativado</Situacao>}
        detalhe={
          <>
            {p.ref}
            <span className="so-na-estreita"> · {p.categoria}</span>
          </>
        }
      />
    ),
  },
  { titulo: 'Categoria', soNaLarga: true, conteudo: (p) => p.categoria },
  { titulo: 'Preço', alinhar: 'direita', ordenarPor: (p) => p.preco, conteudo: (p) => <b>{formatarDinheiro(p.preco)}</b> },
  { titulo: 'Em estoque', alinhar: 'direita', ordenarPor: (p) => p.estoque, conteudo: (p) => p.estoque },
];

function ComTabela() {
  return (
    <Pagina titulo="Tabela com título e barra presa">
      <Tabela rotulo="Produtos" titulo="Quais produtos" linhas={pecas(30)} colunas={COLUNAS} chave={(p) => p.id} textoBusca={(p) => p.nome} aoAbrir={() => undefined} />
      <BarraPresa>
        <span>
          <b>3</b> produtos marcados
        </span>
        <Botao tipo="principal">Ver como fica</Botao>
      </BarraPresa>
    </Pagina>
  );
}

const ROUPAS = [
  'Calça jeans', 'Calça estampada', 'Camiseta listrada', 'Camiseta estampada', 'Camisa xadrez', 'Vestido midi floral', 'Short poá', 'Saia floral',
  'Regata lisa', 'Moletom', 'Jaqueta', 'Bolsa',
];
const TECIDOS = ['#ffffff', '#f5f0e1', '#f2c230', '#c8202f', '#1c2a4a', '#1b1b1b'];
function Desenhos() {
  return (
    <Pagina titulo="Desenhos das roupas" descricao="Cada linha uma cor; a última, sem cor. 40 e 64 px.">
      {[...TECIDOS, null].map((hex) => (
        <p key={hex ?? 'sem'} className="pagina-acoes">
          {ROUPAS.map((nome, i) => (
            <Miniatura key={nome} nome={nome} corHex={hex} lado={i % 2 ? 40 : 64} />
          ))}
        </p>
      ))}
    </Pagina>
  );
}

function Estados() {
  return (
    <Pagina titulo="Estados">
      <Tabela rotulo="Produtos" titulo="Carregando" linhas={undefined} carregando colunas={COLUNAS} chave={(p) => p.id} textoBusca={(p) => p.nome} />
      <EstadoErro aoTentarDeNovo={() => undefined}>Os dados da loja não responderam.</EstadoErro>
      <p role="alert">Erro solto no alto de uma tela.</p>
    </Pagina>
  );
}

const CENAS = {
  desenhos: { tela: <Desenhos />, em: '/estoque/produtos', nivel: 'ok' },
  estados: { tela: <Estados />, em: '/estoque/produtos', nivel: 'ok' },
  papel: { tela: <PapelDaVenda />, em: '/vendas/nova', nivel: 'ok' },
  'papel-curto': { tela: <PapelDaVenda quantas={1} />, em: '/', nivel: 'ok' },
  formulario: { tela: <PapelNoFormulario />, em: '/estoque/entradas', nivel: 'atencao' },
  organizar: { tela: <Organizar />, em: '/rotinas/fiado', nivel: 'erro' },
  tabela: { tela: <ComTabela />, em: '/estoque/produtos', nivel: 'ok' },
} as const;

const pedido = new URLSearchParams(location.search);
const cena = CENAS[(pedido.get('cena') ?? 'papel') as keyof typeof CENAS];
document.documentElement.dataset['tema'] = pedido.get('tema') ?? 'claro';
window.loja = { chamar: () => new Promise(() => undefined), ouvir: () => () => undefined };
const backup = { nivel: cena.nivel, mensagem: null } as SituacaoBackup;
const raiz = document.getElementById('raiz');
if (raiz) {
  createRoot(raiz).render(
    <ProvedorAvisos>
      <MemoryRouter initialEntries={[cena.em]}>
        <div className="moldura">
          <Menu telas={telas} loja="Modas Exemplo" backup={backup} aoProcurar={() => undefined} />
          <main id="conteudo" className="conteudo">
            {cena.tela}
          </main>
        </div>
      </MemoryRouter>
    </ProvedorAvisos>,
  );
}
