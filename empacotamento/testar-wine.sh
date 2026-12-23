#!/usr/bin/env bash
# Instala, roda, atualiza e desinstala no Wine portatil (NAO e Windows de verdade).
# Uso: ./testar-wine.sh <variante> <instalador-1> [instalador-2]
set -uo pipefail
aqui=$(cd "$(dirname "$0")" && pwd)
l=$aqui/.tmp/wine/usr/lib; wd=$l/x86_64-linux-gnu/wine; modelo=$aqui/.tmp/prefixo-modelo
[ -d "$modelo" ] || { echo "rode preparar-wine-teste.sh antes"; exit 2; }
export WINEPREFIX=$aqui/.tmp/prefixo-$1 WINEDEBUG=${WINEDEBUG:--all} WINEDLLOVERRIDES="winemenubuilder.exe=d;mscoree=d;mshtml=d;powershell.exe=d"
export LD_LIBRARY_PATH=$wd/x86_64-unix:$l/x86_64-linux-gnu; unset DISPLAY
rm -rf "$WINEPREFIX"; cp -a "$modelo" "$WINEPREFIX"
# O PowerShell do Wine e um simulacro que devolve 0 para tudo, e o instalador entende "programa aberto".
# Sem ele, o instalador usa o caminho alternativo dele (tasklist).
rm -f "$WINEPREFIX"/drive_c/windows/{system32,syswow64}/WindowsPowerShell/v1.0/powershell.exe
trap '"$l/wine/wineserver" -k 2>/dev/null' EXIT
w() { timeout "${T:-240}" "$l/wine/wine64" "$@"; }
u=$(find "$WINEPREFIX/drive_c/users" -maxdepth 1 -mindepth 1 ! -name Public | head -1)
prog="$u/AppData/Local/Programs"; dados="$u/AppData/Roaming/Estoque Loja Teste"
estado() { echo "--- $1"; find "$prog" -maxdepth 2 -name '*.exe' 2>/dev/null | sed "s|$u/||"; find "$u" "$WINEPREFIX/drive_c/users/Public" "$WINEPREFIX/drive_c/ProgramData" -name '*.lnk' 2>/dev/null | sed "s|$WINEPREFIX/drive_c/||"; ls -l "$dados/dados" 2>/dev/null; }
# Mesmo codigo do app (banco.js, dentro do asar instalado), com o Electron em modo Node: sem janela.
gravar() {
  local exe; exe=$(find "$prog" -maxdepth 2 -name 'Estoque Loja Teste.exe' | head -1)
  (cd "$(dirname "$exe")" && ELECTRON_RUN_AS_NODE=1 w "$exe" -e "
    const p=require('path'),a=p.join(process.cwd(),'resources','app.asar');
    const r=require(p.join(a,'banco.js')).gravarELer(p.join(process.env.APPDATA,'Estoque Loja Teste','dados'),require(p.join(a,'package.json')).version);
    require('fs').writeFileSync(p.join(process.env.APPDATA,'resultado.json'),JSON.stringify(r))" >/dev/null 2>&1; echo "app: rc=$?")
  cat "$u/AppData/Roaming/resultado.json" && echo; rm -f "$u/AppData/Roaming/resultado.json"
}
w "$2" /S; echo "instalar 1: rc=$?"; estado "depois de instalar"; gravar
if [ -n "${3:-}" ]; then w "$3" /S; echo "instalar 2 por cima: rc=$?"; estado "depois de atualizar"; gravar; fi
des=$(find "$prog" -maxdepth 2 -name 'Uninstall*.exe' | head -1)
antes=$(sha256sum "$dados/dados/estoque.db" | cut -c1-16)
w "$des" /S; echo "desinstalar: rc=$?"; for i in $(seq 15); do [ -e "$des" ] || break; sleep 1; done
estado "depois de desinstalar"
echo "banco antes=$antes depois=$(sha256sum "$dados/dados/estoque.db" | cut -c1-16)"
[ "${CONTROLE:-}" = 1 ] || exit 0
# Controle: a unica opcao que apaga os dados. Se o teste nao notasse a perda aqui, nao valeria nada acima.
w "$2" /S; w "$(find "$prog" -maxdepth 2 -name 'Uninstall*.exe' | head -1)" /S --delete-app-data; sleep 15
[ -e "$dados/dados/estoque.db" ] && echo "controle: banco AINDA existe" || echo "controle: com --delete-app-data o banco some"
