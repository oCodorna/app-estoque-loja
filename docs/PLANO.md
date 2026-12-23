# Plano — app de estoque da loja de roupas (sogro do dono)

Escrito em 2026-12-23. Estado: decisões do dono fechadas em 2026-12-23 (item 8); construção liberada no mesmo dia, com vários workers em paralelo e entrega única (não fase a fase).
Pedido do dono: app o mais completo possível para estoque de loja de roupas, uso interno, sem gestão de login, com relatórios. Primeiro só o plano.

## 1. O ponto que define o resto: a grade
Em roupa, o produto não é uma unidade. A mesma camiseta existe em P/M/G/GG e em várias cores, e o estoque é contado por
variação (modelo + tamanho + cor), a "grade". Todo o app gira em torno disso.

Segunda regra de base: o estoque nunca é digitado direto. Toda mudança é uma movimentação com data e motivo
(entrada, venda, troca, ajuste, condicional). O saldo é a soma delas, então sempre dá para saber por que um número mudou.

## 2. Rotinas da loja que o app cobre
Dia a dia:
1. Cadastro de produto: modelo, categoria, marca, coleção, fornecedor, custo, preço de venda, margem, foto, grade.
2. Entrada de mercadoria: chegou compra do fornecedor, lança quantidade por tamanho/cor e custo.
3. Etiqueta: imprime etiqueta com código de barras e preço para cada peça.
4. Venda: bipa ou busca a peça, desconto, forma de pagamento (dinheiro, Pix, débito, crédito parcelado, fiado), baixa o estoque sozinho.
5. Troca e devolução: peça volta pro estoque, sai outra, gera diferença ou crédito pro cliente.
6. Condicional: cliente leva peças para provar em casa; ficam "fora da loja" até voltar ou virar venda.
7. Crediário/fiado: venda a prazo, parcelas, quem está devendo e quem está atrasado.
8. Caixa do dia: abertura, sangria, fechamento, conferência por forma de pagamento.

De tempos em tempos:
9. Balanço (inventário): conta as peças da loja, compara com o sistema e acerta a diferença.
10. Ajustes: perda, defeito, furto, brinde, uso próprio.
11. Reposição: estoque mínimo e "grade furada" (modelo que vende mas está sem algum tamanho).
12. Liquidação: achar peça parada há muito tempo para remarcar.
13. Contas a pagar: boletos de fornecedor e despesas fixas.

## 3. Relatórios
- Estoque: posição atual por modelo/tamanho/cor, valor do estoque (a custo e a preço de venda), peças paradas há X dias, grade furada, sugestão de reposição, histórico de movimentações de uma peça.
- Vendas: por dia/semana/mês, por categoria, marca, tamanho, cor, vendedor e forma de pagamento; ticket médio; mais vendidos e menos vendidos (curva ABC).
- Dinheiro: lucro bruto e margem por produto/categoria, fechamento de caixa, fiado em aberto e atrasado, contas a pagar da semana, condicionais em aberto.
- Painel inicial com o resumo do dia e os alertas. Tudo exporta para Excel e PDF.

## 4. Fases
- Fase 0 — Conversa com o sogro (perguntas do item 7). Define o que entra e o que sai.
- Fase 1 — Estoque: instalador para o PC da loja, backup automático, cadastro com grade, fornecedores, entrada de mercadoria, ajustes, consulta, histórico, etiquetas com código de barras, importação do que ele já tem (planilha/caderno). Já dá pra usar.
- Fase 2 — Vendas: tela de venda, formas de pagamento, desconto, troca/devolução, cadastro simples de cliente, caixa do dia.
- Fase 3 — Relatórios e painel, com exportação.
- Fase 4 — Rotinas de loja de roupa: condicional, crediário, contas a pagar, balanço com contagem pelo celular, alertas de reposição e peça parada.
- Fase 5 — Acabamento: ajustes do uso real; opcional, celular pelo Wi-Fi da loja (balanço lendo código de barras pela câmera).

Decisão do dono (2026-12-23): construir tudo em paralelo e entregar junto. As fases acima viram só a lista do que entra.

## 5. Tecnologia (decidido: roda só no computador da loja)
- Programa instalado no computador da loja. Funciona sem internet e não fica exposto, então não precisa de senha.
- Mesma base web (TypeScript, React, Node, SQLite) empacotada como programa de computador com instalador.
  Não verificado ainda: como gerar o instalador a partir da VPS. É a primeira checagem da Fase 1 e depende do sistema do PC da loja.
- Backup entra na Fase 1: os dados ficam num único PC e, se o disco quebrar, perde tudo. Cópia automática diária para pendrive
  e, quando houver internet, para uma pasta de nuvem (Google Drive).
- Atualização: cada versão nova é um instalador rodado no PC da loja; os dados são preservados.
- Celular fica de fora por enquanto; dá para ligar depois pelo Wi-Fi da loja, sem internet.
- Vendedor escolhido numa lista na hora da venda (sem senha), só para o relatório por vendedor.
- Leitor de código de barras USB funciona como teclado, sem integração. Etiqueta sai em PDF para impressora térmica ou folha A4.
- O código é desenvolvido na VPS (regra do dono: nada roda no PC dele); só o instalador vai para a loja.

## 6. Fica de fora (decidido)
- Nota fiscal / NFC-e (certificado digital, SEFAZ, contador: é outro projeto).
- Integração com a maquininha (o valor do cartão é digitado).
- Loja virtual, mais de uma loja, permissões por usuário.

## 7. Perguntas para o sogro
1. Como ele controla hoje (caderno, planilha, outro sistema)? Tem algo para importar?
2. Quantos modelos e quantas peças, mais ou menos?
3. As peças já têm etiqueta com código de barras? Tem leitor e impressora de etiqueta?
4. Vende fiado/crediário? Faz condicional?
5. Quantas pessoas vendem? Paga comissão?
6. Precisa emitir nota/cupom fiscal? Como faz hoje?
7. O que tem na loja: computador, celular, tablet? A internet é estável?
8. O que mais dá dor de cabeça hoje (falta de peça, não saber o que vende, fiado perdido)?

## 8. Decisões do dono (fechadas em 2026-12-23, respondidas no item do plano)
- Onde roda: só no computador da loja (não na VPS).
- Vendas: o app faz tudo, estoque e vendas.
- Nota fiscal: fica de fora.

- Construção: vários workers em simultâneo, entregar tudo junto, sem esperar as respostas do sogro.

Em aberto: sistema do computador da loja (dono ainda não sabe; padrão assumido: Windows 10/11 64 bits) e as respostas do sogro (item 7).
