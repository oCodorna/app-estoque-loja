# Instalador de Windows gerado na VPS Linux

Sem sudo, sem Docker e sem Wine instalado. Alvo: Windows 10/11 de 64 bits.
**Nada foi executado em um Windows de verdade**: o teste de uso foi no Wine, na VPS.

## Gerar
Na raiz do repositório, com tudo commitado e a versão nova no `package.json`:
```sh
flock /tmp/app-estoque-verificar.lock nice -n 10 npm run instalador   # release/Estoque-da-Loja-Instalador-<versão>.exe
```
O `gerar.sh` copia o último commit para `.tmp/copia`, roda `npm ci` e o build ali, empacota e chama o `verificar.js`, que reprova
o pacote se faltar ou sobrar algo. Os caches ficam em `.tmp/`; pode apagar a pasta, só demora mais na próxima vez.

## Testar no Wine
```sh
npm ci                                   # na raiz: o teste lê o banco com o better-sqlite3
empacotamento/preparar-wine-teste.sh     # uma vez: Wine do Ubuntu 24.04 extraído em .tmp/, sem instalar
ESTOQUE_COMPRESSAO=store ESTOQUE_SAIDA=$PWD/empacotamento/.tmp/saida-teste \
  ESTOQUE_AJUSTE_DE_TESTE=$PWD/empacotamento/ajuste-de-teste.cjs npm run instalador   # versão 99.0.0, com uma migração a mais
node empacotamento/testar-wine.mjs release/Estoque-da-Loja-Instalador-<versão>.exe \
  empacotamento/.tmp/saida-teste/Estoque-da-Loja-Instalador-99.0.0.exe
```
Instala, abre o programa, grava, atualiza, confere os dados e a cópia de antes da migração, e desinstala.
**Nunca entregue o pacote 99.0.0 à loja.**

A janela fica oculta nesse teste. Ao mostrá-la, o Chromium 156 (Electron 45) aborta no Wine 9, que só simula parte das funções de
janela do Windows. O resto é o programa instalado de verdade: processo principal, tela carregada, ponte e banco. Os cliques são
testados no Linux por `npm run janela`.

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

## Se o computador da loja for antigo
O método foi provado com um app mínimo (commit `8fda8f0`), não com o app de verdade:
- **Windows 7/8**: Electron 22.3.27 e better-sqlite3 8.7.0, baixado com `prebuild-install`. Sem correções de segurança desde 2023.
- **32 bits**: Electron 42.11.18 e better-sqlite3 12.11.1. O Electron 44 e o better-sqlite3 13 já não têm 32 bits.
- Se o PC aguentar, é melhor instalar Windows 10/11 de 64 bits.

## Alternativa
GitHub Actions com `windows-latest`, se este método quebrar ou para testar em Windows. Exige do dono conta, repositório privado e
autorização para enviar o código; os minutos de Windows custam mais que os de Linux.

## Comprovado
- **No pacote 0.1.0** (111,7 MB), pelo `verificar.js`: programa e SQLite de Windows 64 bits, Electron 45.8.2, identidade certa e só build
  mais dependências de execução. Sem testes, mapas, ferramentas, dados fictícios ou banco.
- **No Wine**, pelo `testar-wine.mjs`: instalar com atalhos; criar o banco com as migrações; gravar e ver na tela; segunda abertura sai
  sozinha; cópia do dia e de fechamento; atualizar para a 99.0.0 com os dados intactos, a migração aplicada e a cópia de antes dela
  íntegra; desinstalar sem perder dados nem cópias. Nada é gravado na pasta do programa.
- **No Linux**, pelo `npm run janela`: janela visível, menu, cadastro, restauração de cópia e campo de data em dia/mês/ano com o sistema
  em inglês.

## Não verificado
- Windows de verdade: janela visível, instalação, tela do SmartScreen, antivírus, impressão, leitor de código de barras.
- As telas do próprio instalador (no Wine ele rodou em modo silencioso) e atualizar com o programa aberto.
- A caixa de areia do Chromium: no Wine o programa abriu com `--no-sandbox`.
