# Olhar de conjunto

As regras que deixam os módulos iguais, e o que ficou de fora. A lista de defeitos foi aplicada nos quatro módulos em 24/12/2026.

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
| Linha com ações | "Editar" e "Desativar" (ou "Parar"), discretos, mesmo que o clique na linha também abra. |
| Quantidade e tamanho juntos | "3 P", mas "5 do 38": dois números lado a lado se leem errado. |

O botão vermelho sai sozinho de `icone={{ nome: 'alerta', nivel: 'erro' }}` no `Dialogo`; falta só pôr `textoCancelar="Voltar"`.

## Ficou de fora

| Tela | O quê | Por quê |
|---|---|---|
| Conferir e Contagem | Tamanho no canto da miniatura | O nome da peça já termina no tamanho |
| Condicional nº, pergunta | "Salvando…" no botão atrás da pergunta | Só aparência; mudar mexe no formulário comum |
| Condicional nº a 125%, com muita coisa preenchida | O desconto e o pagamento pedem rolagem dentro do papel | O aviso das peças e o total ficam à vista, que é o que não pode passar |
| Nova entrada a 125% | "Guardar para terminar depois" continua com borda | Gosto: nada fica inacessível |

## Já corrigido (comum e Início)

- Descrição ou nome comprido jogava os botões para baixo do título: agora o texto quebra e os botões ficam à direita.
- Menu a 125%: o item escolhido ficava meio apagado sob a seta, ou fora da vista quando a janela mudava de tamanho.
- Diálogo comprido: os botões ficam à vista enquanto os campos rolam (Nova conta, Despesa fixa, Começar balanço, Editar cliente).
- Papel a 125%: "R$ 199,80" se partia em duas linhas; agora quebra o rótulo.
- "Vamos começar": todos os passos por fazer têm a cor de link. O sublinhado num só era o mouse parado no meio da tela na hora da foto;
  o roteiro das imagens agora tira o mouse da frente (`mouse: true` na cena mantém).
- Relatórios: "Outros relatórios" com a seta reta. Cadastros: "Mostrar inativos" ao lado da busca, como em Clientes e Fornecedores.
