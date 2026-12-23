#!/usr/bin/env bash
# Gera o instalador de Windows a partir do Linux. Uso: ./gerar.sh [win10-x64|win10-ia32|win7-x64|win7-ia32] [versao]
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd)
variante=${1:-win10-x64}; versao=${2:-1.0.0}
case $variante in
  win10-x64)  electron=45.8.2;  sqlite=13.2.0;  arch=x64 ;;
  win10-ia32) electron=42.11.18; sqlite=12.11.1; arch=ia32 ;;  # better-sqlite3 so publica 32 bits ate o Electron 42
  win7-x64)   electron=22.3.27; sqlite=8.7.0;   arch=x64 ;;   # 22 e o ultimo que roda em Windows 7/8
  win7-ia32)  electron=22.3.27; sqlite=8.7.0;   arch=ia32 ;;
  *) echo "variante desconhecida: $variante" >&2; exit 2 ;;
esac
trab=$aqui/.tmp/$variante
# Todos os caches dentro do workspace (Electron, NSIS).
export XDG_CACHE_HOME=$aqui/.tmp/cache ELECTRON_BUILDER_CACHE=$aqui/.tmp/cache/electron-builder
export ELECTRON_BUILDER_WINE_TOOLSET_DIR=$aqui/wine-falso ESTOQUE_APP=$trab  # dispensa Wine, ver LEIAME
export ESTOQUE_ARCH=$arch ESTOQUE_SAIDA=$aqui/saida/$variante CSC_IDENTITY_AUTO_DISCOVERY=false
mkdir -p "$trab" "$ELECTRON_BUILDER_CACHE" "$ESTOQUE_SAIDA"
cp -r "$aqui/app-teste/." "$trab/"; cd "$trab"
npm pkg set version="$versao" devDependencies.electron="$electron" dependencies.better-sqlite3="$sqlite"
# --ignore-scripts: nada e compilado para Linux nem baixado para Linux.
if [ "$variante" = win10-x64 ]; then npm ci --ignore-scripts --no-audit --no-fund
else rm -f package-lock.json; npm install --ignore-scripts --no-audit --no-fund; fi
if [ "${sqlite%%.*}" -lt 13 ]; then
  # Antes da 13 o binario e um por versao do Electron: baixa o de Windows publicado pelo projeto.
  (cd node_modules/better-sqlite3 && node ../prebuild-install/bin.js --platform win32 --arch "$arch" --runtime electron --target "$electron")
fi
[ "${SO_PREPARAR:-}" = 1 ] && exit 0
rm -f "$ESTOQUE_SAIDA"/*-"$versao"-"$arch".exe* "$ESTOQUE_SAIDA"/*.nsis.7z   # restos de geracao interrompida
nice npx electron-builder --win --publish never --config electron-builder.config.js
ls -l "$ESTOQUE_SAIDA"/*.exe
