# Manual da loja

Para instalar, atualizar ou trocar de computador, veja o guia rápido (`GUIA-DA-LOJA.md`).

Os nomes em letra grossa são os que aparecem na tela. O menu fica à esquerda. **Estoque**, **Cadastros**, **Rotinas** e **Configurações** abrem uma lista ao lado. Não achou? Clique na lupa, ao lado de **Início**, e digite o nome da tela, do produto ou do cliente.

A tela **Início** mostra o resumo do dia e os avisos. Clique num aviso para ir direto ao assunto.

## Primeiro dia

### 1. Prepare o programa
1. **Configurações** → **Dados da loja**: ponha o nome e o telefone, que saem no comprovante. Ali também ficam os prazos de troca e de condicional. Clique em **Salvar**.
2. **Configurações** → **Cópias de segurança** → **Adicionar pendrive ou pasta**: escolha um pendrive. Se o computador quebrar, é essa cópia que salva a loja.
3. **Cadastros** → **Vendedores** → **Novo vendedor**, se quiser saber quem vendeu.

### 2. Cadastre as peças
Os tamanhos já vêm prontos: PP a XG, G1 a G3 e 34 a 50. Para criar outro, use **Cadastros** → **Tamanhos** → **Novo tamanho**, ou **Outro tamanho** no cadastro do produto.

Uma por uma:
1. **Produtos** → **Novo produto**: preencha nome, custo e preço. Marque os tamanhos e as cores.
2. Em **Peças que existem**, deixe marcado só o que existe. Clique em **Salvar produto**.
3. Clique em **Lançar quantidades** e digite quantas há de cada.
4. Aperte **Concluir entrada** e confirme. Sem isso, a peça fica sem estoque.

Ou todas de uma vez, pelo Excel:
1. **Estoque** → **Importar planilha** → **Baixar o modelo**. Preencha no Excel e salve.
2. Clique em **Escolher a planilha** e confira os números.
3. Clique no botão **Importar**, embaixo da lista. Sem isso, nada é gravado.

### 3. Faça as etiquetas
1. **Estoque** → **Etiquetas** → **Trazer peças com estoque** → **Trazer peças**.
2. Escolha o **Tipo de etiqueta** e clique em **Abrir para imprimir**.
3. Na impressora, escolha tamanho real (100%). Teste antes numa folha comum.

Se forem mais de 3.000, o programa divide em partes: imprima uma de cada vez.

### 4. Lance o caderno de fiado
1. **Fiado** → **Lançar dívida do caderno**. Digite o nome do cliente. Se ele ainda não existe, clique em **Cadastrar cliente novo**, logo embaixo.
2. Ponha quanto falta pagar, as parcelas e o primeiro vencimento. Clique em **Lançar dívida**.

## Todo dia
1. De manhã, **Caixa do dia** → **Abrir o caixa**: conte o dinheiro da gaveta e digite o valor.
2. Deixe o pendrive das cópias ligado no computador.
3. Venda, troque e receba, como está abaixo.
4. No fim, use **Fechar o caixa**.
5. Feche o programa no X e espere ele guardar a cópia. Só então desligue o computador.

Se o Windows disser que o Estoque da Loja está impedindo o desligamento, espere. Ele termina a cópia e fecha sozinho. Não clique em **Desligar mesmo assim**.

### Vender
![Tela Vender: as peças à esquerda, a conta e o botão Receber à direita](imagens/vender.png)
1. Abra **Vender** e passe o leitor na etiqueta, ou digite o nome da peça.
2. Escolha o cliente, se quiser. No fiado, é obrigatório. Se há vendedores cadastrados, diga quem vendeu.
3. Se houver desconto, use **Desconto (F8)**.
4. Clique em **Receber (F9)** e escolha a forma de pagamento.
5. Confira o troco e clique em **Concluir (F9)**. O comprovante é o botão **Comprovante (cupom)** ou **Comprovante (A4)**.

- Pagou parte em dinheiro e parte de outro jeito? Em **Valor a pagar em dinheiro**, ponha só a parte em dinheiro. Depois escolha a outra forma.
- Fiado: escolha **Fiado / crediário**, as parcelas e o primeiro vencimento.

### Trocar ou devolver
1. **Trocas e devoluções**: ache a venda original.
2. Passe o leitor em cada peça que voltou: o programa conta sozinho. Sem leitor, diga quantas voltaram. Escolha o **Motivo** e marque **Com defeito** se a peça não pode ser vendida de novo.
3. Na troca, escolha a **Peça nova**. Na devolução, pule este passo.
4. Se a peça nova custa mais, use **Receber a diferença**. Se sobra dinheiro, escolha como devolver.
5. Clique em **Concluir troca** ou **Concluir devolução**.

Se a compra foi no fiado, o programa desconta primeiro do que falta pagar.

### Receber o fiado
1. Em **Fiado**, abra o cliente e escolha as parcelas.
2. Clique em **Receber**, diga quanto ele vai pagar (pode ser só uma parte) e confirme.
3. Se ele quiser recibo, clique em **Gerar recibo em PDF**.

Combinou outra data? Escolha a parcela e use **Mudar vencimento**.

