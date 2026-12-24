# App de estoque da loja — guia para quem mexe no código

Programa Electron para o PC de uma loja de roupas: sem internet, sem login, um usuário, português do Brasil.
O que entra e por quê: `docs/PLANO.md`. O que o dono ainda confirma: `docs/ESCOLHAS.md`. Manual do lojista: `docs/MANUAL.md` (negrito = nome que está na tela; `testes/manual.test.tsx` reprova se o nome mudar). O lojista não é técnico: letra grande, frase simples, nada de termo de programador.

## Estrutura
```
src/compartilhado/   tipos e funções puras usados nos dois lados (dinheiro, datas, dominio, config-loja)
src/principal/       processo principal: banco/, nucleo/ (regras comuns), backup/, plataforma (janelas e PDF), registro
src/preload/         a ponte. Não precisa mudar
src/tela/            React: componentes/ comuns, ponte/ (chamar, useConsulta), App, estilos.css
src/modulos/<nome>/  contrato.ts · principal/ · tela/   ← o trabalho dos módulos é aqui
dev/                 dados fictícios (nunca importar de src/)
testes/              ponta-a-ponta (um dia de loja, contas à mão), ligacoes (endereços entre telas)
empacotamento/       gera o instalador de Windows (ver LEIAME.md de lá)
testes/apoio.ts      banco em memória, peça, cliente e plataforma falsa para os testes
```
Donos: A `estoque` + `cadastros` (coleções, tamanhos e cores também) · B `vendas` · C `rotinas` · D `relatorios`.
`comum` tem as consultas que todos usam (buscar peça, cliente, grade, caixa atual). Veja lá antes de criar outra.

## Padrão de módulo (copie `src/modulos/cadastros`)
1. `contrato.ts`: `interface` com `'<modulo>.<assunto>.<acao>': Operacao<Entrada, Saida>`. Só tipos e constantes.
   Nos módulos vazios, troque o `type ... = Record<never, never>` por essa `interface`, com o mesmo nome.
2. `principal/servico.ts`: a regra, em funções que recebem `ctx`. Os testes chamam aqui.
3. `principal/index.ts`: `definirModulo` liga nome → validação zod → serviço, com `consulta` (lê), `gravacao`
   (transação automática) ou `tarefa` (async: PDF, arquivo). Peças de validação em `nucleo/validacao.ts`.
4. `tela/index.ts`: rotas e itens de menu. Troque `EmConstrucao` pela tela. Detalhe: `foraDoMenu: true`.
5. Na tela: `useConsulta('nome', entrada)` para ler, `await chamar('nome', entrada)` para gravar.
   Lance `ErroNegocio(mensagem, codigo, campo)`: o `Formulario` mostra a mensagem no campo de mesmo `nome`.

## Regras que não se quebram
- **Dinheiro**: inteiro em centavos (`...Centavos`, `..._centavos`). Tela: `CampoDinheiro` e `formatarDinheiro`. Dividir: `ratear`.
- **Estoque** é por variação e só muda por `movimentar()` / `estornarMovimentacoes()`. Nunca grave em `movimentacoes` ou `saldos`.
- **Nada do histórico é alterado ou apagado**: corrige-se com outro lançamento. O banco recusa (gatilhos).
- **Condicional** sai do `disponivel` e entra em `condicional`; a soma é `total_da_loja`.
- **Venda** só por `registrarVenda()`, que congela preço, custo e descrição. Relatório de receita e lucro sai de
  `v_resultado_itens`; peça com preço e saldo, de `v_variacoes`; fiado, de `v_parcelas`. Não refaça essas contas.
- **Dinheiro que entra ou sai**: `registrarPagamento()` / `estornarPagamentos()`. Exige caixa aberto. Fiado:
  `criarCrediario()`, `baixarParcela()`, `estornarBaixas()`. Conta a pagar: `criarContasPagar()`.
- **Data**: `ctx.agora()` e `hoje(ctx)`, nunca `new Date()` no serviço. Texto em hora local, ver `compartilhado/datas.ts`.
- **Relógio errado**: com a data suspeita (`dataSuspeita(ctx)`), o registro recusa toda `gravacao` e `tarefa` fora de `configuracoes.*`.
  O que nasce do calendário (despesa fixa) confere também no serviço.
- **Código da loja** (`banco/loja.ts`): vai dentro do banco e na marca do pendrive. Nunca troque o de um banco com dados: é ele que diz que a cópia é da mesma loja.
- **Arquivo no Windows**: renomear e apagar pelas funções de `nucleo/disco.ts`, que tentam de novo quando o antivírus ou o OneDrive segura o arquivo.
- **SQL**: valor sempre por parâmetro. Só `principal/banco/driver.ts` importa o driver do SQLite.
- Módulo não importa `electron`: use `ctx.plataforma` (escolher/salvar arquivo, `gerarPdf`). Em HTML de PDF, `escaparHtml`.
- A loja usa Windows 10 ou 11 de 64 bits (dono, 2026-12-23). A versão do Electron fica só no `package.json`.

