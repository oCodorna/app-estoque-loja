# Olhar de conjunto

O que ainda destoa entre os módulos, visto nas imagens dos lotes em 24/12/2026 (Vendas: as do workspace do lote, ainda fora da main). Do mais visível para o menos.
O que era comum (`src/tela`) e do lote do Início já foi corrigido e está no fim, para ninguém corrigir de novo no módulo.

## A regra que vale para todos

| Assunto | Fica assim |
|---|---|
| Voltar | Primeiro botão do alto, com borda e seta reta (`Icone nome="igual"` virado). O nome diz para onde vai. |
| Cancelar o que já foi gravado | No alto, `discreto`, sem ícone e sem vermelho. O vermelho cheio fica só na pergunta. |
| Pergunta que não dá para desfazer | `Dialogo` com o sinal de alerta, botão vermelho com o verbo ("Cancelar entrada") e, ao lado, "Voltar". Nunca "Cancelar" junto de "Cancelar entrada". |
| Mais filtros | Botão discreto com o ícone `filtros` na linha dos filtros, como em Produtos e Relatórios. |
| Vermelho em dinheiro | Só a parte vencida. Dívida em dia tem a cor do texto. |
| Situação | Só o que foge do normal. "Bateu" e "Encerrada" em toda linha não dizem nada. |
| Sem valor | "—" (travessão), em cinza. |

## Vendas

| Tela | Defeito | Conserto |
|---|---|---|
| Vendas feitas | "Mais filtros" é uma faixa com linhas, da largura da tela; em Produtos e Relatórios é um botão discreto | Botão discreto ao lado do período; os campos abrem embaixo |
| Cliente | "Deve R$ 1.123,54" todo em vermelho, e só R$ 718,53 venceram; em Fiado o mesmo total é escuro | Total na cor do texto; vermelho só no "atrasado" |
| Clientes | Toda dívida em marrom, mesmo em dia | Cor do texto; a linha "atrasado" continua vermelha |
| Venda nº e Devolução nº | "Cancelar venda" em vermelho, com X, solto embaixo da lista; em Condicional e Entrada fica no alto, discreto | Levar para o alto, discreto |
| Caixas anteriores | "Bateu" verde em todas as linhas esconde a que não bateu | Só mostrar a diferença quando houver; senão, "—" |
| Caixa de um dia | "O caixa bateu." e, embaixo, "Bateu" em cada forma: diz duas vezes | Deixar a frase; na tabela, só a forma com diferença |
| Vender, diálogo do caixa | "Abrir caixa" aqui, "Abrir o caixa" no Caixa do dia e no Início | "Abrir o caixa" nos três |
| Vender a 125% | Com o aviso do caixa de ontem, a lista abre com o cabeçalho cortado ao meio | Cabeçalho da lista preso no alto, como em Contagem |
| Vendedores | Só "Desativar" na linha; em Categorias, Marcas e Cores há "Editar" e "Desativar" | Pôr "Editar" |
| Vendas feitas, sem resultado | Etiqueta no vazio; em Trocas, a mesma busca mostra a lupa | Lupa quando for busca sem resultado |
| Cliente, Cadastro aberto | Quatro "—" grandes quando nada foi preenchido | Mostrar só o que tem valor |

## Estoque

| Tela | Defeito | Conserto |
|---|---|---|
| Entrada nº, cancelar | "Cancelar" ao lado de "Cancelar entrada", em azul e sem alerta, para algo que não se desfaz | `DialogoMotivo`: alerta, botão vermelho e "Voltar" (`textoCancelar`) |
| Remarcar preços a 125% | A lista de produtos começa fora da tela, e a barra de baixo cobre os filtros | Os quatro campos de "O que fazer" numa linha só, e a busca na linha dos filtros |
| Nova entrada a 125% | No papel, a caixa "Criar as contas a pagar" aparece cortada ao meio | "Guardar para terminar depois" discreto, para sobrar altura no miolo |
| Entrada nº e ficha da peça | O botão diz só "Voltar"; nos outros módulos, diz para onde | "Voltar à lista" |
| Fornecedores | Só "Desativar" na linha; nos Cadastros há "Editar" e "Desativar" | Pôr "Editar" |
| Ajustes | "Tem na loja" quebra em três linhas, com espaço sobrando ao lado | Largura mínima na coluna |
| Consultar estoque, Produtos, Fornecedores | "–" curto onde os outros usam "—" | "—" |

## Rotinas: Fiado e Condicional

| Tela | Defeito | Conserto |
|---|---|---|
| Condicional nº a 125% | "Forma de pagamento" e "Valor" colados, e o "R$" encostado na lista | Uma embaixo da outra quando o papel é estreito |
| Condicional nº a 125% | O pagamento some atrás do aviso das peças e do total: só cabe uma linha à vista | Encurtar o aviso ("10 continuam com o cliente") e pôr o prazo na mesma linha |
| Condicional nº, pergunta | Atrás da pergunta o botão já diz "Salvando…", e nada foi gravado | Perguntar antes de entrar no estado de gravação |
| Fiado a 125% | A barra "39% já venceu" desce e a lista começa quase fora da tela | Esconder a barra abaixo de 1180 px: o cartão "Atrasado" já diz |
| Condicional encerrada | "Encerrada" em verde, como se fosse algo a notar | Texto simples ou a etiqueta neutra |
| Perdoar dívida | "Cancelar" ao lado de "Perdoar dívida"; nas outras perguntas vermelhas é "Voltar" | "Voltar" |

## Rotinas: Contas a pagar e Balanço

| Tela | Defeito | Conserto |
|---|---|---|
| Conta, cancelar | "Não dá para desfazer" com botão azul e sem alerta; em Venda e Condicional é vermelho com alerta | Alerta e botão vermelho |
| Despesas de todo mês, Conferir, Balanço nº | Voltar com seta de ângulo (‹); nos outros é a seta reta (←) | Seta reta |
| Contas a pagar | "Categoria" sozinha na ponta direita, longe da busca | Ao lado da busca, como nas outras listas |
| Conferir e Contagem | A miniatura da peça não tem o tamanho no canto, como em Vender e Condicional | Passar o tamanho para a miniatura |

## Já corrigido (comum e Início)

- Descrição ou nome comprido jogava os botões para baixo do título: agora o texto quebra e os botões ficam à direita.
- Menu a 125%: o item escolhido ficava meio apagado sob a seta, ou fora da vista quando a janela mudava de tamanho.
- Diálogo comprido: os botões ficam à vista enquanto os campos rolam (Nova conta, Despesa fixa, Começar balanço, Editar cliente).
- Papel a 125%: "R$ 199,80" se partia em duas linhas; agora quebra o rótulo.
- "Vamos começar": todos os passos por fazer têm a cor de link. O sublinhado num só era o mouse parado no meio da tela na hora da foto;
  o roteiro das imagens agora tira o mouse da frente (`mouse: true` na cena mantém).
- Relatórios: "Outros relatórios" com a seta reta. Cadastros: "Mostrar inativos" ao lado da busca, como em Clientes e Fornecedores.
