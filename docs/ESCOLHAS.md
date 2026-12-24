# Escolhas para o dono confirmar

Cada linha diz o que o programa faz hoje e qual seria a alternativa. Se está bom assim, não precisa responder nada.
As que mais mudam o dia a dia vêm primeiro.

## 1. As que mais mudam o dia a dia
- **Cópia de segurança durante o dia**: além da primeira do dia e da que sai ao fechar o programa, há uma ao fechar o caixa e outra a cada 3 horas, se algo novo foi gravado; ela espera a tela ficar 2 minutos parada, ou 5 horas no máximo. Alternativa: outro intervalo.
- **Desligar o Windows com o programa aberto**: se há algo sem cópia, uma cópia em andamento ou um pendrive que não recebeu a última, o programa pede ao Windows para esperar, copia e fecha sozinho. O Windows mostra que o programa está segurando, e dá para desligar assim mesmo. Alternativa: não segurar.
- **Pendrive das cópias**: é reconhecido por um arquivo gravado nele (`estoque-da-loja.txt`), mesmo que mude de letra. Outro pendrive no lugar só recebe cópias depois de escolhido em "Adicionar pendrive ou pasta". Se o pendrive traz cópias de outro computador, o programa pergunta antes de usar. Alternativa: copiar em qualquer pendrive que estiver ali.
- **Quantas cópias ficam guardadas**: até umas 50 em cada lugar: as 10 mais novas, a última de cada dia por 30 dias, a de cada mês por um ano e 5 de antes de restaurar ou atualizar. Se o disco aperta (menos de 10% livre, ou sem lugar para mais 3 cópias; nunca exige mais de 5 GB, a não ser que as 3 cópias passem disso), as que fazem menos falta saem antes: ficam sempre a mais nova, a última de cada dia por 7 dias, a de cada semana por 5 semanas, a de cada mês por um ano e a última de antes de restaurar ou atualizar. Alternativa: um número fixo, menor.
- **Peça sem estoque**: o programa não deixa vender. Alternativa: marcar "Permitir vender peça com estoque zerado no sistema" em Dados da loja; aí ele pergunta e registra.
- **Vendedor**: se há vendedor cadastrado, é obrigatório dizer quem vendeu, na venda e na condicional. Com um só, ele já vem escolhido. Alternativa: deixar opcional.
- **Desconto alto**: acima de 10% o programa pergunta, mas deixa. O limite muda em Dados da loja. Alternativa: outro limite, ou proibir.
- **Limite do fiado**: se a compra passa do limite do cliente, o programa pergunta e deixa vender. Alternativa: proibir.
- **Primeiro vencimento do fiado**: vem para um mês depois, e dá para mudar. Alternativa: dia fixo do mês.
- **Multa e juros do fiado**: vêm desligados. Ligados, a multa entra uma vez e os juros contam por dia, sem juro sobre juro; é uma sugestão, e você muda o valor ao receber. Alternativa: já ligados, ou valor obrigatório.
- **Troca só com a venda original**: é preciso achar a venda no programa. Alternativa: aceitar peça sem a venda.
- **Data errada do computador**: se a data voltou, ou se passaram mais de 45 dias desde o último uso, o programa para e pede para conferir o relógio; se a data estiver certa, um botão libera. Erro menor para a frente, como um mês, não é percebido. Alternativa: outro número de dias.
- **Prazo de troca**: depois de 30 dias (muda em Dados da loja) o programa avisa e deixa continuar. Alternativa: proibir.
- **Troca por outro tamanho ou cor do mesmo modelo**: sai pelo valor que o cliente pagou, mesmo que o preço tenha mudado; dá para desmarcar. Alternativa: cobrar o preço de hoje.
- **Preço da condicional**: vale o do dia em que a peça saiu. Alternativa: o preço do dia do acerto.
- **Lucro**: você digita o lucro em cima do custo (custo 45 com 120% vira 99) e o programa mostra quanto da venda é lucro (55%). Alternativa: digitar a porcentagem da venda.
- **Custo da peça**: vale o da última compra. Alternativa: custo médio.
- **Comprovante**: cupom de 80 mm ou folha A4, sempre com "não é documento fiscal". Alternativa: cupom de 58 mm.
- **Etiquetas**: três tipos de rolo (40x25, 50x30 e 33x22 mm) e três de folha A4 (65, 33 e 21 por folha). **Falta saber qual etiqueta e qual impressora a loja usa.**
- **Texto da etiqueta**: tamanho e preço nunca são cortados. Se cor, tamanho e preço não cabem numa linha, o preço vai para a linha de baixo e as barras ficam um pouco mais baixas. Só o nome da cor pode sair com reticências.
- **Etiquetar a loja toda**: "Trazer peças com estoque" põe uma etiqueta para cada peça na loja, com filtro de categoria e marca. Acima de 3.000, saem em partes. O programa não guarda quais peças já foram etiquetadas, então não há esse filtro.