## Combinações entre módulos
- **Custo**: a entrada com custo atualiza `variacoes.custo_centavos` (custo da última compra). Ao editar o custo do produto
  no cadastro, zere (NULL) o das variações, senão o antigo continua valendo.
- **Cancelar venda** (B): na mesma transação, marcar a venda, `estornarMovimentacoes`, `estornarPagamentos`, baixar o que falta
  das parcelas com tipo `cancelamento` e, se veio de condicional aberta, devolver `quantidade_vendida`.
- **Troca** (B): `registrarVenda` com pagamento de forma `troca` + `devolucoes` com `abatido_venda_centavos` igual, na mesma transação.
  Peça com defeito: `devolucao` e, em seguida, `ajuste_saida` com motivo `defeito`.
  Só volta em dinheiro ou crédito o que o cliente pagou de fato na compra e nas trocas dela (`vendas/principal/cadeia.ts`). A parte
  perdoada ou descontada fica em `abatido_fiado_centavos` sem baixa de parcela.
- **Peça que volta** (qualquer módulo): rode dentro de `reativandoPecas()`, que reativa o produto desativado, e avise com `avisoReativados()`.
- **Acerto de condicional** (C): retorno por `movimentar('condicional_retorno')`; o que ficou, `registrarVenda` com `condicionalItemId`.
- **Balanço** (C): grave `saldo_sistema` na hora em que a peça é contada; no fim, lance só a diferença.

## Banco e migrações
- Tabelas em `src/principal/banco/migracoes/0001-inicial.ts` (comentadas). Já cobre os quatro módulos.
- Faltou algo? Crie migração no **seu** módulo (`definirModulo({ migracoes })`), sem tocar na 0001.
  Números: estoque 100–199, vendas 200–299, rotinas 300–399, relatórios 400–499; 500+ depois da primeira entrega (numa sequência só: 500 estoque, 501 código da loja, 502 estoque, 503 tamanhos G1 a G3).
- Migração já entregue à loja nunca é editada. Antes de atualizar um banco com dados o programa faz uma cópia sozinho.

## Arquivos compartilhados: como não dar conflito
- `src/modulos/{contratos,principal,telas}.ts`: já listam todos os módulos. Não precisa mexer.
- `package.json` / `package-lock.json`: já há `write-excel-file` e `read-excel-file` (Excel) e `bwip-js` (código de barras).
  Dependência nova: combine com o coordenador antes. Biblioteca só da tela vai em `devDependencies` (o Vite embute).
- `src/tela/componentes`, `src/tela/estilos.css`, `src/principal/nucleo`, `src/compartilhado`: mudança pequena, que não quebre quem
  já usa, em commit separado. Componente ou CSS de um módulo só fica na pasta dele, com classe começando pelo nome do módulo.
- Não rode formatador no repositório inteiro.

## Comandos
```
npm ci
npm run verificar        # tipos + lint + testes + build. Tem que passar antes de entregar
npm run janela           # abre o programa de verdade (com tela virtual na VPS), percorre o menu, imagens em .cache/telas
npm run dados:ficticios  # cria .dados-dev/loja.db com uma loja inventada; "npm run dev" e "npm start" usam essa pasta
node ferramentas/janela-recuperacao.mjs   # dados corrompidos, vazios e ausentes, e data errada, na janela; precisa do build
node ferramentas/janela-manual.mjs   # segue o docs/MANUAL.md na janela, com a loja vazia; precisa do build
node ferramentas/janela-telas.mjs manual   # refaz as imagens do manual, em docs/imagens
node ferramentas/janela-dia.mjs ficticio   # um dia inteiro de loja na janela (ou "vazio"); precisa do build; imagens em .cache/telas-dia-*
npx vitest run src/modulos/estoque   # só os testes de uma pasta
```
Na VPS, `npm run dev` precisa de tela e de `-- --noSandbox`. Ela é compartilhada: um comando pesado por vez (build, janela, instalador).
Teste de tela (`.test.tsx`) começa com `// @vitest-environment jsdom`.

## Instalador de Windows
```
nice -n 10 npm run instalador   # sai em release/Estoque-da-Loja-Instalador-<versão>.exe
empacotamento/entregar.sh definitivo   # tudo: gera, testa no Wine, PDFs, partes e conferência ("ensaio" sai em empacotamento/.tmp/ensaio)
```
Usa uma cópia limpa do **último commit** (o que não foi commitado fica de fora) e a versão do `package.json`: aumente-a antes de cada
entrega. Termina conferindo o pacote; se algo reprovar, o comando falha. Teste no Wine e detalhes: `empacotamento/LEIAME.md`.
Para o lojista: `docs/GUIA-DA-LOJA.md`.

**Não mude depois da primeira entrega**: `name` e `productName` do `package.json` e o `appId` do instalador. O programa novo não
acharia os dados nem o programa antigo. Pasta dos dados: `%APPDATA%\Estoque da Loja\dados` (banco com as fotos, `backup.json`,
`erros.log`). As cópias ficam em `Documentos\Backup do Estoque`. Nada pode ser gravado na pasta do programa: a atualização a apaga.
