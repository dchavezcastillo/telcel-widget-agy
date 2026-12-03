#!/usr/bin/env zsh
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
ENV_FILE="$PROJECT_ROOT/.env"
COOKIE_JAR="$PROJECT_ROOT/cookies.txt"
ARTIFACTS_DIR="$PROJECT_ROOT/artifacts"
REPORT_FILE="$ARTIFACTS_DIR/probe_report.txt"

mkdir -p "$ARTIFACTS_DIR"

# Comprobación pública de transporte: no lee .env, cookies ni tokens y no inicia
# sesión. HTTP 401/404/405 también confirma que DNS/TCP/TLS sí llegaron al servidor.
if [[ "${1:-}" == "--network-only" ]]; then
  command -v jq >/dev/null 2>&1 || { echo "❌ Falta jq para generar el informe."; exit 1; }
  NETWORK_TMP="$(mktemp -d "$ARTIFACTS_DIR/.network-check.XXXXXX")"
  trap 'rm -rf "$NETWORK_TMP"' EXIT
  NETWORK_URLS=(
    "https://www.mitelcel.com/login"
    "https://mi-telcel.smapps.mx/"
    "https://dev.smapps.mx:9000/sso/revoke"
    "https://www.mitelcel.com/oid-authorize-prod/revoke"
  )
  for index in {1..${#NETWORK_URLS}}; do
    (
      curl_code=0
      network_method=OPTIONS
      network_body=()
      if [[ "${NETWORK_URLS[$index]}" == "https://www.mitelcel.com/oid-authorize-prod/revoke" ]]; then
        network_method=POST
        network_body=(--header "Content-Type: application/x-www-form-urlencoded" --data "token=&token_type=revoke")
      fi
      curl -s --connect-timeout 4 --max-time 8 --max-filesize 262144 --request "$network_method" "${network_body[@]}" \
        --output "$NETWORK_TMP/body-$index" --write-out '{"http":"%{http_code}","content_type":"%{content_type}","tls_verify":%{ssl_verify_result},"connect_seconds":%{time_connect},"total_seconds":%{time_total}}' \
        "${NETWORK_URLS[$index]}" > "$NETWORK_TMP/$index.json" || curl_code=$?
      body_kind=empty
      body_meta='{}'
      if [[ -s "$NETWORK_TMP/body-$index" ]]; then
        body_kind="$(jq -Rrs 'try (fromjson | type) catch (if test("(?i)^\\s*(<!doctype|<html)") then "html" else "text" end)' "$NETWORK_TMP/body-$index")"
        body_meta="$(jq -Rsc '
          startswith("\uFEFF") as $bom
          | (try (ltrimstr("\uFEFF") | fromjson | if type == "object" then {
              response_fields: (keys | map(select(test("^[A-Za-z_][A-Za-z0-9_-]{0,39}$"))) | .[0:16]),
              oauth_codes: ([.. | strings | select(test("^(invalid_token|invalid_request|expired_token|token_expired|token_revoked|invalid_access_token|missing_token|unauthorized|access_denied|invalid_grant|invalid_client|unsupported_token_type)$"))] | unique),
              error_present: has("error"), error_value_type: (.error | type),
              public_error_identifier: (if (.error | type) == "string" and (.error | test("^[A-Za-z_0-9]{1,64}$")) then .error else null end),
              public_error_description: (if (.error_description | type) == "string"
                and (.error_description | test("^[A-Za-z .,;:()!?-]{1,180}$"))
                and (.error_description | test(" "))
                and ([.error_description | scan("[A-Za-z]+") | length] | all(. <= 32))
                then .error_description else null end),
              public_session_state: (if (.error_description | type) == "string"
                and (.error_description | test("(?i)^\\s*session\\s+not\\s+found[.!]?\\s*$"))
                then "already_inactive" else "unconfirmed" end),
              error_fields: (if (.error | type) == "object" then .error | keys | map(select(test("^[A-Za-z_][A-Za-z0-9_-]{0,39}$"))) | .[0:16] else [] end),
              success: (if has("success") and (.success | type) == "boolean" then .success else null end)
            } else {} end) catch {}) + {utf8_bom: $bom}' "$NETWORK_TMP/body-$index")"
      fi
      jq --arg url "${NETWORK_URLS[$index]}" --arg method "$network_method" --arg body_kind "$body_kind" --argjson body_meta "$body_meta" --argjson curl_exit "$curl_code" \
        '. + {url: $url, method: $method, response_kind: $body_kind, curl_exit: $curl_exit} + $body_meta' "$NETWORK_TMP/$index.json" > "$NETWORK_TMP/result-$index.json"
    ) &
  done
  wait
  jq -s '{mode: "network_only", checks: .}' "$NETWORK_TMP"/result-*.json > "$ARTIFACTS_DIR/schema_summary.json"
  {
    echo "=== Diagnóstico público de red Mi Telcel ==="
    echo "Sin credenciales, cookies, cuerpos de respuesta ni inicio de sesión."
    jq -r '.checks[] | "\(.method) \(.url) | HTTP \(.http) | curl_exit=\(.curl_exit) | TLS_verify=\(.tls_verify) | respuesta=\(.response_kind) | campos=\((.response_fields // []) | join(",")) | oauth=\((.oauth_codes // []) | join(",")) | error_publico=\(.public_error_identifier // "") | detalle_publico=\(.public_error_description // "") | tiempo=\(.total_seconds)s"' "$ARTIFACTS_DIR/schema_summary.json"
    echo "curl_exit: 0=transporte completado, 5/6=DNS, 7=conexión, 28=timeout, 35=TLS, 60=certificado."
  } | tee "$REPORT_FILE"
  jq -e --argjson expected "${#NETWORK_URLS}" '.checks | length == $expected and all(.curl_exit == 0)' "$ARTIFACTS_DIR/schema_summary.json" > /dev/null || exit 3
  exit 0
fi

if [[ "${1:-}" == "--public-config" ]]; then
  python3 - "$REPORT_FILE" "$ARTIFACTS_DIR/schema_summary.json" <<'PY'
import json
import re
import subprocess
import sys
import urllib.parse

report_path, schema_path = sys.argv[1:]
origin = "https://www.mitelcel.com"
result = {"mode": "public_config", "pages": [], "assets": [], "portal_configs": [], "auth_references": []}

def public_get(url, limit):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "www.mitelcel.com":
        raise ValueError("unexpected_public_origin")
    response = subprocess.run(["curl", "--fail", "--silent", "--connect-timeout", "4",
        "--max-time", "8", "--max-filesize", str(limit), "--user-agent", "Mozilla/5.0", url],
        check=True, capture_output=True)
    if len(response.stdout) > limit:
        raise ValueError("public_asset_too_large")
    return response.stdout.decode("utf-8", errors="replace")

seen = set()
for page in [origin + "/login", origin + "/mitelcel/login"]:
    try:
        html = public_get(page, 512000)
        result["pages"].append({"url": page, "downloaded": True})
        scripts = re.findall(r'<script\b[^>]*\bsrc\s*=\s*[\"\']([^\"\']+\.js(?:\?[^\"\']*)?)[\"\']', html, flags=re.I)
        for src in scripts[:3]:
            asset = urllib.parse.urljoin(page, src)
            if asset in seen or urllib.parse.urlsplit(asset).netloc != "www.mitelcel.com":
                continue
            seen.add(asset)
            try:
                source = public_get(asset, 8000000)
                result["assets"].append({"url": asset, "downloaded": True})
                client = re.search(r'''\b["']?OIDC_CLIENT_ID["']?\s*[:=]\s*["']([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})["']''', source, flags=re.I)
                password_client = re.search(r'''\b["']?OUT_OF_SESSION_OIDC_CLIENT_ID["']?\s*[:=]\s*(?:[\w$]+\(\s*["']OUT_OF_SESSION_OIDC_CLIENT_ID["']\s*,\s*)?["']([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})["']''', source, flags=re.I)
                basic = re.search(r'''["']?MTL_AUTHORIZATION_BASIC["']?\s*[:=]\s*["'`]((?:Basic\s+)?[A-Za-z0-9+/=]+)["'`]''', source, flags=re.I)
                if client or password_client or basic:
                    result["portal_configs"].append({"asset": asset, "oidc_client_id": client[1] if client else None,
                        "password_oidc_client_id": password_client[1] if password_client else None,
                        "basic_literal_present": bool(basic)})
                positions = set()
                for needle in [r"SSO_USERINFO_URL", r"SMAPPS_BASE_ORIGIN", r"revokeUrl", r"/revoke", r"token_type", r"end_session_endpoint", r"function Et\(",
                    r"OIDC_CLIENT_ID", r"OUT_OF_SESSION_OIDC_CLIENT_ID", r"B2F_API_BASE_URL", r"api\.journeys", r"x-wave-sdk", r"token:b2f",
                    r"authorizeUrl", r"x-oidc-redirect-location", r"USERNAME", r"PASSWORD", r"/sso-test",
                    r'"createApiClient"', r'"getAuthorizationHeaders"', r'"getWaveSdkHeaders"', r'"getWaveDeviceHeaders"', r'"getSessionIdHeaders"']:
                    for match in list(re.finditer(needle, source, flags=re.I))[:12]:
                        semantic = needle.startswith('"')
                        if not semantic and any(abs(match.start() - p) < 250 for p in positions):
                            continue
                        positions.add(match.start())
                        auth_flow = needle in [r"authorizeUrl", r"x-oidc-redirect-location", r"USERNAME", r"PASSWORD", r"/sso-test"]
                        before = 1200 if semantic or auth_flow else 180
                        after = 2000 if auth_flow else 1400 if needle == r"function Et\(" else 360
                        context = source[max(0, match.start() - before):match.end() + after]
                        # No respuestas de cuentas: solo fragmentos del bundle público.
                        context = re.sub(r'[A-Za-z0-9_+/=-]{160,}', '[long_public_literal_omitted]', context)
                        result["auth_references"].append({"asset": asset, "context": context})
            except Exception as error:
                result["assets"].append({"url": asset, "downloaded": False, "error_type": type(error).__name__})
    except Exception as error:
        result["pages"].append({"url": page, "downloaded": False, "error_type": type(error).__name__})

with open(schema_path, "w") as output:
    json.dump(result, output, ensure_ascii=False, indent=2)
lines = ["=== Configuración de acceso, Wave y cierre en el código público de Mi Telcel ===", "Sin autenticación, .env, cookies ni tokens de usuario."]
for config in result["portal_configs"]:
    lines.append("Configuración pública: " + json.dumps(config, ensure_ascii=False))
for reference in result["auth_references"]:
    lines.extend([reference["asset"], reference["context"]])
if not result["auth_references"]:
    lines.append("No se localizaron referencias públicas de cierre en los recursos descargados.")
with open(report_path, "w") as output:
    output.write("\n".join(lines) + "\n")
print("\n".join(lines))
if not any(asset["downloaded"] for asset in result["assets"]):
    sys.exit(3)
PY
  exit $?
fi

UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"

# Obtener token MTL_BASIC de forma dinámica
HTML_CONTENT=$(curl -s "https://www.mitelcel.com/mitelcel/login")
JS_PATH=$(echo "$HTML_CONTENT" | grep -o 'src="/assets/index-[^"]*\.js"' | sed 's/src="//;s/"//')
if [ -z "$JS_PATH" ]; then
    echo "❌ Error: No se pudo encontrar el archivo JS principal."
    exit 1
fi
JS_CONTENT=$(curl -s "https://www.mitelcel.com$JS_PATH")
MTL_BASIC=$(echo "$JS_CONTENT" | grep -o 'MTL_AUTHORIZATION_BASIC:"[^"]*"' | sed 's/MTL_AUTHORIZATION_BASIC:"//;s/"//')
if [ -z "$MTL_BASIC" ]; then
    echo "❌ Error: No se pudo extraer MTL_AUTHORIZATION_BASIC del JS."
    exit 1
fi
OIDC_CLIENT_ID="$(printf '%s' "$JS_CONTENT" | python3 -c '
import re, sys
key = "OUT_OF_SESSION_OIDC_CLIENT_ID"
q = chr(34) + chr(39)
pattern = rf"\b[{q}]?{key}[{q}]?\s*[:=]\s*(?:[\w$]+\(\s*[{q}]{key}[{q}]\s*,\s*)?[{q}]([a-f0-9]{{8}}-[a-f0-9]{{4}}-[a-f0-9]{{4}}-[a-f0-9]{{4}}-[a-f0-9]{{12}})[{q}]"
match = re.search(pattern, sys.stdin.read(), flags=re.I)
print(match[1] if match else "")
')"
OIDC_CLIENT_ID="${OIDC_CLIENT_ID:-31f419f6-5446-4e7e-a275-daf60f568698}"

SSO_TOKEN=""
MTL_TOKEN=""
B2F_TOKEN=""

command -v jq >/dev/null 2>&1 || {
  echo "❌ Error: Instala jq (brew install jq) antes de ejecutar el probe."
  exit 1
}

if [[ ! -f "$ENV_FILE" ]]; then
  echo "❌ Error: No existe el archivo .env en la raíz del proyecto."
  exit 1
fi

while IFS='=' read -r key val || [[ -n "$key" ]]; do
  [[ "$key" =~ ^[[:space:]]*# || -z "${key//[[:space:]]/}" ]] && continue
  key="${key//[[:space:]]/}"
  val="$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^["'\''“]//' -e 's/["'\''”]$//')"
  typeset -g "$key=$val"
done < "$ENV_FILE"

TELCEL_PHONE="$(printf '%s' "${TELCEL_PHONE:-}" | tr -d '[:space:]\"'\''“”')"
TELCEL_PASS="${TELCEL_PASS:-}"

if [[ "$TELCEL_PHONE" == "5512345678" || "$TELCEL_PHONE" == "5500000000" || "$TELCEL_PASS" == "TU_PASSWORD" || "$TELCEL_PASS" == "tu_password_aqui" || "$TELCEL_PASS" == "TuPasswordAqui" || -z "$TELCEL_PHONE" || -z "$TELCEL_PASS" ]]; then
  echo "⚠️ Acción requerida: Edita el archivo .env con tu número Telcel y contraseña reales antes de ejecutar el probe."
  exit 2
fi

PASS_B64="$(printf '%s' "$TELCEL_PASS" | tr -d '[:space:]' | base64 | tr -d '\r\n')"

# Garantizar revocación de sesión SSO y limpieza de tokens/cookies al salir del script
cleanup() {
  if [[ -n "$SSO_TOKEN" ]]; then
    echo "🔒 Revocando sesión SSO activa en Mi Telcel (/sso/revoke)..."
    REVOKE_EXIT=0
    HTTP_REVOKE="$(curl -s --connect-timeout 2 --max-time 2 -o /dev/null -w '%{http_code}' \
      -X POST "https://dev.smapps.mx:9000/sso/revoke" \
      -H "Content-Type: application/x-www-form-urlencoded" \
      -H "Accept: application/json" \
      --data-urlencode "token=$SSO_TOKEN" \
      --data-urlencode "token_type=revoke")" || REVOKE_EXIT=$?
    echo "Revoke SSO legacy HTTP Status: $HTTP_REVOKE | curl_exit=$REVOKE_EXIT" | tee -a "$REPORT_FILE"
    if [[ "$REVOKE_EXIT" -ne 0 || "$HTTP_REVOKE" == 000 || "$HTTP_REVOKE" == 5* || "$HTTP_REVOKE" == 404 || "$HTTP_REVOKE" == 405 ]]; then
      REVOKE_EXIT=0
      HTTP_REVOKE="$(curl -s --connect-timeout 4 --max-time 8 -o /dev/null -w '%{http_code}' \
        -X POST "https://www.mitelcel.com/oid-authorize-prod/revoke" \
        -H "Content-Type: application/x-www-form-urlencoded" \
        -H "Accept: application/json" \
        --data-urlencode "token=$SSO_TOKEN" \
        --data-urlencode "token_type=revoke")" || REVOKE_EXIT=$?
      echo "Revoke SSO official proxy HTTP Status: $HTTP_REVOKE | curl_exit=$REVOKE_EXIT" | tee -a "$REPORT_FILE"
    fi
  fi
  rm -f "$COOKIE_JAR" "$ARTIFACTS_DIR/login_output.json" "$ARTIFACTS_DIR/token_exchange.json" "$ARTIFACTS_DIR"/.status_*(N)
}
trap cleanup EXIT

echo "=== Reporte de Pruebas API Mi Telcel ($(date)) ===" > "$REPORT_FILE"

# 1. Inicializar cookies del iframe WebLogin y autenticar vía SSO
echo "1. Autenticando en https://wbl.telcel-id.com:8443/login ..."
curl -s -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
  -X GET "https://wbl.telcel-id.com:8443/login?sitedomain=https://www.mitelcel.com&CCode=52&Type=MSISDN&Invocation=iFrame" \
  -H "User-Agent: $UA" > /dev/null || true

HTTP_LOGIN=$(curl -s -L -o "$ARTIFACTS_DIR/login_output.json" -w "%{http_code}" \
  -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
  "https://wbl.telcel-id.com:8443/login" \
  -H "Origin: https://wbl.telcel-id.com:8443" \
  -H "Referer: https://wbl.telcel-id.com:8443/login?sitedomain=https://www.mitelcel.com&CCode=52&Type=MSISDN&Invocation=iFrame" \
  -H "Content-Type: application/x-www-form-urlencoded; charset=UTF-8" \
  -H "X-Requested-With: XMLHttpRequest" \
  -H "User-Agent: $UA" \
  --data-urlencode "username=$TELCEL_PHONE" \
  --data-urlencode "telcel-pass=$TELCEL_PASS" \
  --data-urlencode "sitedomain=https://www.mitelcel.com" \
  --data-urlencode "CCode=52" \
  --data-urlencode "Type=MSISDN" \
  --data-urlencode "Invocation=iFrame" \
  --data-urlencode "MSISDN=$TELCEL_PHONE" \
  --data-urlencode "Source=" \
  --data-urlencode "pB64=$PASS_B64" \
  --data-urlencode "url=https://wbl.telcel-id.com:8443")

echo "SSO Login HTTP Status: $HTTP_LOGIN" | tee -a "$REPORT_FILE"

SSO_TOKEN=$(jq -r '.token // empty' "$ARTIFACTS_DIR/login_output.json" 2>/dev/null || true)

if [[ -z "$SSO_TOKEN" || "$SSO_TOKEN" == "null" ]]; then
  echo "⚠️ WebLogin 8443 sin token (F5 Bot Defense), autenticando vía OIDC (/oid-authorize-prod)..." | tee -a "$REPORT_FILE"
  OIDC_REDIRECT_URI="https://mtl.smapps.mx:1333/sso/callback"
  AUTH_RESP=$(curl -s -i -G "https://www.mitelcel.com/oid-authorize-prod/authorize" \
    -H "USERNAME: 52$TELCEL_PHONE" \
    -H "PASSWORD: $TELCEL_PASS" \
    -H "Accept: application/json" \
    -H "Accept-Charset: UTF-8" \
    --data-urlencode "client_id=$OIDC_CLIENT_ID" \
    --data-urlencode "response_type=code" \
    --data-urlencode "scope=openid" \
    --data-urlencode "redirect_uri=$OIDC_REDIRECT_URI" \
    --data-urlencode "acr_values=1" \
    --data-urlencode "state=M1T3c3L" \
    --data-urlencode "nonce=MiTelcel7007" || true)
  AUTH_CODE=$(printf '%s' "$AUTH_RESP" | python3 -c '
import json, re, sys, urllib.parse
raw = sys.stdin.read().replace("\r\n", "\n")
headers, body, status = {}, raw, 0
for _ in range(3):
    if not body.startswith("HTTP/"):
        break
    head, _, body = body.partition("\n\n")
    first = head.splitlines()[0].split()
    status = int(first[1]) if len(first) > 1 and first[1].isdigit() else 0
    headers = {k.lower(): v.strip() for line in head.splitlines()[1:] if ":" in line for k, v in [line.split(":", 1)]}
if not 200 <= status < 400:
    sys.exit(0)
valid = []
def collect(value, depth=0):
    if depth > 3:
        sys.exit(0)
    if isinstance(value, dict):
        if value.get("error") or value.get("error_description") or value.get("success") is False:
            sys.exit(0)
        code = value.get("code")
        state = value.get("state")
        if isinstance(code, str) and code.strip() and len(code.strip()) <= 16384 and not re.search(r"[\s\x00-\x1f\x7f]", code.strip()) and not re.fullmatch(r"\d+(?:\.\d+)?", code.strip()):
            if state is not None and state != "M1T3c3L":
                sys.exit(0)
            if state is not None or 200 <= status < 300:
                valid.append(code.strip())
        for key in ("location", "redirect_uri", "redirectUri"):
            if isinstance(value.get(key), str):
                collect(value[key], depth + 1)
    elif isinstance(value, str) and value.strip():
        text = value.strip()
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None
        if isinstance(parsed, (dict, str)):
            collect(parsed, depth + 1)
            return
        if text.lower().startswith("https%3a"):
            text = urllib.parse.unquote(text)
        target = urllib.parse.urlsplit(text)
        if (target.scheme, target.netloc, target.path) != ("https", "mtl.smapps.mx:1333", "/sso/callback"):
            return
        fields = urllib.parse.parse_qs(target.query, keep_blank_values=True)
        if fields.get("error") or len(fields.get("state", [])) != 1 or fields["state"][0] != "M1T3c3L":
            sys.exit(0)
        if len(fields.get("code", [])) == 1 and fields["code"][0]:
            valid.append(fields["code"][0])
try:
    collect(body)
    for key in ("x-oidc-redirect-location", "location"):
        collect(headers.get(key, ""))
except (ValueError, TypeError):
    sys.exit(0)
if valid and all(value == valid[0] for value in valid):
    print(valid[0])
')
  if [[ -n "$AUTH_CODE" ]]; then
    HTTP_LOGIN=$(curl -s -o "$ARTIFACTS_DIR/login_output.json" -w "%{http_code}" \
      -X POST "https://www.mitelcel.com/oid-authorize-prod/token" \
      -H "Accept: application/json" \
      -H "Content-Type: application/x-www-form-urlencoded" \
      --data-urlencode "grant_type=authorization_code" \
      --data-urlencode "redirect_uri=$OIDC_REDIRECT_URI" \
      --data-urlencode "client_id=$OIDC_CLIENT_ID" \
      --data-urlencode "code=$AUTH_CODE")
    SSO_TOKEN=$(jq -r '.access_token // .token // empty' "$ARTIFACTS_DIR/login_output.json" 2>/dev/null || true)
  fi
fi

if [[ -n "$SSO_TOKEN" && "$SSO_TOKEN" != "null" ]]; then
  echo "✅ Token SSO capturado correctamente." | tee -a "$REPORT_FILE"
else
  echo "❌ No se obtuvo Token SSO. No se registra el mensaje de cuenta del proveedor." | tee -a "$REPORT_FILE"
  exit 1
fi

# 2. Intercambio de Token SSO -> Token MTL y Token B2F
MTL_HEADERS=(
  -H "Authorization: Basic $MTL_BASIC"
  -H "Accept: application/json"
  -H "Content-Type: application/json"
  -H "Accept-Charset: UTF-8"
  -H "Code-Version: 38"
  -H "Device-Id: DSK"
  -H "tipoRequest: 1"
  -H "Os: WEB"
  -H "Os-Version: 13"
  -H "X-Channel: web-browser"
  -H "User-Agent: ktor-client"
  -H "Cache-Control: no-cache, no-store"
  -H "Pragma: no-cache"
)

echo "2. Intercambiando token en /security/1.0.0/v2/token ..."
HTTP_TOKEN=$(curl -s -o "$ARTIFACTS_DIR/token_exchange.json" -w "%{http_code}" \
  -X GET "https://mi-telcel.smapps.mx/security/1.0.0/v2/token?user=${TELCEL_PHONE}&token=${SSO_TOKEN}" \
  "${MTL_HEADERS[@]}" -H "App-Version: 0.14" -H "scope: token:mit|token:b2f")

echo "Token Exchange HTTP Status: $HTTP_TOKEN" | tee -a "$REPORT_FILE"

MTL_TOKEN=$(jq -r '.tokenResponse.tokens[]? | select(.id=="token:mit") | .access_token // empty' "$ARTIFACTS_DIR/token_exchange.json" 2>/dev/null || true)
B2F_TOKEN=$(jq -r '.tokenResponse.tokens[]? | select(.id=="token:b2f") | .access_token // empty' "$ARTIFACTS_DIR/token_exchange.json" 2>/dev/null || true)

if [[ -n "$MTL_TOKEN" && -n "$B2F_TOKEN" ]]; then
  echo "✅ Tokens MTL y B2F obtenidos correctamente." | tee -a "$REPORT_FILE"
else
  echo "❌ Falló el intercambio de tokens MTL/B2F." | tee -a "$REPORT_FILE"
  exit 1
fi

# 3. Validar Perfil de Línea (/users/1.0.0/v2/info/validate)
echo "3. Validando perfil de línea en /users/1.0.0/v2/info/validate ..."
HTTP_VALIDATE=$(curl -s -o "$ARTIFACTS_DIR/validate_raw.json" -w "%{http_code}" \
  -X POST "https://mi-telcel.smapps.mx/users/1.0.0/v2/info/validate" \
  "${MTL_HEADERS[@]}" -H "App-Version: 0.14" -H "Token: $MTL_TOKEN" \
  -d "{\"user\":\"$TELCEL_PHONE\"}")

echo "Endpoint Validate Profile HTTP Status: $HTTP_VALIDATE" | tee -a "$REPORT_FILE"

PROFILE=$(jq -r '.validateUserInfoResponse.line.profile // "POSTPAID"' "$ARTIFACTS_DIR/validate_raw.json" 2>/dev/null || echo "POSTPAID")
REGION=$(jq -r '.validateUserInfoResponse.line.region // "9"' "$ARTIFACTS_DIR/validate_raw.json" 2>/dev/null || echo "9")
ACCOUNT=$(jq -r '.validateUserInfoResponse.line.account // "0"' "$ARTIFACTS_DIR/validate_raw.json" 2>/dev/null || echo "0")
IS_SUSPENDED=$(jq -r '.validateUserInfoResponse.line.isSuspended // false' "$ARTIFACTS_DIR/validate_raw.json" 2>/dev/null || echo "false")

echo "Perfil detectado: profile=$PROFILE, region=$REGION" | tee -a "$REPORT_FILE"

# 4-7. Probar endpoints de consumo en paralelo (Home Flow, Detalle Consumo, Paquetes Activos, Factura/MiPlan)
echo "4-7. Probando endpoints Home Flow, Consumo Details, Paquetes Activos y Factura/MiPlan en paralelo..."
BILLING_URL="https://mi-telcel.smapps.mx/services/1.0.0/v2/telcelBilling"
if [[ "$PROFILE" == "MASIVO" ]]; then
  BILLING_URL="https://mi-telcel.smapps.mx/users/1.0.0/miPlan?user=${TELCEL_PHONE}&profile=${PROFILE}&region=${REGION}"
fi
MTL_AUTH_HEADERS=("${MTL_HEADERS[@]}" -H "Token: $MTL_TOKEN" -H "user: $TELCEL_PHONE" -H "profile: $PROFILE" -H "region: $REGION")
WAVE_SESSION_ID="$(python3 -c 'import uuid; print(uuid.uuid4())')"

curl -s -o "$ARTIFACTS_DIR/home_flow_raw.json" -w "%{http_code}" \
  -X GET "https://api.journeys.telcel.wavebybemobi.com/api/components/flow/home?externalCode=52${TELCEL_PHONE}" \
  -H "Authorization: Bearer $B2F_TOKEN" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -H "X-Is-iPad: false" \
  -H "x-wave-sdk: WEB" \
  -H "x-wave-device: iPhone" \
  -H "x-wave-device-type: mobile" \
  -H "x-wave-os: iOS-web" \
  -H "x-wave-os-version: 18.0" \
  -H "x-wave-mobile-services: unknown" \
  -H "x-wave-sdk-type: web" \
  -H "x-wave-sdk-version: 1.1.0" \
  -H "x-wave-app-version: 1.1.0" \
  -H "x-wave-app-version-code: 110" \
  -H "X-Wave-Session-Id: $WAVE_SESSION_ID" \
  -H "Cache-Control: no-cache, no-store" \
  -H "Pragma: no-cache" \
  -H "User-Agent: $UA" > "$ARTIFACTS_DIR/.status_home" &

curl -s -o "$ARTIFACTS_DIR/postpago_raw.json" -w "%{http_code}" \
  -X GET "https://mi-telcel.smapps.mx/users/1.0.0/consumption/v2/details?user=${TELCEL_PHONE}&profile=${PROFILE}&region=${REGION}&typeRequest=getModule&account=${ACCOUNT}" \
  "${MTL_AUTH_HEADERS[@]}" -H "App-Version: 0.15" > "$ARTIFACTS_DIR/.status_postpago" &

curl -s -o "$ARTIFACTS_DIR/prepago_raw.json" -w "%{http_code}" \
  -X GET "https://mi-telcel.smapps.mx/packages/1.0.0/v2/active/list?user=${TELCEL_PHONE}&profile=${PROFILE}&region=${REGION}&isSuspended=${IS_SUSPENDED}" \
  "${MTL_AUTH_HEADERS[@]}" -H "App-Version: 0.14" > "$ARTIFACTS_DIR/.status_prepago" &

curl -s -o "$ARTIFACTS_DIR/factura_raw.json" -w "%{http_code}" \
  -X GET "$BILLING_URL" \
  "${MTL_AUTH_HEADERS[@]}" -H "App-Version: 0.14" -H "account: $ACCOUNT" > "$ARTIFACTS_DIR/.status_factura" &

wait

{
  echo "Endpoint Home Flow (B2F) HTTP Status: $(<"$ARTIFACTS_DIR/.status_home")"
  echo "Endpoint Consumo Details HTTP Status: $(<"$ARTIFACTS_DIR/.status_postpago")"
  echo "Endpoint Paquetes Activos HTTP Status: $(<"$ARTIFACTS_DIR/.status_prepago")"
  echo "Endpoint Factura/MiPlan HTTP Status: $(<"$ARTIFACTS_DIR/.status_factura")"
} | tee -a "$REPORT_FILE"

# 8. Extraer resumen de consumo (Plan + Promo + Vigencia) y esquema JSON sin exponer datos sensibles
jq -r '
  [.. | objects | select(.id? | type == "string" and test("^tabs-plans-v2-plan-name-[0-9]+-[0-9]+-[0-9]+$")) | .id | sub("tabs-plans-v2-plan-name-"; "")] as $sfx
  | [.. | objects | select(.id? and .config?) | {key: .id, value: .config}] | from_entries as $byId
  | "Plan: \($byId["text-plan-name"].value // "N/A") | Fecha de corte: \($byId["plan-details-row-template-col-2-0-0"].value // "N/A") | Vigencia: \(([$byId["tabs-plans-v2-limited-cutoff-message-0-0-0"].segments[]?.text] | join("")) // "N/A")",
    ($sfx[] | "  - Bucket [\(. )]: \($byId["tabs-plans-v2-plan-name-\(.)"].value) -> Total: \($byId["tabs-plans-v2-total-data-value-\(.)"].value) \($byId["tabs-plans-v2-total-data-unit-\(.)"].value) | Usados: \($byId["tabs-plans-v2-used-data-value-\(.)"].value) \($byId["tabs-plans-v2-used-data-unit-\(.)"].value) | Disponibles: \($byId["tabs-plans-v2-available-data-value-\(.)"].value) \($byId["tabs-plans-v2-available-data-unit-\(.)"].value)")
' "$ARTIFACTS_DIR/home_flow_raw.json" 2>/dev/null | tee -a "$REPORT_FILE" || true

jq -s '
  def schema: [paths(scalars) as $p | { path: ($p | map(tostring) | join(".")), type: (getpath($p) | type) }];
  {
    validate: (.[0] | schema),
    home_usage_blocks: [.[1] | .. | objects | select(.id? | type == "string" and test("^(last-update-text|text-plan-name|plan-details-name|plan-details-row-template-col-2-0-0|tabs-plans-v2-(tabs-0|plan-name|total-data-value|total-data-unit|used-data-value|used-data-unit|available-data-value|available-data-unit|limited-cutoff-message|usage-chart)-[0-9]+-[0-9]+-[0-9]+)$")) | { id: .id, type: .type, configKeys: (.config | keys) }],
    consumption_details: (.[2] | schema),
    active_packages: (.[3] | schema),
    billing_or_plan: (.[4] | schema)
  }
' \
  "$ARTIFACTS_DIR/validate_raw.json" \
  "$ARTIFACTS_DIR/home_flow_raw.json" \
  "$ARTIFACTS_DIR/postpago_raw.json" \
  "$ARTIFACTS_DIR/prepago_raw.json" \
  "$ARTIFACTS_DIR/factura_raw.json" > "$ARTIFACTS_DIR/schema_summary.json" 2>/dev/null || echo "{}" > "$ARTIFACTS_DIR/schema_summary.json"
echo "✅ Esquema de llaves extraído en artifacts/schema_summary.json" | tee -a "$REPORT_FILE"

echo "Pruebas finalizadas. Revisa artifacts/probe_report.txt"
