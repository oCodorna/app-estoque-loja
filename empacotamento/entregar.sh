#!/usr/bin/env bash
# Tudo o que sai para a loja, num comando só: gera o instalador do último commit, testa no Wine, faz os PDFs, divide em partes e confere.
# Uso, na raiz:  empacotamento/entregar.sh ensaio       sai em empacotamento/.tmp/ensaio
#                empacotamento/entregar.sh definitivo   sai em release/
# ESTOQUE_VEZ=<programa> faz cada passo pesado esperar a vez numa máquina dividida. Registro de cada passo em <saída>/registro.
# Os antigos para testar a atualização são os .exe de .cache/antigo. Falhou um passo: diz qual e sai com erro.
set -uo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); raiz=$(dirname "$aqui"); cd "$raiz"
case "${1:-}" in
  ensaio) export ESTOQUE_SAIDA=$aqui/.tmp/ensaio ;;
  definitivo) export ESTOQUE_SAIDA=$raiz/release ;;
  *) echo "Uso: empacotamento/entregar.sh ensaio|definitivo" >&2; exit 2 ;;
esac
[ -z "$(git status --porcelain)" ] || { echo "Há mudanças sem commit: faça o commit antes." >&2; exit 1; }
[ -d "$aqui/.tmp/prefixo-modelo" ] || { echo "Rode antes empacotamento/preparar-wine-teste.sh" >&2; exit 1; }
shopt -s nullglob
antigos=("$raiz"/.cache/antigo/Estoque-da-Loja-Instalador-*.exe)
[ ${#antigos[@]} -gt 0 ] || { echo "Falta um instalador antigo em .cache/antigo para testar a atualização." >&2; exit 1; }

# A pasta é refeita do zero: um pacote velho nunca se mistura com o novo.
rm -rf "$ESTOQUE_SAIDA"; mkdir -p "$ESTOQUE_SAIDA/registro"
versao=$(node -p 'require("./package.json").version')
exe=$ESTOQUE_SAIDA/Estoque-da-Loja-Instalador-$versao.exe
inicio=$SECONDS
echo "Commit $(git rev-parse --short HEAD), versão $versao, saída em $ESTOQUE_SAIDA"

passo() { # passo <nome> <comando...>
  local nome=$1 t=$SECONDS r; shift
  "$@" >"$ESTOQUE_SAIDA/registro/$nome.txt" 2>&1; r=$?
  if [ $r -eq 0 ]; then echo "ok    $nome: $((SECONDS - t)) s"; return 0; fi
  echo "FALHA $nome: $((SECONDS - t)) s"; tail -n 15 "$ESTOQUE_SAIDA/registro/$nome.txt"; return 1
}
# O tempo dos passos com vez inclui a espera; o de dentro sai no registro.
vez() { ${ESTOQUE_VEZ:-} bash -c 't=$SECONDS; "$@"; r=$?; echo "Trabalho: $((SECONDS - t)) s"; exit $r' _ "$@"; }
partes() {
  local p r=0
  for p in "$ESTOQUE_SAIDA"/entrega/*.bin; do
    [ "$(stat -c %s "$p")" -lt 50000000 ] || { echo "Parte com 50 MB ou mais: $p"; r=1; }
  done
  # Pela ordem numérica das partes.
  [ "$(printf '%s\0' "$ESTOQUE_SAIDA"/entrega/*.bin | sort -zV | xargs -0 cat | sha256sum)" = "$(sha256sum <"$exe")" ] || { echo "As partes remontadas não dão o instalador."; r=1; }
  ls -l "$ESTOQUE_SAIDA/entrega"; sha256sum "$exe"; return $r
}
sem_wine() { # processos cujo WINEPREFIX fica nesta pasta
  local p achou=0
  for p in /proc/[0-9]*; do
    if tr '\0' '\n' 2>/dev/null <"$p/environ" | grep -q "^WINEPREFIX=$aqui/"; then echo "Ficou vivo: ${p#/proc/} $(tr '\0' ' ' 2>/dev/null <"$p/cmdline")"; achou=1; fi
  done
  return $achou
}

# Os PDFs não dependem do pacote: saem enquanto ele é gerado.
passo pdfs nice -n 10 node empacotamento/gerar-pdfs.mjs & pdfs=$!
passo gerar vez "$aqui/gerar.sh"; gerou=$?
wait "$pdfs" && [ $gerou -eq 0 ] || { echo "REPROVADO em $((SECONDS - inicio)) s. Não entregue."; exit 1; }

filhos=()
passo wine-do-zero vez node empacotamento/testar-wine.mjs "$exe" & filhos+=($!)
for a in "${antigos[@]}"; do
  v=$(basename "$a" .exe); v=${v##*-}
  passo "wine-atualiza-$v" vez node empacotamento/testar-wine.mjs "$a" "$exe" "atualiza-$v" & filhos+=($!)
done
{
  passo entrega node empacotamento/entrega.mjs && passo partes partes \
    && passo juntar vez node empacotamento/testar-juntar.mjs
} & filhos+=($!)
falhas=0
for f in "${filhos[@]}"; do wait "$f" || falhas=1; done
sleep 3 # o Wine leva um instante para sair
passo sem-wine-vivo sem_wine || falhas=1
rm -rf "$ESTOQUE_SAIDA/win-unpacked" "$ESTOQUE_SAIDA/.icon-ico" "$ESTOQUE_SAIDA"/{builder-debug.yml,builder-effective-config.yaml,*.blockmap}
for r in "$ESTOQUE_SAIDA"/registro/*.txt; do t=$(sed -n 's/^Trabalho: //p' "$r"); [ -z "$t" ] || echo "      sem a espera, $(basename "$r" .txt): $t"; done
[ $falhas -eq 0 ] || { echo "REPROVADO em $((SECONDS - inicio)) s. Não entregue."; exit 1; }
cat "$ESTOQUE_SAIDA/registro/partes.txt"
echo "TUDO CERTO em $((SECONDS - inicio)) s. Falta olhar as páginas dos PDFs."
