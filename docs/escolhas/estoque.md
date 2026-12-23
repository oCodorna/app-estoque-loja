# Estoque: escolhas para o dono confirmar

Cada linha diz o que o programa faz hoje e qual seria a alternativa.

## Preço e custo
- **Lucro**: você digita o lucro em cima do custo (custo 45 com 120% vira 99) e o programa mostra embaixo quanto da venda é lucro (55%). Alternativa: digitar direto a porcentagem da venda.
- **Custo da peça**: vale o custo da última compra. Alternativa: custo médio entre as compras.
- **Frete e desconto da compra**: entram só no total a pagar, não no custo de cada peça. Alternativa: dividir entre as peças.
- **Promoção**: é um preço "de/por" por produto, vale até você apagar e não pode ser maior que o preço normal. Alternativa: promoção com data para acabar.
- **Remarcar preços**: o preço novo vem terminando em ,90, e dá para trocar. Alternativa: vir sem arredondar.
- **Mudança de preço definitiva**: o preço antigo não fica guardado. Alternativa: guardar a lista de preços que a peça já teve.

## Entrada de mercadoria
- **Pagamento ao fornecedor**: vem em 1 vez; em mais vezes, uma por mês. A soma das parcelas tem que bater com o total da compra. Alternativa: aceitar soma diferente.
- **Cancelar entrada**: as peças saem do estoque, as contas são canceladas e o custo anterior volta. O programa não deixa se alguma conta já foi paga ou se alguma peça já saiu. Alternativa: deixar cancelar só uma parte.
- **Entrada pela metade**: ao sair da tela, fica guardada para terminar depois. Alternativa: perguntar antes de guardar.
- **Peça com custo zero**: o programa avisa, mas deixa entrar. Alternativa: não deixar.

## Produtos e estoque
- **Desativar produto, tamanho ou cor de um produto**: só quando não tem mais peça na loja nem em condicional. Alternativa: deixar desativar com peça sobrando.
- **Aviso de estoque mínimo**: aparece quando tem menos que o mínimo, sem contar o que está em condicional. Alternativa: avisar já quando chega no mínimo, ou contar o condicional.

## Planilha
- **Importar**: ou entra tudo, ou não entra nada. Antes de gravar, o programa faz uma cópia de segurança.
- **Importar de novo**: a mesma planilha é bloqueada, mesmo com outro nome ou outra ordem. Peça que já teve movimento é recusada, com a opção de deixá-la de fora. Alternativa: somar as quantidades.
- **Excel antigo (.xls)**: não abre; o programa pede para salvar como .xlsx.

## Etiquetas
- **Tipos prontos**: três de rolo (40x25, 50x30 e 33x22 mm) e três de folha A4 (65, 33 e 21 por folha). Falta saber qual etiqueta e qual impressora a loja usa.

# O que não foi verificado
- Impressão em papel de verdade, impressora térmica e leitor de código de barras. Os códigos foram lidos por programa, a partir dos PDFs.
- Medidas das folhas A4: foram postas de memória, dos modelos comuns. Imprima uma folha comum e confira por cima da etiqueta.
- Programa no Windows (inclusive Windows 7/8) e planilha feita no Excel de verdade.
- Campo de data: no computador de teste apareceu como mês/dia/ano. No Windows em português deve sair dia/mês/ano, mas não foi visto.