### Condicional (levar para provar em casa)
1. **Condicional** → **Nova condicional**: escolha o cliente. Se ele é novo, digite o nome e clique em **Cadastrar cliente novo**.
2. Passe o leitor nas peças e clique em **Gravar saída**. Elas saem do estoque da loja.
3. Clique em **Comprovante em PDF**, escolha onde guardar, imprima e peça para o cliente assinar.

Quando o cliente voltar:
1. Abra a condicional e passe o leitor no que voltou.
2. Se ele ficou com o resto, clique em **Comprou o resto**. Se devolveu tudo, clique em **O resto voltou**.
3. Confira se aparece **Nenhuma peça continua com o cliente**. O que continua não é cobrado.
4. Escolha o pagamento, que aparece à direita, e clique em **Gravar acerto**.

Marcou errado? Use **Limpar**. Precisa de mais dias? **Mudar prazo**.

### Dinheiro que entra ou sai da gaveta
Em **Caixa do dia**:
- **Sangria (tirar dinheiro)**: você tirou dinheiro para levar ao banco ou para casa.
- **Suprimento (pôr dinheiro)**: você pôs mais troco.

Não lance duas vezes: venda, fiado recebido, devolução em dinheiro e conta paga com **Saiu do caixa da loja** já entram sozinhos.

### Fechar o caixa
![Fechar o caixa: um campo para o que foi contado em cada forma de pagamento](imagens/fechar-caixa.png)
1. **Caixa do dia** → **Fechar o caixa**. Conte o dinheiro da gaveta e digite o valor.
2. Veja na maquininha o total de débito e o de crédito, e no banco o de Pix. Digite cada um.
3. Se faltar ou sobrar, conte de novo antes de confirmar. Depois de fechado, ele não abre mais.

## De vez em quando

### Chegou mercadoria
![Entrada de mercadoria: a quantidade de cada tamanho e cor que chegou](imagens/entrada.png)
1. **Estoque** → **Entrada de mercadoria** → **Nova entrada**. Escolha o fornecedor.
2. Procure cada produto e preencha quantas chegaram e o custo. Peça nova: **Cadastrar produto novo**.
3. Se vai pagar depois, marque **Criar as contas a pagar desta compra**.
4. Clique em **Concluir entrada** e depois em **Fazer etiquetas**.

Faltou tempo? Use **Guardar para terminar depois**.

### Pagar contas
1. **Rotinas** → **Contas a pagar** → **Nova conta**: lance o boleto ou o gasto.
2. Aluguel, luz e salário: lance uma vez em **Despesas de todo mês**. O programa repete sozinho.
3. Ao pagar, abra a conta e clique em **Pagar**. Marque **Saiu do caixa da loja** só se o dinheiro saiu da gaveta.

### Balanço (contar as peças)
1. **Rotinas** → **Balanço** → **Começar balanço** → **Começar a contar**. É melhor com a loja fechada.
2. Passe o leitor em cada peça. Para continuar outro dia, use **Parar por agora**.
3. Clique em **Conferir e terminar** e procure na loja o que está em **Faltando**.
4. Se houver peças em **Contar de novo**, use **Voltar a contar** e digite quantas há na loja agora.
5. Veja também **Peças que não foram contadas**. Contou tudo e elas não estão na loja? Escolha **Zerar: contei tudo e elas não estão na loja**. Se contou só uma parte, deixe como está.
6. Clique em **Acertar estoque e terminar**.

### Outras tarefas
- Ver se tem a peça e o preço: **Consultar estoque**.
- Mudar o preço de um produto: **Produtos**, abra o produto, mude **Preço de venda** e clique em **Salvar produto**.
- Mudar o preço de vários ou fazer promoção: **Estoque** → **Remarcar preços**.
- Peça que sumiu, estragou ou foi dada: **Estoque** → **Ajustes**.
- Cadastrar cliente: **Clientes** → **Novo cliente**.
- Saber quanto vendeu e quanto lucrou: **Relatórios**. Para guardar, **Salvar em Excel** ou **Salvar em PDF**.

## Quando algo dá errado
- Errei a venda: em **Vendas feitas**, abra a venda e use **Cancelar venda**. A peça volta para o estoque. No cartão, faça também o estorno na maquininha.
- Perdi o comprovante: em **Vendas feitas**, abra a venda e imprima de novo.
- Recebi o fiado errado: em **Fiado**, abra o cliente, clique em **Pagamentos que o cliente fez** e depois em **Desfazer**.
- Esqueci de fechar o caixa ontem: conte o dinheiro, feche o caixa de ontem e abra o de hoje.
- Aviso sobre a cópia de segurança: resolva no mesmo dia. Veja o guia rápido, na parte das cópias.
- "Confira a data do computador": acerte o relógio do Windows e clique em **Já acertei o relógio**. Se a data mostrada está certa, clique no outro botão.
- O programa abriu pedindo para restaurar uma cópia: confira antes a data, a hora e o fuso do Windows. Depois clique em **Restaurar** na mais nova da lista. Se ela não aparece, ligue o pendrive e use **Restaurar de outro arquivo**.
- Quero voltar a loja para um dia anterior: **Configurações** → **Cópias de segurança** → **Restaurar**. Tudo que foi feito depois daquele momento sai do programa.
