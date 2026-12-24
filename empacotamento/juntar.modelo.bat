@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Programas chamados pelo caminho completo, para nunca rodar um arquivo com o mesmo nome que esteja nesta pasta.
set "SIS=%SystemRoot%\System32"
"%SIS%\chcp.com" 850 >nul
title Estoque da Loja
set "FINAL=@FINAL@"
set "JUNTANDO=juntando-nao-abra.tmp"
set "SHA=@SHA@"

echo.
echo  ESTOQUE DA LOJA - preparar o instalador
echo.
pushd "%~dp0"
if errorlevel 1 goto sem_pasta

if not exist "%FINAL%" goto partes
echo  O instalador já está nesta pasta. Conferindo...
call :conferir "%FINAL%"
if not errorlevel 1 goto pronto
echo  Ele está com defeito. Vou montar de novo.
echo.

:partes
@CHAMADAS@
call :espaco
if errorlevel 1 goto pouco_espaco

echo  Juntando as @TOTAL@ partes. Pode levar um minuto...
copy /y /b @SOMA@ "%JUNTANDO%" >nul
if errorlevel 1 goto sem_espaco
echo  Conferindo se o arquivo está perfeito...
call :conferir "%JUNTANDO%"
if errorlevel 1 goto estragado
move /y "%JUNTANDO%" "%FINAL%" >nul
if errorlevel 1 goto sem_espaco

:pronto
echo.
echo  PRONTO! O instalador foi conferido e está certo.
echo.
echo  Agora feche esta janela e dê dois cliques neste arquivo, aqui na mesma pasta:
echo     %FINAL%
echo.
pause
exit /b 0

:parte
if not exist "%~1" goto parte_falta
if not "%~z1"=="%~2" goto parte_ruim
exit /b 0
:parte_falta
echo  FALTA UM ARQUIVO: %~1
echo.
echo  Salve as @TOTAL@ partes e este arquivo na mesma pasta e clique nele de novo.
echo  Os nomes têm que ficar iguais aos que você recebeu, sem "(1)" no fim.
echo.
echo  Os arquivos vieram dentro de um .zip? Então faça assim:
echo   1. Feche esta janela.
echo   2. Clique no arquivo .zip com o botão direito e escolha "Extrair tudo".
echo   3. Abra a pasta que aparecer e clique neste arquivo dentro dela.
exit /b 1
:parte_ruim
echo  ARQUIVO INCOMPLETO: %~1
echo.
echo  Ele não baixou inteiro. Apague, baixe de novo e clique aqui outra vez.
exit /b 1

:espaco
rem Espaço livre pela última linha do dir, que é igual em português e inglês: quantidade, "pasta(s)", bytes.
rem No disco do Windows conta também a instalação, que vem depois. Se não der para medir, segue em frente.
set "PRECISA=@MB_JUNTAR@"
if /i "%CD:~0,2%"=="%LOCALAPPDATA:~0,2%" set "PRECISA=@MB_TUDO@"
set "LIVRE="
for /f "tokens=3" %%a in ('dir /-c "%~dp0." 2^>nul') do set "LIVRE=%%a"
if not defined LIVRE exit /b 0
set "RESTO="
for /f "delims=0123456789" %%a in ("%LIVRE%") do set "RESTO=%%a"
if defined RESTO exit /b 0
set "MB=%LIVRE:~0,-6%"
if not defined MB set "MB=0"
set /a FALTA=PRECISA-MB
if %FALTA% leq 0 exit /b 0
exit /b 1

:conferir
"%SIS%\certutil.exe" -hashfile "%~1" SHA256 | "%SIS%\findstr.exe" /i /c:"%SHA%" >nul
exit /b %errorlevel%

:estragado
del "%JUNTANDO%" >nul 2>nul
echo.
echo  NÃO DEU CERTO: o arquivo montado não confere com o original.
echo.
echo  Apague as @TOTAL@ partes, baixe todas de novo e tente outra vez.
echo  Se continuar assim, avise quem cuida do programa.
goto erro

:sem_espaco
del "%JUNTANDO%" >nul 2>nul
echo.
echo  NÃO DEU CERTO: o Windows não conseguiu gravar o instalador nesta pasta.
echo.
echo  Copie as @TOTAL@ partes e este arquivo para uma pasta na Área de Trabalho,
echo  veja se o computador tem pelo menos 1 GB livre e tente de novo.
goto erro

:pouco_espaco
echo  FALTA ESPAÇO NO DISCO %CD:~0,2%
echo.
echo  Libere mais %FALTA% MB e clique neste arquivo de novo. Esvaziar a Lixeira ajuda.
echo  Se estes arquivos estão num pendrive, copie tudo para a Área de Trabalho.
goto erro

:sem_pasta
echo  NÃO DEU CERTO: não consegui abrir a pasta. Copie tudo para a Área de Trabalho e tente de novo.

:erro
echo.
pause
exit /b 1
