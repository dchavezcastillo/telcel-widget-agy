---
name: telcel-api-probe
description: Autentica contra Mi Telcel vía WebLogin SSO (wbl.telcel-id.com:8443), intercambia tokens JWT (mi-telcel.smapps.mx), prueba los endpoints REST de perfil, Home (Wave B2F con Plan Base + Datos Promocionales + Fecha de Corte), detalle de consumo, paquetes activos y facturación/plan, revoca la sesión SSO de forma segura y analiza el esquema JSON resultante. Úsala cuando el usuario pida probar las llamadas API de Telcel o mapear el JSON para el widget.
---

# Protocolo de Ejecución: Telcel API Probe

Si el problema es una conexión fallida y no necesitas autenticar una cuenta, usa
`zsh .agents/skills/telcel-api-probe/scripts/probe_telcel.sh --network-only`.
Este modo no lee `.env` ni cookies y solo comprueba transporte con solicitudes
OPTIONS públicas; la ruta oficial de revocación se comprueba con POST y token
vacío, sin token de cuenta. Revisa únicamente `artifacts/probe_report.txt` y
`artifacts/schema_summary.json`. Un HTTP 401/404/405 confirma conectividad; un
`curl_exit` distinto de cero identifica un fallo anterior a una respuesta HTTP.
El informe incluye únicamente nombres de campos JSON y códigos OAuth de una
lista permitida, sin cuerpos de respuesta ni mensajes que puedan contener tokens.
Como este modo envía un token vacío, puede incluir el identificador de error
público y una descripción que cumpla el filtro de caracteres sin datos variables;
no uses esos campos para registrar respuestas de una cuenta autenticada.
Un HTTP 200 puede incluir un error del proveedor: comprueba su significado.
En el proxy oficial, `Session Not Found` identifica una sesión ya inexistente;
no equivale a `invalid_request`, `invalid_client` o `access_denied`.

Para localizar las rutas de cierre publicadas por el portal, usa
`zsh .agents/skills/telcel-api-probe/scripts/probe_telcel.sh --public-config`.
Solo descarga HTML/JavaScript público de `www.mitelcel.com`, sin autenticación.
Los fragmentos relevantes se resumen en los mismos dos artefactos permitidos;
no ejecutes el código descargado ni uses una ruta alternativa sin verificarla.

Para probar una cuenta y sus consumos:

Sigue estos pasos en orden estricto:

1. **Verificación de Entorno (Sin leer secretos):**
   Comprueba que existe el archivo `.env` en la raíz del proyecto y que las variables no tienen los valores por defecto (`5512345678`) ejecutando únicamente una validación booleana en consola (nunca hagas `cat .env`).

2. **Ejecución del Probe como Caja Negra:**
   Ejecuta el script de pruebas incluido en la skill:
   `zsh .agents/skills/telcel-api-probe/scripts/probe_telcel.sh`
   *(El script ejecuta el login SSO en `wbl.telcel-id.com:8443/login`, intercambia tokens `token:mit|token:b2f` en `mi-telcel.smapps.mx/security/1.0.0/v2/token`, valida el perfil en `/users/1.0.0/v2/info/validate`, consulta el Home Flow en `api.journeys.telcel.wavebybemobi.com/api/components/flow/home` —extrayendo tanto **Datos de mi plan (`0-0-0`)** como **Datos Promocionales (`0-1-0`)** y la **Fecha de corte (`plan-details-row-template-col-2-0-0`)**—, consulta consumo/paquetes/plan y revoca el token SSO al salir. El trap intenta `dev.smapps.mx:9000/sso/revoke` y, ante fallo de conexión o indisponibilidad, usa `https://www.mitelcel.com/oid-authorize-prod/revoke`, publicado por el portal. Ambas llamadas usan `token` y `token_type=revoke`; los logs solo incluyen estados HTTP/curl.)*

3. **Análisis de Resultados y Artefactos:**
   - Revisa el código de salida y el desglose de buckets (Plan + Promo + Vigencia) en `artifacts/probe_report.txt`.
   - Inspecciona la estructura de llaves generada en `artifacts/schema_summary.json` (y consulta `Telcel Widget API.md` para la referencia completa de bloques).
   - Si la prueba fue exitosa (`HTTP 200` y JSON válido), actualiza `src/MiTelcelWidget.js` (y el código Swift en `Research.md` si aplica) para sumar todas las bolsas `tabs-plans-v2-*-0-*-*` (Plan + Promo), el consumo total, los días restantes y la fecha de corte (`cutoffDate`).
