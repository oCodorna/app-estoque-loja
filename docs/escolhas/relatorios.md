# Relatórios e painel inicial: escolhas para o dono confirmar

Cada linha diz o que o programa faz hoje e qual seria a alternativa.

## Vendas
- **Total de vendas**: já vem sem os descontos e sem o que foi devolvido ou trocado. Alternativa: mostrar o total vendido e deixar as devoluções à parte.
- **Devolução**: desconta no dia em que a peça voltou, mesmo que a venda seja de outro mês. Alternativa: descontar do mês da venda.
- **Venda cancelada**: some do dia em que foi feita, mesmo que o cancelamento seja depois; no caixa, a saída do dinheiro aparece no dia do cancelamento. Alternativa: descontar só no dia do cancelamento.
- **Venda no fiado**: conta inteira no dia da venda. Quando o cliente paga, entra no caixa, mas não vira venda de novo. Alternativa: contar só quando o dinheiro entra.
- **Ticket médio e número de vendas**: na troca, só conta a diferença paga; troca sem diferença não é venda nova. Alternativa: contar toda troca como uma venda.
- **Devolução e vendedor**: desconta de quem fez a venda, não de quem atendeu a devolução. Alternativa: não descontar de ninguém.
- **Semana**: vai de segunda a domingo. Alternativa: de domingo a sábado.
- **Comparação no painel**: hoje é comparado com o mesmo dia da semana passada, até a mesma hora; o mês, com o mês passado até o mesmo dia e hora. Alternativa: comparar com ontem, ou com o mesmo mês do ano passado.
- **Produtos A, B e C**: A são os que juntos somam cerca de 80% das vendas, B os 15% seguintes, C os 5% finais. Alternativa: outros cortes.

## Estoque
- **Estoque baixo**: avisa quando há menos peças do que o mínimo; ter exatamente o mínimo está bom. Alternativa: avisar já ao chegar no mínimo.
- **Peça parada**: 90 dias sem vender (muda em Dados da loja), contados da última venda ou da última chegada de mercadoria. No aviso, conta o produto inteiro; no relatório dá para ver por tamanho e cor. Alternativa: contar só da última venda.
- **Grade furada**: olha cada cor separada e o que vendeu nos últimos 60 dias. Peça que está em condicional conta como falta na loja. Alternativa: olhar o produto com todas as cores juntas.
- **Sugestão de compra**: repete o ritmo dos últimos 30 dias para durar mais 30, e completa até o mínimo. Os dois prazos mudam na tela. Alternativa: usar o mesmo mês do ano passado, quando houver histórico.
- **Valor do estoque**: inclui as peças em condicional e usa o custo da última compra. Alternativa: custo médio.

## Dinheiro
- **Resultado do período**: vendas, menos o custo das peças vendidas, menos as despesas. Boleto de mercadoria não entra como despesa, porque o custo já saiu em cada peça vendida. Alternativa: um relatório à parte, só do dinheiro que entrou e saiu.
- **Despesa do mês**: vale pelo dia do vencimento, paga ou não. Alternativa: pelo dia em que foi paga.
- **Fora do resultado**: juros do fiado, fiado perdoado e peças perdidas aparecem embaixo, só para informar. Alternativa: somar e descontar no resultado.
- **Contas vencendo**: o painel avisa das vencidas e das que vencem em até 7 dias. Alternativa: outro prazo.
- **Fiado e condicional**: quem vence hoje ainda está em dia; o atraso começa amanhã. Alternativa: já avisar no próprio dia.

# O que não foi verificado
- No Windows e no Electron 22 (Windows 7/8): só foi aberto na VPS, em Linux.
- O arquivo do Excel aberto no Excel de verdade: foi lido de volta por programa (números e datas certos), não visto na planilha.
- O PDF impresso em papel, e o PDF de uma lista com muitas páginas.
- Com as telas dos outros módulos (vender, trocar, receber fiado, condicional, contas): os testes montam esses registros com os serviços centrais da base. Vale repetir a conferência com o caixa depois de juntar tudo.
- Se as telas de destino dos botões "Ir para…" e dos primeiros passos funcionam: nesta branch elas ainda estão em construção.
- Leitor de tela e telas com menos de 1280 pontos de largura.
- Velocidade no computador da loja: medida só na VPS.
