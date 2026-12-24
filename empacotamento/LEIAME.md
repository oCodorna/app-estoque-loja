# Instalador de Windows gerado na VPS Linux

Sem sudo, sem Docker e sem Wine instalado. Alvo: Windows 10/11 de 64 bits.
**Nada foi executado em um Windows de verdade**: o teste de uso foi no Wine, na VPS.

## Gerar
Na raiz do repositório, com tudo commitado e a versão nova no `package.json`, um comando pesado por vez na VPS:
```sh
nice -n 10 npm run instalador   # release/Estoque-da-Loja-Instalador-<versão>.exe
```
O `gerar.sh` copia o último commit para `.tmp/copia`, roda `npm ci` e o build ali, empacota e chama o `verificar.js`, que reprova
o pacote se faltar ou sobrar algo. Os caches ficam em `.tmp/`; pode apagar a pasta, só demora mais na próxima vez.

## Tudo num comando só
```sh
empacotamento/entregar.sh ensaio       # sai em empacotamento/.tmp/ensaio
empacotamento/entregar.sh definitivo   # apaga e refaz release/; o que vai para a loja fica em release/entrega
```
Gera, confere o pacote (letras, ícone, nada desta máquina), testa no Wine (do zero e por cima de cada
`.cache/antigo/Estoque-da-Loja-Instalador-<versão>.exe`), faz os PDFs, divide, remonta e compara o SHA-256. Diz o tempo de cada passo
e para com erro se algo reprovar. Com `ESTOQUE_VEZ=<programa>`, cada passo pesado espera a vez. No fim, olhe as páginas dos PDFs.
As seções abaixo são os passos, um a um.

## Ícone
```sh
node empacotamento/gerar-icone.mjs   # recursos/icone.ico, de 16 a 256, e docs/imagens/icone-conferencia.png para olhar
```
Serve ao programa, à janela, aos atalhos, ao instalador e ao desinstalador. Só rode de novo se o desenho mudar.

## Guias em PDF
```sh
node empacotamento/gerar-pdfs.mjs   # docs/GUIA-DA-LOJA.md e docs/MANUAL.md viram PDF em release/
```

## Entregar em partes
```sh
node empacotamento/entrega.mjs        # release/entrega: partes de até 45 MB, o .bat que junta e os PDFs
node empacotamento/testar-juntar.mjs  # roda o .bat no Wine: certo, parte faltando, incompleta e estragada
```
O `.bat` (modelo em `juntar.modelo.bat`) só usa comandos do Windows, confere o SHA-256 com o `certutil` e só então dá o nome final ao
instalador. O `certutil` do Wine não funciona; no teste, outro programa de Windows calcula o SHA-256.

## Testar no Wine
```sh
npm ci                                   # na raiz: o teste lê o banco com o better-sqlite3
empacotamento/preparar-wine-teste.sh     # uma vez: Wine do Ubuntu 24.04 extraído em .tmp/, sem instalar
ESTOQUE_COMPRESSAO=store ESTOQUE_SAIDA=$PWD/empacotamento/.tmp/saida-teste \
  ESTOQUE_AJUSTE_DE_TESTE=$PWD/empacotamento/ajuste-de-teste.cjs npm run instalador   # versão 99.0.0, com uma migração a mais
P=release/Estoque-da-Loja-Instalador-<versão>.exe
node empacotamento/testar-wine.mjs $P                   # do zero: instala, usa e desinstala
node empacotamento/testar-wine.mjs $P empacotamento/.tmp/saida-teste/Estoque-da-Loja-Instalador-99.0.0.exe   # atualiza por cima
```
O segundo aceita qualquer par antigo e mais novo com migração a mais, e pode rodar junto com o primeiro. Os dois cadastram, vendem,
geram PDF e Excel (ficam em `.cache/prova-wine-*`) e restauram uma cópia de segurança. As janelas do Windows de escolher e abrir
arquivo são simuladas.
**Nunca entregue o pacote 99.0.0 à loja.**

A janela fica oculta nesse teste. Ao mostrá-la, o Chromium 156 (Electron 45) aborta no Wine 9, que só simula parte das funções de
janela do Windows. O resto é o programa instalado de verdade: processo principal, tela carregada, ponte e banco. Os cliques são
testados no Linux por `npm run janela`.

