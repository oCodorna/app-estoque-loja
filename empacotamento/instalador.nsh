; O que o instalador faz a mais que o modelo do electron-builder 26.18.0. Regra: ou termina com o programa novo inteiro, ou sai com
; erro e deixa tudo como estava. O modelo apaga a versão antiga antes de extrair a nova e não confere a extração.
; Aqui: confere o espaço, extrai ao lado (estoque-loja.novo), confere cada arquivo e só então troca as pastas de nome.
; Os dados da loja ficam em %APPDATA% e nada aqui passa por lá.
!define PASTA_DO_EMPACOTAMENTO "${__FILEDIR__}"
!include LogicLib.nsh
!include FileFunc.nsh
!include "getProcessInfo.nsh"
Var pid

!ifndef BUILD_UNINSTALLER
  !include "${PASTA_DO_EMPACOTAMENTO}/.tmp/arquivos-do-programa.nsh" ; gerado a cada pacote por arquivos-do-programa.js
  Var novo
  Var antigo
  Var faltaMB
  Var defeito
  Var esperas
  !define FOLGA_MB 150 ; para o banco, as cópias e o próprio Windows
  !define TEMPORARIOS_MB 50

  ; Avisa, limpa e sai com código 2. O que já estava instalado não foi tocado.
  !macro desistir MENSAGEM
    SetOutPath $TEMP
    RMDir /r "$novo"
    ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "${MENSAGEM}$\r$\n$\r$\nO programa que já estava instalado continua funcionando e os dados da loja não foram mexidos." /SD IDOK
    ${else}
      RMDir "$INSTDIR" ; só sai se estiver vazia
      MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "${MENSAGEM}$\r$\n$\r$\nO programa não foi instalado." /SD IDOK
    ${endif}
    SetErrorLevel 2
    Quit
  !macroend

  ; Entra a pasta em $0 e o espaço necessário, em MB, em $1. $faltaMB sai com quanto falta (0 = cabe, ou não deu para medir).
  Function medirEspaco
    StrCpy $faltaMB 0
    System::Call 'kernel32::GetDiskFreeSpaceExW(w r0, *l .r2, p 0, p 0) i .r3'
    ${if} $3 != 0
      System::Int64Op $2 / 1048576
      Pop $2
      ${if} $2 < $1
        IntOp $faltaMB $1 - $2
        ; Arredonda para cima, de 50 em 50.
        IntOp $faltaMB $faltaMB + 49
        IntOp $faltaMB $faltaMB / 50
        IntOp $faltaMB $faltaMB * 50
      ${endif}
    ${endif}
  FunctionEnd

  !macro exigirEspaco PASTA MB
    StrCpy $0 "${PASTA}"
    IntOp $1 ${MB} + 0
    Call medirEspaco
    ${if} $faltaMB > 0
      StrCpy $4 "$0" 2
      !insertmacro desistir "Falta espaço no computador para instalar o ${PRODUCT_NAME}.$\r$\n$\r$\nLibere mais $faltaMB MB no disco $4 e abra este instalador de novo. Esvaziar a Lixeira costuma ajudar."
    ${endif}
  !macroend

  ; Apaga as pastas que guardaram o programa antigo: .antigo, .antigo2 ... .antigo9. Se algo estiver preso, a sobra fica para a próxima
  ; vez e não atrapalha: $antigo sai com o primeiro nome livre.
  Function limparAntigos
    StrCpy $antigo ""
    ${for} $R4 1 9
      StrCpy $R5 "$INSTDIR.antigo$R4"
      ${if} $R4 == 1
        StrCpy $R5 "$INSTDIR.antigo"
      ${endif}
      RMDir /r "$R5"
      ${ifNot} ${FileExists} "$R5\*.*"
      ${andIf} $antigo == ""
        StrCpy $antigo "$R5"
      ${endif}
    ${next}
    ClearErrors
  FunctionEnd

  ; A instalação anterior parou no meio da troca (queda de luz): o programa antigo volta. Só serve pasta com o .exe e o app.asar;
  ; com um só, é resto de uma limpeza. Enquanto houver uma pasta boa que não voltou, nada é apagado.
  !macro recuperarAntigo
    ${for} $R4 1 9
      StrCpy $R5 "$INSTDIR.antigo$R4"
      ${if} $R4 == 1
        StrCpy $R5 "$INSTDIR.antigo"
      ${endif}
      ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${andIf} ${FileExists} "$R5\${APP_EXECUTABLE_FILENAME}"
      ${andIf} ${FileExists} "$R5\resources\app.asar"
        RMDir "$INSTDIR"
        ClearErrors
        Rename "$R5" "$INSTDIR"
        ${if} ${Errors}
          Goto fimRecuperar
        ${endif}
      ${endif}
    ${next}
    Call limparAntigos
    fimRecuperar:
  !macroend

  !macro customInit
    StrCpy $novo "$INSTDIR.novo"
    SetOutPath $TEMP
    ; Sobras de uma instalação interrompida (queda de luz). Se ela parou no meio da troca, o programa antigo volta.
    RMDir /r "$novo"
    !insertmacro recuperarAntigo

    ${GetParent} "$INSTDIR" $5
    CreateDirectory "$5"
    ClearErrors
    FileOpen $0 "$EXEPATH" r
    FileSeek $0 0 END $6
    FileClose $0
    IntOp $6 $6 / 1048576 ; o pacote compactado é quase todo o instalador
    System::Call 'kernel32::GetVolumePathNameW(w r5, w .r7, i ${NSIS_MAX_STRLEN})'
    System::Call 'kernel32::GetVolumePathNameW(w "$TEMP", w .r8, i ${NSIS_MAX_STRLEN})'
    IntOp $9 ${PROGRAMA_MB} + ${FOLGA_MB}
    ${if} $7 == $8
      IntOp $9 $9 + $6
    ${else}
      IntOp $6 $6 + ${TEMPORARIOS_MB}
      !insertmacro exigirEspaco "$TEMP" $6
    ${endif}
    !insertmacro exigirEspaco "$5" $9
  !macroend

  ; Entram a pasta em $R9, o arquivo em $R8 e o tamanho em $R7. Marca $defeito se faltar ou tiver outro tamanho.
  ; Arquivo que existe e não abre pode estar com o antivírus: insiste, por até 20 s na conferência toda ($esperas).
  Function conferirArquivo
    ${do}
      ClearErrors
      FileOpen $0 "$R9\$R8" r
      ${ifNot} ${Errors}
        ${break}
      ${endif}
      ${ifNot} ${FileExists} "$R9\$R8"
      ${orIf} $esperas >= 20
        SetErrors
        ${break}
      ${endif}
      IntOp $esperas $esperas + 1
      Sleep 1000
    ${loop}
    ${if} ${Errors}
      StrCpy $defeito "$R8"
    ${else}
      FileSeek $0 0 END $1
      FileClose $0
      ${if} $1 != $R7
        StrCpy $defeito "$R8"
      ${endif}
    ${endif}
  FunctionEnd
  !macro conferirArquivo ARQUIVO TAMANHO
    StrCpy $R8 "${ARQUIVO}"
    StrCpy $R7 "${TAMANHO}"
    Call conferirArquivo
  !macroend

  ; Tenta por até 20 s: o antivírus pode estar lendo a pasta. Deixa o erro marcado se não conseguir.
  !macro renomearPasta DE PARA
    StrCpy $R6 0
    ${do}
      ClearErrors
      Rename "${DE}" "${PARA}"
      ${ifNot} ${Errors}
        ${break}
      ${endif}
      IntOp $R6 $R6 + 1
      ${if} $R6 >= 20
        SetErrors
        ${break}
      ${endif}
      Sleep 1000
    ${loop}
  !macroend

  !macro trocarPrograma
    InitPluginsDir
    SetOutPath $PLUGINSDIR
    File "/oname=$PLUGINSDIR\programa.7z" "${APP_64}"
    CreateDirectory "$novo"
    SetOutPath "$novo"
    Nsis7z::Extract "$PLUGINSDIR\programa.7z"
    SetOutPath $PLUGINSDIR
    Delete "$PLUGINSDIR\programa.7z"
    StrCpy $defeito ""
    StrCpy $esperas 0
    StrCpy $R9 "$novo"
    !insertmacro conferirArquivos
    ${if} $defeito != ""
      !insertmacro desistir "Não foi possível gravar o ${PRODUCT_NAME} inteiro neste computador. Quase sempre é falta de espaço.$\r$\n$\r$\nLibere pelo menos 1 GB no disco e abra este instalador de novo. Se continuar, avise quem cuida do programa."
    ${endif}

    RMDir "$INSTDIR" ; vazia, numa instalação nova
    ${if} ${FileExists} "$INSTDIR\*.*"
      Call limparAntigos
      !insertmacro renomearPasta "$INSTDIR" "$antigo"
      ${if} ${Errors}
        !insertmacro desistir "O Windows não deixou trocar o programa antigo pelo novo.$\r$\n$\r$\nFeche o ${PRODUCT_NAME}, reinicie o computador e abra este instalador de novo."
      ${endif}
    ${endif}
    !insertmacro renomearPasta "$novo" "$INSTDIR"
    ${if} ${Errors}
      !insertmacro renomearPasta "$antigo" "$INSTDIR"
      !insertmacro desistir "O Windows não deixou gravar o programa novo.$\r$\n$\r$\nReinicie o computador e abra este instalador de novo."
    ${endif}
  !macroend

  !macro customInstall
    SetOutPath $INSTDIR
    Call limparAntigos
    ; Cópia do instalador que o modelo guardava para atualização pela internet, que este programa não tem.
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    ClearErrors
  !macroend
!endif

; No desinstalador. Numa atualização a pasta .antigo pode ser a única cópia boa do programa, então ali não se apaga.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$INSTDIR.novo"
    RMDir /r "$INSTDIR.antigo"
    ${for} $R4 2 9
      RMDir /r "$INSTDIR.antigo$R4"
    ${next}
  ${endif}
!macroend

; O modelo chama isto depois de incluir as macros dele e antes de remover a versão antiga: é o único ponto que serve para a troca.
; Depois da troca, o desinstalador antigo já não está na pasta, e o modelo segue sem rodá-lo; registro e atalhos são refeitos por ele.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    !insertmacro trocarPrograma
    !include "${PASTA_DO_EMPACOTAMENTO}/instalador-modelo.nsh"
  !endif
!macroend