## 2. Dinheiro e caixa
- **Venda cancelada**: o dinheiro volta na mesma forma em que foi pago. No cartão, o estorno na maquininha é feito por você. Alternativa: escolher a forma na hora.
- **Gaveta sem dinheiro bastante**: cancelar venda ou desfazer recebimento é recusado até entrar dinheiro no caixa. Alternativa: deixar o caixa ficar negativo.
- **Caixa esquecido aberto de outro dia**: o programa avisa, mas deixa vender. Alternativa: obrigar a fechar antes.
- **Troco inicial**: ao abrir, vem sugerido o dinheiro contado no último fechamento. Alternativa: começar vazio.
- **Caixa que não bateu**: pergunta, grava a diferença e não abre de novo. Alternativa: permitir reabrir.
- **Conta paga em dinheiro**: já vem marcado "Saiu do caixa da loja"; nas outras formas, vem desmarcado. Alternativa: perguntar toda vez.
- **Desfazer o pagamento de uma conta**: desfaz todos os pagamentos dela de uma vez, no caixa de hoje. Alternativa: escolher qual.
- **Despesas de todo mês**: ao abrir o programa ou as Contas a pagar, ele cria a conta deste mês e a do mês que vem, sem repetir. Alternativa: criar só a deste mês.
- **Próximos 7 dias**: hoje e mais 6 dias. Alternativa: contar de amanhã.

## 3. Fiado
- **O que é pago primeiro**: a parcela que vence antes, entre as escolhidas. Alternativa: você dizer quanto vai para cada uma.
- **Atraso**: quem vence hoje ainda está em dia; o atraso começa amanhã (vale também para a condicional). Alternativa: avisar no próprio dia.
- **Desfazer um recebimento**: o dinheiro sai do caixa de hoje e a dívida volta. Se a venda já foi cancelada, ou se depois houve troca ou devolução que acertou o valor com o cliente, não dá para desfazer: cancele antes a troca ou devolução. Alternativa: só no mesmo dia em que recebeu.
- **Cancelar venda no fiado já paga em parte**: você escolhe devolver em crédito na loja, dinheiro ou Pix; o que falta deixa de ser cobrado. Os juros pagos não voltam. Alternativa: devolver também os juros.
- **Devolver peça comprada no fiado**: abate o que falta daquela compra, da última parcela para a primeira; o que sobrar vira crédito ou dinheiro. Se a peça veio de uma troca, abate primeiro a dívida da compra original. Alternativa: começar da primeira parcela.
- **Devolver peça de dívida perdoada ou com desconto**: só volta para o cliente o que ele pagou de fato. Comprou por 100 e quitou por 90, volta no máximo 90. Alternativa: devolver o preço cheio.
- **Lançar dívida do caderno** e **Perdoar dívida** (não estavam no pedido): botões para trazer a dívida antiga e para dar baixa no que não será pago. Alternativa: tirar.

## 4. Trocas, condicional e clientes
- **Peça com defeito**: não volta para a venda; sai do estoque como perda. Alternativa: guardar à parte para devolver ao fornecedor.
- **Comissão**: o valor devolvido sai da conta de quem fez a venda original. Alternativa: não descontar.
- **Cancelar uma troca com fiado novo já pago em parte**: o que o cliente pagou vira crédito na loja. Alternativa: devolver em dinheiro.
- **Cancelar condicional**: só se o cliente ainda não comprou nada dela; depois, faz-se o acerto. Alternativa: cancelar o restante.
- **Cancelar venda que veio de condicional**: se a condicional está aberta, a peça volta a ficar com o cliente; se já terminou, volta para a loja. Alternativa: sempre para a loja.
- **Desativar cliente**: não deixa se ele deve, tem crédito ou está com condicional. Alternativa: só avisar.

