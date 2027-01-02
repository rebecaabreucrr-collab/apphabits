#!/usr/bin/env bash
# Envia o plugin direto para o site na Hostinger, por cima do que está lá (sem desinstalar nada).
# Uso: wordpress/enviar.sh <minha-rotina.zip> <https://site> [--so caminho/no/plugin]
# As credenciais vêm de hosting_files_generate-upload-url (valem poucos minutos), pela entrada padrão,
# uma por linha: url, auth_key, rest_auth_key. Nunca gravar no repositório.
# Nunca excluir o plugin no site: o uninstall.php apaga os dados da usuária.
set -euo pipefail
ZIP="$(realpath "$1")"; SITE="${2%/}"; ONLY=""; [ "${3:-}" = "--so" ] && ONLY="${4:?}"
read -r URL; read -r AUTH; read -r REST
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT; cd "$W"; unzip -q "$ZIP"
BASE=wp-content/plugins; n=0; same=0
send() {
  local f="$1" size code; size=$(wc -c < "$f" | tr -d ' ')
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$URL/$BASE/$f?override=true" -H "X-Auth: $AUTH" -H "X-Auth-Rest: $REST" -H 'Tus-Resumable: 1.0.0' -H "Upload-Length: $size" -H 'Upload-Offset: 0')
  [ "$code" = 201 ] || { echo "FALHOU ao criar $f ($code)"; exit 1; }
  code=$(curl -sS -o /dev/null -D h -w '%{http_code}' -X PATCH "$URL/$BASE/$f?override=true" -H "X-Auth: $AUTH" -H "X-Auth-Rest: $REST" -H 'Tus-Resumable: 1.0.0' -H 'Content-Type: application/offset+octet-stream' -H 'Upload-Offset: 0' --data-binary "@$f")
  [ "$code" = 204 ] && grep -qi "^upload-offset: $size" h || { echo "FALHOU ao enviar $f ($code)"; exit 1; }
  n=$((n+1)); echo "enviado $f"
}
igual() { curl -s --max-time 40 -o r "$SITE/$BASE/$1?c=$RANDOM$RANDOM" && cmp -s r "$1"; }
# primeiro o app, por último o PHP (é ele que avisa o celular que tem versão nova)
{ find minha-rotina/app -type f ! -name sw.js; echo minha-rotina/app/sw.js; find minha-rotina -maxdepth 2 -type f -path '*/includes/*'; find minha-rotina -maxdepth 1 -type f ! -name minha-rotina.php; echo minha-rotina/minha-rotina.php; } > lista
while read -r f; do
  if [ -n "$ONLY" ]; then [ "$f" = "minha-rotina/$ONLY" ] || continue
  elif [[ "$f" == minha-rotina/app/* ]] && igual "$f"; then same=$((same+1)); continue; fi
  send "$f"
done < lista
echo "pronto: $n enviados, $same já iguais"
