# Instalador de Windows gerado na VPS Linux

Dá para gerar daqui, sem sudo, sem Docker e sem Wine instalado. **Nada foi executado em um Windows de verdade**:
o teste de instalar, atualizar e desinstalar foi feito no Wine, dentro da VPS.

## Como usar
```sh
./gerar.sh win10-x64 1.0.0      # instalador em saida/win10-x64/
node verificar.js win10-x64     # confere o pacote sem executar
./preparar-wine-teste.sh        # opcional, uma vez: Wine de teste em .tmp/ (Ubuntu 24.04)
CONTROLE=1 ./testar-wine.sh win10-x64 <instalador 1.0.0> <instalador 1.1.0>   # caminhos absolutos
```
Downloads e caches ficam em `.tmp/`. Com a VPS carregada, a compressão leva vários minutos;
`ESTOQUE_COMPRESSAO=store` acelera e aumenta o arquivo (só para teste).

| Variante | Electron | better-sqlite3 | Para |
|---|---|---|---|
| `win10-x64` | 45.8.2 | 13.2.0 | padrão assumido: Windows 10/11 64 bits |
| `win10-ia32` | 42.11.18 | 12.11.1 | Windows 10 de 32 bits |
| `win7-x64`, `win7-ia32` | 22.3.27 | 8.7.0 | Windows 7/8/8.1 |

## Respostas
**1. Gerar o .exe.** Sim, com electron-builder 26.18.0 e NSIS, incluindo ícone, nome e atalhos na área de trabalho e no
menu Iniciar. No Linux o electron-builder só precisa do Wine para obter o desinstalador. O Wine portátil oficial dele
(`toolsets.wine: 1.0.1`) foi publicado sem as DLLs de Windows e não inicia. `wine-falso/` ocupa esse lugar, pela variável
`ELECTRON_BUILDER_WINE_TOOLSET_DIR`, e extrai o desinstalador com o `UninstallerReader` do próprio electron-builder.
Isso usa um módulo interno: fixe a versão do electron-builder e rode `verificar.js` e o teste ao atualizá-la.

**2. SQLite nativo.** O better-sqlite3 13 já traz no pacote npm o binário de Windows x64, em Node-API, que não é preso a uma
versão do Electron. Basta `npm ci --ignore-scripts`, `npmRebuild: false` e `asarUnpack` dos `.node`. Antes da 13 há um binário por versão do
Electron, e o `gerar.sh` baixa o certo. Ele só depende de `KERNEL32.dll` (não exige instalar Visual C++).
- **Recomendado: better-sqlite3.** É estável, tem `transaction()` e serve também no caminho do Windows 7.
- O `node:sqlite`, embutido no Node 24 do Electron, dispensa binário nativo, mas ainda é "release candidate" (1.2) e não
  existe no Electron 22. Fica como plano B.

**3. Windows antigo ou 32 bits.** O mesmo método gera o pacote, mas com custo:
- **Windows 7/8:** só o Electron 22, sem correções desde 2023 (Chromium 108, Node 16). O próprio Windows 7/8 também não recebe
  mais correções. Com o app offline e sem abrir páginas externas o risco cai, mas não some. O código do app teria de rodar em Node 16.
- **32 bits:** o Electron parou na versão 44 e o better-sqlite3 na 13. A combinação usada (Electron 42) saiu de suporte em 2026-10-20;
  o Electron 43, último com 32 bits, sai em 2027-01-05 e exigiria `node:sqlite` ou compilar o better-sqlite3.
- Melhor saída: se o PC aguentar, pôr Windows 10/11 64 bits. Manter duas versões do app dobra os testes.

**4. Dados na atualização.** O banco fica em `app.getPath('userData')/dados`, ou seja, `%APPDATA%\<productName>\dados\estoque.db`.
- **Nunca na pasta do programa** (`%LOCALAPPDATA%\Programs\...`): ela é apagada inteira a cada atualização.
- `deleteAppDataOnUninstall: false` mantém os dados ao desinstalar. No código do NSIS, a atualização chama o desinstalador
  antigo com `/KEEP_APP_DATA --updated`. A única forma de apagar é rodar o desinstalador com `--delete-app-data`.
- Não mudar `appId`, `name` nem `productName` depois da primeira entrega: o app novo não acharia o antigo ou os dados.
- Os dados são por usuário do Windows: outro usuário no mesmo PC veria o estoque vazio.
- Isso não substitui o backup. Vale copiar o banco antes de cada migração.

**5. Sem assinatura.** Baixado da internet, o SmartScreen mostra "O Windows protegeu o computador", com editor desconhecido.
O usuário clica em **Mais informações** e depois em **Executar assim mesmo**. Cada versão nova pode repetir o aviso.
Em Windows 11 com **Controle Inteligente de Aplicativos** ligado, o app pode ser bloqueado sem botão para continuar: a saída é
desligar o recurso em Segurança do Windows ou assinar o app. A instalação é por usuário e não pede administrador.
Fontes: [SmartScreen](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation),
[Smart App Control](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003).

**6. Alternativa.** Não é necessária para gerar. Se este método quebrar, ou para testar em Windows real: GitHub Actions com
`windows-latest`, rodando `npm ci` e `electron-builder --win`. Do dono exigiria uma conta e um repositório no GitHub (privado), o envio
do código para lá e autorização para isso; os minutos de Windows custam mais que os de Linux. Essa máquina é Windows Server, então ainda não
equivale ao PC da loja.

## Aplicar no app de verdade
1. Copiar `electron-builder.config.js` (trocar `appId`, `productName`, `files`, ícone) e `wine-falso/`.
2. Pôr better-sqlite3 em `dependencies` e gravar o banco em `userData/dados`.
3. Rodar o build do Vite antes e chamar o electron-builder com as variáveis do `gerar.sh`.
4. `npm ci --ignore-scripts` não baixa o Electron de Linux: use uma pasta separada da de desenvolvimento.

## O que foi comprovado
No pacote, sem executar (`verificar.js`), nas quatro variantes: programa e SQLite em formato PE da arquitetura certa, versão
certa do Electron, nome do programa nos recursos e um único binário nativo. O instalador `win10-x64` 1.0.0 tem 116,6 MB.

No Wine (`testar-wine.sh`), o programa instalado carregou o SQLite nativo, gravou e leu:

| Variante | Instalar e atalhos | Gravar e ler | Atualizar 1.0.0 → 1.1.0 | Banco igual após desinstalar |
|---|---|---|---|---|
| `win10-x64` | sim | sim (SQLite 3.54.1) | sim, a linha da 1.0.0 continuou lá | sim |
| `win10-ia32` | sim | sim (3.53.2) | não testado | sim |
| `win7-ia32` | sim | sim (3.43.1) | não testado | sim |
| `win7-x64` | sim | sim (3.43.1) | não testado | sim |

Controle: com `--delete-app-data` o banco some, então o teste percebe a perda. No Wine o PowerShell foi desligado, porque o
de lá é um simulacro que faz o instalador achar que o programa está aberto. O ambiente "Windows 7" não foi simulado.

## Não verificado
- Execução em Windows real (7, 10 ou 11), telas do SmartScreen e do antivírus.
- A janela do app: a VPS não tem tela. No Wine rodou o programa instalado em modo Node, com o mesmo `banco.js`.
- O instalador com telas: no Wine foi usado o modo silencioso (`/S`).
- Impressora, leitor de código de barras e atualização com o programa aberto.
- `preparar-wine-teste.sh` do zero, de uma vez só: o download foi feito à parte e o script rodou a partir dos pacotes já baixados.
