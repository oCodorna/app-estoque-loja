#!/usr/bin/env bash
# So para testar-wine.mjs (gerar.sh NAO precisa disto). Baixa o Wine 9 dos pacotes assinados do Ubuntu 24.04
# e extrai em .tmp/, sem root e sem instalar no sistema. Leva alguns minutos.
set -euo pipefail
p=$(cd "$(dirname "$0")" && pwd)/.tmp
mkdir -p "$p"/apt/{state/lists/partial,cache/archives/partial,deb} "$p/wine"
apt=(apt-get -o Dir::State="$p/apt/state" -o Dir::State::status=/var/lib/dpkg/status -o Dir::Cache="$p/apt/cache"
     -o APT::Architecture=amd64 -o APT::Architectures::=amd64 -o APT::Architectures::=i386)
cd "$p/apt/deb"
# fonts-wine: sem fonte registrada o Chromium entra em recursao infinita e trava ao abrir a janela.
if [ "$(ls *.deb 2>/dev/null | wc -l)" -lt 5 ]; then
  "${apt[@]}" update -qq
  "${apt[@]}" download libwine:amd64 libwine:i386 wine64:amd64 libz-mingw-w64 fonts-wine
fi
for d in *.deb; do dpkg -x "$d" "$p/wine"; done
l=$p/wine/usr/lib; w=$l/x86_64-linux-gnu/wine
cp --update=none "$l"/i386-linux-gnu/wine/i386-windows/* "$w/i386-windows/"   # 32 bits via WoW64, sem libs i386
ln -sf wineserver64 "$l/wine/wineserver"      # o wrapper do Debian aponta para /usr/lib
export WINEPREFIX=$p/prefixo-modelo WINEDEBUG=-all WINEDLLOVERRIDES="winemenubuilder.exe=d;mscoree=d;mshtml=d"
export LD_LIBRARY_PATH=$w/x86_64-unix:$l/x86_64-linux-gnu; unset DISPLAY
rm -rf "$WINEPREFIX"
win=$WINEPREFIX/drive_c/windows; mkdir -p "$win"/{system32,syswow64}
cp "$p/wine/usr/x86_64-w64-mingw32/lib/zlib1.dll" "$win/system32/"   # user32.dll do Wine depende dela
cp "$p/wine/usr/i686-w64-mingw32/lib/zlib1.dll" "$win/syswow64/"
timeout 600 "$l/wine/wine64" wineboot -i || echo "wineboot rc=$? (sem tela costuma sair diferente de 0)"
# "driver" de video nulo: a VPS nao tem tela
timeout 60 "$l/wine/wine64" reg add 'HKCU\Software\Wine\Drivers' /v Graphics /d null /f
"$l/wine/wineserver" -w
