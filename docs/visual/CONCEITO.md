# Conceito C: Ateliê

**A ideia.** O programa é feito do que a loja já tem na mão: o menu é uma peça de jeans cru com pesponto ocre, o nome da loja é a
etiqueta de papel presa nele, e cada roupa aparece como roupa (foto ou desenho da categoria, na cor certa, com a régua de tamanhos).
A venda vira uma comanda de papel ao lado das peças, e o Início é uma etiqueta grande com o dia da loja e o resto a um clique.

Ver: `npm run build`, `npm run dados:ficticios`, `node ferramentas/janela-conceito.mjs` (imagens em `.cache/conceito`; `movimento` grava o filme).

Qual peça comum usar e como ver cada tela: `docs/visual/PECAS.md`.

## Cores e letras
Tudo em `src/tela/tokens.css`, claro e escuro em par; nenhuma cor solta nas telas.

| Papel | Claro | Escuro |
|---|---|---|
| Jeans (menu, ações, colunas do gráfico) | `#1f4069` / `#26507f` | `#182c47` / `#92bbea` |
| Linha de costura (só onde há costura, e a linha da média) | `#e09f3e` / `#c07c17` | `#dc9c3f` / `#e4a94f` |
| Etiqueta (preço, tamanho, cabeçalho da grade) | `#f4ecdb` | `#e9dfca` |
| Chão e papel | `#f3f2f0` / `#ffffff` | `#121923` / `#1b2532` |

- **Familjen Grotesk** nos títulos e números, **Figtree** no texto: licença OFL, embutidas, algarismos da mesma largura.
- Ícones de linha do **Lucide** (ISC), copiados para `componentes/Icone.tsx`. Os desenhos das roupas são próprios (`Peca.tsx`).

## O que mudou e por quê
- **Menu**: o que se usa todo dia fica à vista, um clique (Início, balcão, Clientes, Produtos, Consultar estoque, Fiado, Condicional e
  Relatórios). Estoque, Cadastros, Rotinas e Configurações abrem uma gaveta ao lado com o resto. Itens de 40 px que nunca mudam de
  altura; uma seta avisa quando há mais embaixo. A lista do que fica à vista está no alto de `Menu.tsx`. Tab, Enter e Esc funcionam.
- **Cópia de segurança**: mora no pé do menu, sempre à vista, ao lado do botão de tema. Se a cópia **falhar**, a faixa vermelha
  volta ao topo de qualquer tela.
- **Início**: um número manda (vendas de hoje) e quatro acompanham. As explicações foram para o "i". Gráfico que se lê com o mouse ou
  as setas, com a média; avisos na mesma altura; mais vendidos, categorias e formas de pagamento em abas. O atalho "Ver N avisos" saiu,
  porque os avisos já aparecem sem rolar.
- **Vender**: cada peça com desenho, cor e tamanho; à direita, a comanda com as linhas, o total e Receber. A peça entra na lista e o
  total troca com movimento de 220 ms, sem segurar o leitor.
- **Pagamento**: formas à esquerda e a conta (total, falta, troco) num papel fixo à direita.
- **Produtos e Consultar estoque**: cores, régua de tamanhos com o saldo e preço em etiqueta, na própria linha.
- **Novo produto**: a etiqueta da peça se monta ao lado enquanto a pessoa preenche. **Caixa**: o dinheiro da gaveta primeiro.
- **Fiado**: quanto do total já venceu, numa barra. **Relatórios**: três colunas, tudo sem rolar.

## O que falta para o programa inteiro
1. **Telas só com o tema novo**: Trocas, Vendas feitas, Entrada, Ajustes, Remarcar, Etiquetas, Condicional, Balanço, Contas, Cadastros e
   Configurações herdam cores, letras e componentes, mas a disposição delas é a antiga.
2. **Um dado a mais na lista de produtos**: `estoque.produtos.listar` não traz foto, cores nem saldo por tamanho. Hoje cada linha visível
   lê a ficha (`estoque.produtos.ler`, três por vez). O certo é a lista devolver `miniatura`, `cores` e `tamanhos` numa consulta só.
3. **Processo principal** (fora deste trabalho): `backgroundColor` da janela ainda é o cinza antigo; deve acompanhar `--fundo`.
4. **Manual e guia**: trocar as imagens e contar que quatro grupos do menu abrem numa gaveta.
5. Os roteiros de janela (`janela-dia`, `janela-estoque`, `janela-recuperacao`, `abrir-janela`) já abrem a gaveta por `ferramentas/menu.mjs`.
