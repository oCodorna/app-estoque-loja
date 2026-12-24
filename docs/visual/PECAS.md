# Peças comuns: qual usar

As propriedades e um exemplo estão no comentário de cada peça, em `src/tela/componentes/`. Todas em uso, com dados inventados, em
`dev/mostruario.tsx` (imagens: `node ferramentas/mostruario.mjs`). Importe de `../../../tela/componentes`.

| Preciso de… | Use | Arquivo |
|---|---|---|
| Trabalho à esquerda e conta à direita (venda, troca, entrada, acerto) | `ComPapel`, `Papel`, `TotalDoPapel` | `Papel.tsx` |
| O mesmo, dentro de um formulário | `Formulario acoesNoPapel` + `AcoesDoFormulario` no `pe` do `Papel` | `Formulario.tsx` |
| Uma peça de roupa numa lista | `LinhaDePeca` | `Organizar.tsx` |
| Trocar o assunto ou o filtro da tela | `Trocador` | `Organizar.tsx` |
| O número que importa e os outros ao lado | `Numeros` (o primeiro é o grande) | `Organizar.tsx` |
| Pares "rótulo: valor" | `Dados` | `Organizar.tsx` |
| Campos que quase ninguém usa | `Recolhido` (abre sozinho se o erro for num campo dele) | `Organizar.tsx` |
| Etapas em ordem | `Passos` (`emLinha` no alto da tela) | `Organizar.tsx` |
| Agir sobre o que está marcado na lista | `BarraPresa` | `Organizar.tsx` |
| Dizer o que foge do normal numa linha | `Situacao` | `Organizar.tsx` |
| Título na mesma linha da busca da tabela | `Tabela titulo` | `Tabela.tsx` |
| Coluna que some na tela estreita | `soNaLarga` na coluna; repita o dado na 2ª linha de outra com a classe `so-na-estreita` | `Tabela.tsx` |
| Lista vazia ou nada encontrado | `EstadoVazio` (`icone` se ajudar) | `EstadoVazio.tsx` |
| Não deu para ler os dados | `EstadoErro aoTentarDeNovo={consulta.recarregar}` | `EstadoVazio.tsx` |
| Esperar a lista | `Tabela linhas={undefined} carregando`: já guarda o lugar | `Tabela.tsx` |
| Janela com símbolo no título | `Dialogo icone={{ nome, nivel }}`; `data-foco` no controle que recebe o foco | `Dialogo.tsx` |
| Explicação curta no "i" | `Dica` | `Marca.tsx` |
| Quantos há de cada tamanho | `Regua` (sem `quantidade`: só os nomes) | `Peca.tsx` |

- `ComPapel` e `BarraPresa` precisam ser filhos diretos de `Pagina`, ou de um `Formulario` que seja filho direto dela.
- **Botão principal**: um por tela, azul cheio. Laranja só foca campo e costura; não é cor de ação.
- **Cor**: sempre de `tokens.css`. Faltou uma? Peça, com o par claro e escuro.
- **Diálogo**: o botão que age fica à direita. Se ele apaga algo, o foco começa no outro (`useConfirmar` já faz).
- **Avisos** (`useAvisos`): enquanto há um, `.conteudo` e o trabalho do `ComPapel` ganham folga embaixo, para o fim da lista não ficar atrás dele.
- **Buscar (Ctrl+K)**: acha sozinha toda tela do menu. Não abre com outro `dialog` aberto.
- **Larguras**: a 125% a janela da loja tem 1093 px. O CSS muda em 1180 px e em 980 px; use os mesmos números.

# Ver a tela de verdade

```
npm run dados:ficticios     # uma vez por workspace
npm run build && node ferramentas/janela-telas.mjs vendas vender --so=700,125
```
Na VPS, build e janela rodam numa das vagas: `vez.sh <comando>` (o coordenador diz onde está). Tipos, lint e testes, direto, com `nice -n 10`.
Lote: `vendas`, `estoque`, `rotinas`, `inicio` ou `comum`. Depois dele, pedaços do nome das cenas (nenhum: todas). `--lista` mostra os
nomes sem abrir nada. As cenas ficam em `ferramentas/cenas/<lote>.mjs` e são de quem cuida do lote; como escrever uma está no alto de
`ferramentas/janela-telas.mjs`. Imagens em `.cache/telas-<lote>/`. O programa abre com uma cópia dos dados: não mexe em `.dados-dev`.
