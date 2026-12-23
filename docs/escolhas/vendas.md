# Vendas: escolhas para o dono confirmar

Cada linha diz o que o programa faz hoje e qual seria a alternativa.

## Venda
- **Peça sem estoque**: o programa não deixa vender. Alternativa: ligar nas configurações a venda sem saldo; aí ele pergunta e registra.
- **Desconto alto**: acima de 10% o programa pergunta antes de gravar, mas deixa. Alternativa: outro limite, ou proibir.
- **Vendedor**: se há vendedor cadastrado, é obrigatório dizer quem vendeu; com um só, ele já vem escolhido. Alternativa: deixar opcional.
- **Limite do fiado**: se a compra passa do limite do cliente, o programa pergunta e deixa vender. Alternativa: proibir.
- **Primeiro vencimento do fiado**: vem marcado para um mês depois, e dá para mudar. Alternativa: dia fixo do mês.
- **Comprovante**: cupom de 80 mm ou folha A4, sempre com "não é documento fiscal". Alternativa: cupom de 58 mm.

## Cancelamento
- **Dinheiro de volta**: volta na mesma forma em que foi pago. No cartão, o estorno na maquininha é feito por você. Alternativa: escolher a forma na hora.
- **Gaveta sem dinheiro bastante**: o cancelamento é recusado até entrar dinheiro no caixa. Alternativa: deixar o caixa ficar negativo.
- **Fiado que o cliente já pagou em parte**: você escolhe se devolve em crédito na loja, dinheiro ou Pix; o que falta deixa de ser cobrado. Os juros já pagos não são devolvidos. Alternativa: devolver também os juros.
- **Venda que veio de condicional**: se a condicional ainda está aberta, a peça volta a ficar com o cliente. Se já foi encerrada, volta para a loja. Alternativa: voltar sempre para a loja.

## Troca e devolução
- **Só com a venda original**: é preciso achar a venda no programa. Alternativa: aceitar peça sem a venda.
- **Prazo**: depois de 30 dias o programa avisa e deixa continuar. Alternativa: proibir, ou outro prazo.
- **Mesmo modelo em outro tamanho ou cor**: sai pelo valor que o cliente pagou, mesmo que o preço tenha mudado; dá para desmarcar. Alternativa: cobrar sempre o preço de hoje.
- **Devolução de compra no fiado**: primeiro abate o que falta pagar daquela compra, da última parcela para a primeira; o que sobrar vira crédito ou dinheiro. Alternativa: abater da primeira parcela.
- **Peça com defeito**: não volta para a venda; sai do estoque como perda. Alternativa: guardar à parte para devolver ao fornecedor.
- **Comissão**: o valor devolvido sai da conta de quem fez a venda original. Alternativa: não descontar do vendedor.
- **Cancelar uma troca em que o cliente já pagou parte do fiado novo**: o que ele pagou vira crédito na loja. Alternativa: devolver em dinheiro.

## Clientes e caixa
- **Desativar cliente**: não deixa se ele deve ou tem crédito. Alternativa: só avisar.
- **Caixa esquecido aberto de outro dia**: o programa avisa, mas deixa vender. Alternativa: obrigar a fechar antes.
- **Troco inicial**: ao abrir, vem sugerido o dinheiro contado no último fechamento. Alternativa: começar sempre vazio.
- **Caixa que não bateu**: pergunta, grava a diferença e não abre de novo. Alternativa: permitir reabrir.

# O que não foi verificado
- Leitor de código de barras de verdade: a leitura foi só imitada pelo teclado.
- Impressora de cupom e impressora comum: os PDFs foram abertos e olhados, nada foi impresso.
- Windows: tudo rodou em Linux. Nesta máquina as datas aparecem como mês/dia nos campos; no Windows em português devem aparecer como dia/mês, mas isso não foi conferido.
- Condicional junto com a tela do módulo de rotinas: os casos foram testados nas regras, sem juntar os dois módulos.
