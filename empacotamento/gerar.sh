#!/usr/bin/env bash
# Gera o instalador de Windows (10/11, 64 bits) no Linux. Uso: npm run instalador
# Trabalha numa cópia limpa do último commit, em empacotamento/.tmp/copia; a pasta de desenvolvimento não é usada.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); raiz=$(dirname "$aqui")
copia=$aqui/.tmp/copia
export ESTOQUE_COPIA=$copia ESTOQUE_SAIDA=${ESTOQUE_SAIDA:-$raiz/release}
# Caches próprios: nada é gravado em ~/.cache.
export XDG_CACHE_HOME=$aqui/.tmp/cache ELECTRON_BUILDER_CACHE=$aqui/.tmp/cache/electron-builder
export ELECTRON_BUILDER_WINE_TOOLSET_DIR=$aqui/wine-falso CSC_IDENTITY_AUTO_DISCOVERY=false # dispensa o Wine, ver LEIAME

if [ -n "$(git -C "$raiz" status --porcelain)" ]; then
  echo "AVISO: há mudanças sem commit. Elas NÃO entram no instalador." >&2
fi
rm -rf "$copia"; mkdir -p "$copia" "$ELECTRON_BUILDER_CACHE" "$ESTOQUE_SAIDA"
git -C "$raiz" archive HEAD | tar -x -C "$copia"
# Só para testes (testar-wine.sh): altera a cópia antes de compilar.
if [ -n "${ESTOQUE_AJUSTE_DE_TESTE:-}" ]; then echo "PACOTE DE TESTE: $ESTOQUE_AJUSTE_DE_TESTE"; node "$ESTOQUE_AJUSTE_DE_TESTE" "$copia"; fi
versao=$(node -p 'require(process.argv[1]).version' "$copia/package.json")

# --ignore-scripts: nada é compilado nem baixado para Linux.
(cd "$copia" && npm ci --ignore-scripts --no-audit --no-fund && npm run build)
[ -d "$aqui/node_modules/electron-builder" ] || npm ci --prefix "$aqui" --ignore-scripts --no-audit --no-fund
exe=$ESTOQUE_SAIDA/Estoque-da-Loja-Instalador-$versao.exe
rm -rf "$ESTOQUE_SAIDA/win-unpacked"; rm -f "$exe" "$exe.blockmap" "$ESTOQUE_SAIDA"/*.nsis.7z
"$aqui/node_modules/.bin/electron-builder" --win --x64 --publish never --projectDir "$copia" --config "$aqui/electron-builder.config.cjs"
node "$aqui/verificar.js" || { rm -f "$exe" "$exe.blockmap"; echo "Pacote reprovado: instalador apagado." >&2; exit 1; }
(cd "$ESTOQUE_SAIDA" && ls -l "$(basename "$exe")" && sha256sum "$(basename "$exe")")