## Pouco espaço e troca segura
O modelo do electron-builder não confere espaço, apaga o programa antigo antes de extrair o novo e não vê se a extração ficou inteira.
O `instalador.nsh` muda isso: confere o espaço no começo (programa + pacote + 150 MB de folga, no disco do programa e no dos
temporários), extrai em `estoque-loja.novo`, confere o tamanho de cada arquivo e só então troca as pastas de nome. Se algo falhar, avisa,
sai com código 2 e o programa antigo fica como estava. Se a luz cair no meio da troca, a próxima instalação põe o antigo de volta. Restos de
`.antigo` são apagados; se algo estiver preso, usa `.antigo2` e assim por diante. Desinstalar também apaga essas pastas.
Ele depende dos nomes das macros do electron-builder: ao trocar a versão dele, repita os testes.
```sh
node empacotamento/testar-disco.mjs <instalador antigo> <novo> <win-unpacked do novo>   # precisa do gcc; disco simulado
```

## Identidade (não muda depois da primeira entrega)
| O quê | Valor | Serve para |
|---|---|---|
| `appId` | `br.com.estoquedaloja` | ligar a versão nova à instalada |
| `name` | `estoque-loja` | pasta do programa: `%LOCALAPPDATA%\Programs\estoque-loja` |
| `productName` | `Estoque da Loja` | nome visível e pasta dos dados: `%APPDATA%\Estoque da Loja\dados` |

A pasta do programa é apagada a cada atualização. Banco (com as fotos dentro), `backup.json` e `erros.log` ficam na pasta dos dados;
as cópias, em `Documentos\Backup do Estoque` e nas pastas escolhidas. Desinstalar mantém tudo isso. Os dados são por usuário do Windows.

## Como funciona
- **Só o necessário entra**: `out/`, `package.json` e as dependências de execução. O electron-builder tem `package.json` próprio aqui,
  para não pesar no do app.
- **SQLite**: o better-sqlite3 13 traz no npm o binário de Windows pronto, em Node-API, que não depende da versão do Electron.
- **Wine**: o electron-builder só precisa dele no Linux para obter o desinstalador, e o Wine portátil oficial (toolset 1.0.1) foi
  publicado sem as DLLs. O `wine-falso/` extrai o desinstalador com o `UninstallerReader` do próprio electron-builder. É um módulo
  interno: mantenha a versão do electron-builder fixa e repita o teste no Wine ao trocá-la.

## Sem assinatura digital
O SmartScreen mostra "O Windows protegeu o computador": **Mais informações**, depois **Executar assim mesmo**. Pode repetir a cada versão.
No Windows 11 com Controle Inteligente de Aplicativos ligado, pode bloquear sem opção de continuar: é desligar o recurso ou assinar o app.
Fontes: [SmartScreen](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation),
[Smart App Control](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003).

## Alternativa
GitHub Actions com `windows-latest`, se este método quebrar ou para testar em Windows. Exige do dono conta, repositório privado e
autorização para enviar o código; os minutos de Windows custam mais que os de Linux.

## Comprovado
- **No pacote 1.0.0** (111,8 MB), pelo `verificar.js`: programa e SQLite de Windows 64 bits, Electron 45.8.2, identidade certa e só build
  mais dependências de execução. Sem testes, mapas, ferramentas, dados fictícios ou banco.
- **No Wine**, pelo `testar-wine.mjs`: instalar com atalhos; criar o banco; cadastrar, vender e ver na tela; segunda abertura sai
  sozinha; PDF de comprovante, relatório e etiquetas dos 6 modelos, com todas as barras medidas; Excel de relatório e modelo; cópia do dia, de fechamento e manual em pasta à
  parte, e restauração dela; atualizar da 0.1.0 para a 1.0.0 com os dados intactos, as migrações aplicadas e a cópia de antes delas
  íntegra; desinstalar sem perder dados nem cópias. Nada é gravado na pasta do programa.
- **No Linux**, pelo `npm run janela`: janela visível, menu, cadastro, restauração de cópia e campo de data em dia/mês/ano com o sistema
  em inglês.

## Não verificado
- Windows de verdade: janela visível, instalação, tela do SmartScreen, antivírus, impressão, leitor de código de barras.
- As janelas do Windows de escolher, salvar e abrir arquivo (simuladas no teste).
- O `certutil` dentro do `.bat` da entrega, que só existe de verdade no Windows.
- As telas do próprio instalador (no Wine ele rodou em modo silencioso) e atualizar com o programa aberto.
- A caixa de areia do Chromium: no Wine o programa abriu com `--no-sandbox`.