## 5. Mercadoria, preços e estoque
- **Frete e desconto da compra**: entram só no total a pagar, não no custo de cada peça. Alternativa: dividir entre as peças.
- **Pagamento ao fornecedor**: vem em 1 vez; em mais, uma por mês. A soma tem que bater com a compra. Alternativa: aceitar diferença.
- **Cancelar entrada**: não deixa se alguma conta dela já foi paga, mesmo em parte, ou se alguma peça já saiu. Alternativa: cancelar só uma parte.
- **Entrada pela metade**: fica guardada para terminar depois. Alternativa: perguntar antes.
- **Peça com custo zero**: avisa, mas deixa entrar. Alternativa: não deixar.
- **Promoção**: preço "de/por" que vale até você apagar. Tamanho que já custa menos que a promoção fica com o preço dele. Alternativa: com data para acabar.
- **Remarcar preços**: o preço novo vem terminando em ,90, e dá para trocar. O preço antigo não fica guardado. Alternativa: sem arredondar; guardar os preços antigos.
- **Desativar produto, tamanho ou cor**: só sem peça na loja nem em condicional. Se uma peça dele volta (troca, venda cancelada, condicional, ajuste desfeito ou achada no balanço), o produto é reativado sozinho e a tela avisa. Alternativa: deixar com peça sobrando.
- **Estoque mínimo**: avisa quando há menos que o mínimo, sem contar as peças em condicional. Alternativa: avisar ao chegar no mínimo, ou contar a condicional.
- **Importar planilha**: ou entra tudo, ou nada, com cópia de segurança antes. A mesma planilha não entra duas vezes. Se a peça já está cadastrada sem estoque, vale o preço da planilha, e a conferência avisa a mudança. Referência que já é de outro produto é erro. Lê até 20.000 peças e 200 colunas. Excel antigo (.xls) não abre: salve como .xlsx. Alternativa para planilha repetida: somar as quantidades.
- **Balanço**: um de cada vez. Peça que ninguém contou fica como está, a não ser que você escolha zerar. Peça com venda, troca, entrada ou condicional depois de contada (ou durante o balanço, se ainda não foi contada) fica em **Contar de novo**, e o estoque dela só é acertado depois de recontar. Alternativa: vários ao mesmo tempo; já vir marcado para zerar.

## 6. Como os relatórios contam
- **Total de vendas**: já sem descontos, devoluções e trocas. Alternativa: devoluções à parte.
- **Devolução**: desconta no dia em que a peça voltou. Alternativa: no mês da venda.
- **Venda cancelada**: some do dia em que foi feita; no caixa, a saída aparece no dia do cancelamento. Alternativa: descontar só no dia do cancelamento.
- **Venda no fiado**: conta inteira no dia da venda; quando o cliente paga, entra no caixa, mas não vira venda de novo. Alternativa: contar só quando o dinheiro entra.
- **Total em Vendas feitas**: numa troca, conta só a diferença paga; peças devolvidas não são descontadas ali, só nos relatórios. Alternativa: descontar também as devoluções.
- **Número de vendas e valor médio**: na troca, só conta a diferença paga. Alternativa: contar toda troca como venda.
- **Resultado do período**: vendas, menos o custo das peças vendidas, menos as despesas. Boleto de mercadoria não entra, porque o custo já saiu em cada peça vendida. Alternativa: um relatório só do dinheiro que entrou e saiu.
- **Despesa do mês**: vale pelo vencimento, paga ou não. Alternativa: pelo dia do pagamento.
- **Fora do resultado**: juros do fiado, dívida perdoada e peças perdidas aparecem só para informar. Alternativa: entrar na conta.
- **Comparação na tela Início**: hoje com o mesmo dia da semana passada, até a mesma hora; o mês, com o mês passado até o mesmo dia e hora. Alternativa: com ontem, ou com o ano passado.
- **Semana**: de segunda a domingo. Alternativa: de domingo a sábado.
- **Produtos A, B e C**: A somam cerca de 80% das vendas, B os 15% seguintes, C os 5% finais. Alternativa: outros cortes.
- **Peça parada**: 90 dias sem vender (muda em Dados da loja), desde a última venda ou chegada. Alternativa: só da última venda.
- **Grade furada**: olha cada cor e o que vendeu em 60 dias; peça em condicional conta como falta. Alternativa: todas as cores juntas.
- **Sugestão de compra**: repete o ritmo dos últimos 30 dias para durar mais 30, e completa o mínimo; os prazos mudam na tela. Alternativa: usar o mesmo mês do ano passado.
- **Valor do estoque**: inclui as peças em condicional, pelo custo da última compra. Alternativa: custo médio.

## O que não foi verificado
- **Windows de verdade**: o programa rodou em Linux, e o instalador só no Wine, um imitador do Windows. Falta o computador da loja, inclusive a velocidade nele.
- **Impressão em papel**: cupom, A4 e etiquetas foram olhados em PDF; nada foi impresso.
- **Medidas das folhas de etiqueta A4**: vieram dos modelos comuns. Imprima em folha comum e confira por cima da etiqueta antes de gastar uma folha.
- **Leitor de código de barras**: foi imitado pelo teclado. O bipe da contagem do balanço não foi ouvido.
- **Excel de verdade**: as planilhas foram abertas só por programa.
- **Janelas do Windows** de escolher arquivo, salvar e abrir PDF: foram simuladas.
- **Pendrive**: a cópia foi testada em pastas, não em um pendrive.
- **PDF com muitas páginas**, leitor de tela e telas com menos de 1280 pontos de largura.
