import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createContext, runInContext } from "node:vm";
import { readFileSync } from "node:fs";

// Invocado desde test_parser.mjs: reutiliza únicamente sus stubs visuales, sin red.
export async function testTelcelV2(fixtures) {
  const require = createRequire(import.meta.url);
  const source = readFileSync(new URL("../src/MiTelcelWidgetv2.js", import.meta.url), "utf8");
  const AsyncFunction = (async () => {}).constructor;
  // Mismo contexto asíncrono de Scriptable: admite y comprueba el await del arranque.
  const loadV2 = async () => {
    const module = { exports: {} };
    await new AsyncFunction("module", source)(module);
    return module.exports;
  };
  const v2 = await loadV2();
  const globals = ["FileManager", "Keychain", "Request", "fetch", "config", "Script", "Alert", "WebView", "Timer", "Notification", "args", "Data"];
  const originals = new Map(globals.map(k => [k, globalThis[k]]));
  const originalConfig = { ...v2.CONFIG };
  const originalWarn = console.warn;
  const originalPreview = ListWidget.prototype.presentSmall;
  const now = new Date("2026-11-25T18:00:00Z");
  const refreshMs = 3 * 3600000;
  const retryMs = 15 * 60000;
  const phone = "0000000000";
  const password = "fake password + &= ñ";
  const legacyRevokeURL = "https://dev.smapps.mx:9000/sso/revoke";
  const officialRevokeURL = "https://www.mitelcel.com/oid-authorize-prod/revoke";
  const currentPortalClientId = "31f419f6-5446-4e7e-a275-daf60f568698";
  const generalPortalClientId = "4cabd25c-f600-4d3a-a3dd-c0984422299e";
  const isRevoke = req => [legacyRevokeURL, officialRevokeURL].includes(req.url);
  let files, keys, calls, warnings, failure, storageFailure, started, loginGate, exchangeGate, revokeGate, onRevoke, usagePayload, requestClock, ssoToken, portalClientId;
  const jwt = claims => [Buffer.from('{"alg":"RS256","typ":"JWT"}').toString("base64url"),
    Buffer.from(JSON.stringify(claims)).toString("base64url"), "c2ltdWxhdGVk"].join(".");
  const path = name => `/mock/${name}`;
  const state = () => JSON.parse(files.get(path(v2.CONFIG.stateFileName)));
  const reset = (configured = true) => {
    files = new Map(); keys = new Map([["TELCEL_PHONE", phone], ["TELCEL_PASS", password]]);
    calls = []; warnings = []; failure = ""; storageFailure = false; started = null; loginGate = null;
    exchangeGate = null; revokeGate = null; onRevoke = null;
    requestClock = null;
    ssoToken = "fake_sso";
    portalClientId = currentPortalClientId;
    usagePayload = fixtures[0];
    globalThis.args = {};
    v2.CONFIG.authMethod = "oidc";
    v2.saveState({ version: 2, configured, paused: false, nextAllowedAt: 0 });
  };
  const respond = req => {
    calls.push(req);
    requestClock?.(req);
    if (req.url.endsWith("/login") && req.url.includes("www.mitelcel.com")) {
      if (failure === "publicConfigUnavailable") throw new Error("offline public config");
      return { text: '<script src="./assets/index-test.js" type="module"></script>' };
    }
    if (req.url.endsWith("/assets/index-test.js")) {
      return { text: `const c={"MTL_AUTHORIZATION_BASIC": "Basic cHVibGljOmZha2U=",OIDC_CLIENT_ID:"${generalPortalClientId}",OUT_OF_SESSION_OIDC_CLIENT_ID:xu("OUT_OF_SESSION_OIDC_CLIENT_ID","${portalClientId}")};` };
    }
    if (req.url.includes("/authorize?")) {
      if (failure === "login401") return { statusCode: 401, text: "secret body must never be logged" };
      if (failure === "login429") return { statusCode: 429, text: "locked" };
      if (failure === "login503") return { statusCode: 503, text: "offline" };
      if (failure === "timeout") throw new Error("unsafe request URL and credentials");
      if (failure === "emptyOIDC") return { text: "<html>bot protection</html>" };
      started?.();
      const state = new URL(req.url).searchParams.get("state");
      const callback = `https://mtl.smapps.mx:1333/sso/callback?code=fake_code&state=${state}`;
      if (failure === "oidcJsonCode") return { text: JSON.stringify({ code: "fake_code" }) };
      if (failure === "oidcJsonState") return { text: JSON.stringify({ code: "grant+%/=&", state }) };
      if (failure === "oidcJsonLocation") return { text: JSON.stringify({ redirectUri: callback }) };
      if (failure === "oidcEncodedLocation") return { text: JSON.stringify(encodeURIComponent(callback)) };
      if (failure === "oidcQueryBody") return { text: `code=fake_code&state=${state}` };
      if (failure === "oidcCustomHeader") return { statusCode: 302, location: "https://www.mitelcel.com/login", headers: { "X-OIDC-Redirect-Location": callback } };
      if (failure === "oidcBodyError") return { text: '{"error":"access_denied","error_description":"unsafe_phone_password_token"}' };
      if (failure === "oidcTemporary") return { text: '{"error":"temporarily_unavailable","error_description":"unsafe_provider_message"}' };
      if (failure === "oidcMissingState") return { statusCode: 302, location: "https://mtl.smapps.mx:1333/sso/callback?code=fake_code" };
      return { statusCode: 302, location: `https://mtl.smapps.mx:1333/sso/callback?code=fake_code&state=${failure === "wrongState" ? "other" : state}` };
    }
    if (req.url.endsWith("/oid-authorize-prod/token")) return { text: JSON.stringify({ access_token: ssoToken }) };
    if (req.url.includes("/v2/token?")) {
      if (failure === "exchange401") return { statusCode: 401, text: "expired public key" };
      if (failure === "exchange403") return { statusCode: 403, text: "forbidden" };
      if (failure === "emptyB2F") return { text: '{"tokenResponse":{"tokens":[]}}' };
      const token = failure === "cachedExchange" && !req.headers["Cache-Control"]?.includes("no-store") ? "expired_cached_b2f"
        : failure === "expiredJwtB2F" ? jwt({ exp: now.getTime() / 1000 - 60 })
        : failure === "home401Once" && calls.filter(r => r.url.includes("/v2/token?")).length > 1 ? "fake_b2f_renewed" : "fake_b2f";
      return { text: JSON.stringify({ tokenResponse: { tokens: [{ id: "token:b2f", access_token: token }] } }) };
    }
    if (req.url.includes("/flow/home?")) {
      if (req.headers.Authorization === "Bearer expired_cached_b2f") return { statusCode: 401, text: "expired token" };
      if (failure === "expiredJwtB2F") return { statusCode: 401, text: "unauthorized" };
      if (failure === "home401Detailed") return { statusCode: 401, text: "unsafe_account_response", headers: {
        "WWW-Authenticate": 'Bearer error="invalid_token", error_description="unsafe_phone_and_token"'
      } };
      if (["home401", "expiredB2FAndRevoke503"].includes(failure)) return { statusCode: 401, text: "unauthorized" };
      if (failure === "home401Once" && calls.filter(r => r.url.includes("/flow/home?")).length === 1) {
        return { statusCode: 401, text: "unauthorized" };
      }
      if (["home503", "homeAndRevoke503"].includes(failure)) return { statusCode: 503, text: "offline" };
      if (failure === "homeInvalid") return { text: "{}" };
      if (failure === "highUsage") return { text: JSON.stringify({ blocks: { children: [
        { id: "tabs-plans-v2-plan-name-0-0-0", config: { value: "Plan de prueba" } },
        { id: "tabs-plans-v2-total-data-value-0-0-0", config: { value: 10000 } },
        { id: "tabs-plans-v2-used-data-value-0-0-0", config: { value: 8000 } },
        { id: "tabs-plans-v2-available-data-value-0-0-0", config: { value: 2000 } },
        { id: "tabs-plans-v2-limited-cutoff-message-0-0-0", config: { segments: [{ text: "Faltan 7 días" }] } }
      ] } }) };
      return { text: JSON.stringify(usagePayload) };
    }
    if (isRevoke(req)) {
      onRevoke?.();
      if (req.url === legacyRevokeURL && ["legacyRevokeNetwork", "officialRevokeHTML", "officialRevokeRedirect", "officialRevokeRejectJSON", "officialRevokeUnknownJSON", "officialRevokeSuccessJSON", "officialRevoke401", "officialSessionNotFound", "officialOldSessionNotFound"].includes(failure)) {
        const error = new Error("unsafe URL and token"); error.code = "ECONNREFUSED"; throw error;
      }
      if (req.url === officialRevokeURL) {
        if (failure === "officialSessionNotFound" || (failure === "officialOldSessionNotFound"
          && req.body !== `token=${encodeURIComponent(ssoToken)}&token_type=revoke`)) {
          return { text: JSON.stringify({ error: "provider_specific_error", error_description: "Session Not Found" }), headers: { "Content-Type": "application/json" } };
        }
        if (failure === "officialRevokeHTML") return { text: "<!DOCTYPE html><html>login</html>", headers: { "Content-Type": "text/html" } };
        if (failure === "officialRevokeRedirect") return { statusCode: 302, location: "https://other.example/login" };
        if (failure === "officialRevokeRejectJSON") return { text: '{"error":"access_denied"}' };
        if (failure === "officialRevokeUnknownJSON") return { text: '{"error":"unknown_provider_result","error_description":"unsafe_account_message"}' };
        if (failure === "officialRevokeSuccessJSON") return { text: '{"error":"Success","error_description":"Token revoked successfully"}' };
        if (failure === "officialRevoke401") return { statusCode: 401, text: "unauthorized" };
      }
      if (["revoke", "homeAndRevoke503", "expiredB2FAndRevoke503"].includes(failure)) return { statusCode: 503, text: "offline" };
      if (failure === "revokeTimeout") throw new Error("unsafe revoke token and URL");
      if (failure === "revokeTLS") throw new Error(`Error Domain=NSURLErrorDomain Code=-1202 URL=unsafe_secret_${password}`);
      if (failure === "revokeNativeTimeout") throw new Error(`NSURLErrorDomain error -1001 unsafe_secret_${password}`);
      if (failure === "revoke401") return { statusCode: 401, text: "unauthorized" };
      if (failure === "revoke403") return { statusCode: 403, text: "forbidden" };
      return { text: "ok" };
    }
    if (req.url === "https://wbl.telcel-id.com:8443/login") {
      return failure === "webloginEmpty" ? { text: "" } : { statusCode: 302, location: "https://wbl.telcel-id.com:8443/Auth?mock=1" };
    }
    if (req.url === "https://wbl.telcel-id.com:8443/Auth?mock=1") return { text: '{"token":"fake_sso"}' };
    throw new Error(`Unexpected mock route: ${req.url}`);
  };
  class MockRequest {
    constructor(url) { this.url = url; }
    async loadString() {
      const r = respond(this);
      if (this.url.includes("/authorize?") && loginGate) await loginGate;
      if (this.url.includes("/v2/token?") && exchangeGate) await exchangeGate;
      if (isRevoke(this) && revokeGate) await revokeGate;
      this.response = { statusCode: r.statusCode || 200, headers: r.headers || {}, url: this.url };
      if (r.location) {
        const next = this.onRedirect(new MockRequest(r.location));
        if (next) {
          const result = respond(next);
          this.response.statusCode = result.statusCode || 200;
          return result.text;
        }
      }
      return r.text || "";
    }
  }
  try {
    globalThis.FileManager = { local: () => ({
      documentsDirectory: () => "/mock", joinPath: (a, b) => `${a}/${b}`,
      fileExists: p => files.has(p), readString: p => files.get(p),
      remove: p => files.delete(p),
      writeString: (p, text) => { if (storageFailure) throw new Error("disk full"); files.set(p, text); }
    }) };
    globalThis.Keychain = { contains: k => keys.has(k), get: k => keys.get(k), set: (k, v) => keys.set(k, v), remove: k => keys.delete(k) };
    globalThis.Request = MockRequest;
    // Ninguna ruta puede escapar a la simulación por el transporte alternativo.
    globalThis.fetch = async () => { throw new Error("Unexpected real transport"); };
    console.warn = value => warnings.push(value);
    reset();

    // Parser original conservado, incluyendo Plan+Promo, web duplicado y cambios de plan.
    const original = require("../src/MiTelcelWidget.js");
    for (const fixture of fixtures) {
      const expected = original.parseTelcelResponse(fixture);
      const parsed = v2.parseTelcelResponse(fixture, now);
      for (const key of ["consumedMB", "totalMB", "availableMB", "daysLeft", "buckets", "promo"]) {
        assert.deepEqual(parsed[key], expected[key]);
      }
    }
    assert.equal(v2.extractMtlBasic("MTL_AUTHORIZATION_BASIC='abc='"), "abc=");
    assert.equal(v2.extractMtlBasic('MTL_AUTHORIZATION_BASIC:"Basic abc="'), "abc=");
    assert.equal(v2.extractOidcClientId(`OIDC_CLIENT_ID:"${currentPortalClientId}"`), currentPortalClientId);
    assert.equal(v2.extractOidcClientId(`"OIDC_CLIENT_ID" = '${currentPortalClientId}'`), currentPortalClientId);
    assert.equal(v2.extractOidcClientId('OIDC_CLIENT_ID:"https://untrusted.example"'), null);
    assert.equal(v2.extractOidcClientId('MOBILE_FIRST_OIDC_CLIENT_ID:"11111111-1111-1111-1111-111111111111"'), null);
    assert.equal(v2.extractPasswordOidcClientId(`OUT_OF_SESSION_OIDC_CLIENT_ID:xu("OUT_OF_SESSION_OIDC_CLIENT_ID","${currentPortalClientId}")`), currentPortalClientId);
    assert.equal(v2.extractPasswordOidcClientId(`"OUT_OF_SESSION_OIDC_CLIENT_ID":"${currentPortalClientId}"`), currentPortalClientId);
    assert.equal(v2.extractPasswordOidcClientId(`OIDC_CLIENT_ID:"${generalPortalClientId}"`), null);
    assert.equal(v2.resolveAsset("./assets/index.js", "https://www.mitelcel.com/login"), "https://www.mitelcel.com/assets/index.js");
    assert.equal(v2.resolveAsset("//evil.test/index.js", "https://www.mitelcel.com/login"), null);

    // Formatos que admite el portal, sin seguir el callback ni debilitar state
    // de las redirecciones. El code JSON sin state solo procede del authorize TLS.
    const oidcReply = (text, extra = {}) => ({ status: 200, text, headers: {},
      url: "https://www.mitelcel.com/oid-authorize-prod/authorize?state=expected", ...extra });
    const callback = "https://mtl.smapps.mx:1333/sso/callback?code=grant%2B%25%2F%3D%26&state=expected";
    for (const text of [JSON.stringify({ code: "grant+%/=&" }), JSON.stringify({ code: "grant+%/=&", state: "expected" }),
      JSON.stringify({ location: callback }), JSON.stringify({ redirect_uri: callback }), JSON.stringify({ redirectUri: callback }),
      JSON.stringify(encodeURIComponent(callback)), callback, callback + "#", "code=grant%2B%25%2F%3D%26&state=expected"]) {
      assert.equal(v2.parseOidcAuthorizationResponse(oidcReply(text), "expected"), "grant+%/=&");
    }
    for (const value of [callback, encodeURIComponent(callback), JSON.stringify({ code: "grant+%/=&", state: "expected" }), JSON.stringify({ location: callback })]) {
      assert.equal(v2.parseOidcAuthorizationResponse(oidcReply("", { headers: { "X-OIDC-Redirect-Location": value } }), "expected"), "grant+%/=&");
    }
    for (const [response, reason] of [
      [oidcReply('{"code":"grant","state":"wrong"}'), "state_mismatch"],
      [oidcReply("", { headers: { location: callback.replace("state=expected", "state=wrong") } }), "state_mismatch"],
      [oidcReply("", { headers: { location: "https://mtl.smapps.mx:1333/sso/callback?code=grant" } }), "missing_state"],
      [oidcReply("", { headers: { "x-oidc-redirect-location": '{"code":"grant"}' } }), "missing_state"],
      [oidcReply('{"code":"grant"}', { url: "https://other.example/authorize" }), "unexpected_callback"],
      [oidcReply('{"code":"grant","state":"expected"}', { url: "https://other.example/authorize" }), "unexpected_callback"],
      [oidcReply('{"code":"200.0"}'), "json_without_code"],
      [oidcReply('{"code":"grant","error":"access_denied"}'), "oauth_access_denied"],
      [oidcReply("code=grant&state=expected&state=wrong"), "malformed_response"],
      [oidcReply("<!doctype html><html>challenge unsafe_secret</html>"), "portal_challenge"],
      [oidcReply(""), "empty_response"]
    ]) assert.throws(() => v2.parseOidcAuthorizationResponse(response, "expected"),
      e => e.code === "redirect" && e.reason === reason && !e.message.includes("unsafe_"));

    // exp solo se usa como metadato del token local, con margen de cinco minutos.
    const expiration = now.getTime() / 1000 + 60;
    assert.equal(v2.tokenExpiresAt(jwt({ exp: expiration })), expiration * 1000);
    for (const bad of ["opaque_token", "a.b.c", jwt({}), jwt({ exp: "12" }), jwt({ exp: -1 }),
      jwt({ exp: 1e100 }), jwt({ exp: expiration, iat: expiration + 1 })]) assert.equal(v2.tokenExpiresAt(bad), null);
    const expiresSoon = jwt({ exp: expiration });
    assert.equal(v2.canRenewExpiredSSO(expiresSoon, { lastLoginAttemptAt: now.getTime() }, new Date(now.getTime() + retryMs)), false);
    assert.equal(v2.canRenewExpiredSSO(expiresSoon, { lastLoginAttemptAt: now.getTime() }, new Date(now.getTime() + 30 * 60000)), true);
    assert.equal(v2.canRenewExpiredSSO(expiresSoon, {}, new Date(now.getTime() + 6 * 60000 - 1)), false);
    assert.equal(v2.canRenewExpiredSSO(expiresSoon, {}, new Date(now.getTime() + 6 * 60000)), true);
    // Transporte Scriptable: no depender de atob ni Buffer en el dispositivo.
    const savedData = globalThis.Data;
    globalThis.Data = { fromBase64String: text => ({ toRawString: encoding => {
      assert.equal(encoding, "UTF-8"); return Buffer.from(text, "base64").toString("utf8");
    } }) };
    assert.equal(v2.tokenExpiresAt(expiresSoon), expiration * 1000);
    if (savedData === undefined) delete globalThis.Data; else globalThis.Data = savedData;

    // La respuesta pública real es JSON con error_description=Session Not Found.
    // Solo el proxy oficial y HTTP 200 confirman que esa sesión ya está inactiva.
    const revokeResponse = (body, status = 200, contentType = "application/json") => ({
      status, text: typeof body === "string" ? body : JSON.stringify(body), headers: { "Content-Type": contentType }
    });
    const missingSession = { error: "provider_specific_error", error_description: "Session Not Found" };
    assert.equal(v2.validateRevokeResponse(revokeResponse(missingSession), true), "already_inactive");
    assert.equal(v2.validateRevokeResponse(revokeResponse({ ...missingSession, error_description: " session not found. " }), true), "already_inactive");
    for (const inactiveCode of ["invalid_token", "expired_token", "token_expired", "token_revoked", "invalid_access_token", "session_not_found", "SessionNotFound"]) {
      assert.equal(v2.validateRevokeResponse(revokeResponse({ error: inactiveCode }), true), "already_inactive");
    }
    assert.equal(v2.validateRevokeResponse(revokeResponse('\uFEFF' + JSON.stringify(missingSession)), true), "already_inactive");
    assert.equal(v2.validateRevokeResponse(revokeResponse(missingSession, 200, "text/html"), true), "already_inactive");
    assert.equal(v2.validateRevokeResponse(revokeResponse("", 204), true), "revoked");
    assert.equal(v2.validateRevokeResponse(revokeResponse("ok", 200, "text/plain"), true), "revoked");
    assert.equal(v2.validateRevokeResponse(revokeResponse({ success: true }), true), "revoked");
    // Casos de confirmación positivos, simulados: la propiedad `error` puede
    // contener un estado benigno. Ningún rechazo ni texto negativo lo anula.
    for (const acknowledgement of [
      { error: "Success", error_description: "Token revoked successfully" },
      { error: "0", error_description: "Success" },
      { error: "0", error_description: "No error" },
      { error: { code: "0", description: "Session was revoked." } },
      { error: "opaque_provider_status", error_description: "Session has been successfully revoked" },
      { code: "200.0", message: "Success" },
      { revoked: true }, { status: "success" }, {},
      { error: null, error_description: null }
    ]) assert.equal(v2.validateRevokeResponse(revokeResponse(acknowledgement), true), "revoked");
    for (const contradiction of [
      { error: "access_denied", error_description: "Token revoked successfully" },
      { error: "invalid_client", success: true },
      { error: "opaque_provider_error", success: true },
      { error: "Success", success: false, error_description: "Token revoked successfully" },
      { revoked: false, message: "Token revoked successfully" },
      { status: "failed", message: "Success" },
      { error: "0", error_description: "Token was not revoked" },
      { error: "0", error_description: "Session closure was not successful" },
      { error: "0", error_description: "No se pudo cerrar la sesión" },
      { error: "0", error_description: "No error: token was not revoked" },
      { error: "server_error", error_description: "Token revoked successfully" },
      { error: "server_error", error_description: "Session Not Found" },
      { error: { opaque_failure: "unsafe_secret" }, status: "success" },
      { status: false, success: true },
      { status: 400, message: "Success" },
      { code: "500.3", message: "Token revoked successfully" },
      { code: 200 },
      { code: 0 }, { error: 0 },
      { error: 200, error_description: "unknown result" },
      { status: 200, message: "Error revoking token" },
      { arbitrary_field: "unsafe_secret" }
    ]) assert.throws(() => v2.validateRevokeResponse(revokeResponse(contradiction), true), e => e.code === "revocation");
    assert.throws(() => v2.validateRevokeResponse(revokeResponse({ error: "Success", error_description: "Token revoked successfully" }), false), e => e.code === "revocation");
    for (const ack of [true, null, '"ok"']) assert.equal(v2.validateRevokeResponse(revokeResponse(ack), true), "revoked");
    assert.throws(() => v2.validateRevokeResponse(revokeResponse(missingSession), false), e => e.code === "revocation");
    assert.throws(() => v2.validateRevokeResponse(revokeResponse(missingSession, 401), true), e => e.status === 401);
    for (const refusal of ["invalid_request", "invalid_client", "invalid_grant", "access_denied", "unauthorized", "missing_token", "unsupported_token_type"]) {
      assert.throws(() => v2.validateRevokeResponse(revokeResponse({ ...missingSession, error: refusal }), true),
        e => e.code === "revocation" && e.providerCode === refusal && e.status === 200);
    }
    assert.throws(() => v2.validateRevokeResponse(revokeResponse({ ...missingSession, error: "AccessDenied" }), true),
      e => e.providerCode === "access_denied");
    const sensitiveBody = { error: "unsafe_echoed_token", error_description: "unsafe_phone_and_token_must_never_be_copied" };
    assert.throws(() => v2.validateRevokeResponse(revokeResponse(sensitiveBody), true),
      e => e.code === "revocation" && e.providerCode === "unrecognized_json" && !e.message.includes("unsafe_")
        && e.revokeSummary.error === "other_string" && e.revokeSummary.message === "other" && !JSON.stringify(e.revokeSummary).includes("unsafe_"));
    assert.deepEqual(v2.safeRevokeSummary({ kind: "object", error: "unsafe_secret", message: "unsafe_token", fields: ["error", "unsafe_phone"] }),
      { kind: "object", fields: ["error"] });
    for (const unexpected of ["{invalid", "[]", "false", '{"success":false}', '<!doctype html><html>login</html>']) {
      assert.throws(() => v2.validateRevokeResponse(revokeResponse(unexpected), true), e => e.code === "revocation" && e.status === 200);
    }

    // El error de la captura era genérico: distinguir qué campo falló sin contactar Telcel.
    for (const [creds, code] of [
      [{ phone: "", password }, "phone"],
      [{ phone: "00000", password }, "phone"],
      [{ phone, password: "" }, "password"],
      [{ phone, password: "   " }, "password"]
    ]) {
      reset();
      const before = files.get(path(v2.CONFIG.stateFileName));
      await assert.rejects(() => v2.fetchTelcelData(creds, { now }), e => e.code === code && !e.message.includes(password));
      assert.equal(calls.length, 0);
      assert.equal(files.get(path(v2.CONFIG.stateFileName)), before);
    }
    reset();
    started = () => {
      assert.equal(state().paused, false);
      assert.equal(state().retryPending, true); // Intervalo persistido antes de enviar contraseña.
      assert.equal(state().nextAllowedAt, state().lastAttemptAt + retryMs);
    };
    const data = await v2.fetchTelcelData(undefined, { now });
    assert.equal(data.totalMB, 15001);
    assert.equal(state().paused, false);
    assert.equal(state().retryPending, false);
    assert.equal(v2.CONFIG.refreshMinutes, 180);
    assert.equal(state().nextAllowedAt, now.getTime() + refreshMs);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, 1);
    assert.equal(calls.find(r => r.url.includes("/authorize?")).headers.PASSWORD, password);
    assert.equal(calls.some(r => r.url.includes("wbl.telcel-id")), false);
    assert.equal(calls.some(r => r.url.startsWith("https://mtl.smapps.mx")), false);
    assert.equal(calls.find(r => r.url.endsWith("/sso/revoke")).body, "token=fake_sso&token_type=revoke");
    assert.equal(new URL(calls.find(r => r.url.includes("/authorize?")).url).searchParams.get("client_id"), currentPortalClientId);
    assert.equal(new URLSearchParams(calls.find(r => r.url.endsWith("/oid-authorize-prod/token")).body).get("client_id"), currentPortalClientId);
    const homeHeaders = calls.find(r => r.url.includes("/flow/home?")).headers;
    assert.equal(homeHeaders["x-wave-sdk-type"], "web");
    assert.equal(homeHeaders["x-wave-sdk-version"], "1.1.0");
    assert.equal(homeHeaders["x-wave-app-version"], "1.1.0");
    assert.equal(homeHeaders["x-wave-app-version-code"], "110");
    assert.equal(homeHeaders["x-wave-mobile-services"], "unknown");
    assert.match(homeHeaders["X-Wave-Session-Id"], /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
    assert(calls.every(r => r.headers["Cache-Control"] === "no-cache, no-store" && r.headers.Pragma === "no-cache"));
    for (const text of files.values()) {
      for (const secret of [phone, password, "fake_sso", "fake_b2f", "fake_code"]) assert(!text.includes(secret));
    }
    const count = calls.length;
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.code === "wait");
    assert.equal(calls.length, count);
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs - 1) }), e => e.code === "wait");
    assert.equal(calls.length, count);
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);

    for (const scenario of ["oidcJsonCode", "oidcJsonState", "oidcJsonLocation", "oidcEncodedLocation", "oidcQueryBody", "oidcCustomHeader"]) {
      reset(); failure = scenario;
      await v2.fetchTelcelData(undefined, { now });
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(calls.filter(r => r.url.endsWith("/oid-authorize-prod/token")).length, 1);
      assert.equal(calls.some(r => r.url.startsWith("https://mtl.smapps.mx")), false);
      const exchange = calls.find(r => r.url.endsWith("/oid-authorize-prod/token"));
      assert.equal(new URLSearchParams(exchange.body).get("code"), scenario === "oidcJsonState" ? "grant+%/=&" : "fake_code");
      assert.equal(state().paused, false);
      assert.equal(isRevoke(calls.at(-1)), true);
    }
    for (const [scenario, reason] of [["oidcBodyError", "oauth_access_denied"], ["oidcMissingState", "missing_state"]]) {
      reset(); failure = scenario;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.reason === reason);
      assert.equal(calls.some(r => r.url.endsWith("/oid-authorize-prod/token")), false);
      assert.equal(state().paused, true);
      assert(state().lastUsageError.status > 0);
      for (const saved of files.values()) assert(!saved.includes("unsafe_"));
    }
    reset(); failure = "oidcTemporary";
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.reason === "oauth_temporarily_unavailable");
    assert.equal(state().paused, false);
    assert.equal(state().nextAllowedAt, now.getTime() + retryMs);
    failure = "";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    assert.equal(state().retryPending, false);

    for (const [scenario, reason] of [["home401Detailed", "invalid_token"], ["expiredJwtB2F", "expired_token"]]) {
      reset(); failure = scenario;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.status === 401 && e.reason === reason && !e.message.includes("unsafe_"));
      assert.equal(state().lastUsageError.reason, reason);
      assert.equal(state().paused, false);
      for (const saved of files.values()) assert(!saved.includes("unsafe_"));
    }

    // La caché de 2.4.5 solo guardaba Basic. Redescubrir el cliente público,
    // usarlo en authorize Y token y no confundir una rotación con contraseña mala.
    reset();
    files.set(path(v2.CONFIG.basicCacheFileName), JSON.stringify({ value: "b2xkX2Jhc2lj", savedAt: now.getTime() }));
    portalClientId = "11111111-2222-3333-4444-555555555555";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(new URL(calls.find(r => r.url.includes("/authorize?")).url).searchParams.get("client_id"), portalClientId);
    assert.equal(new URLSearchParams(calls.find(r => r.url.endsWith("/oid-authorize-prod/token")).body).get("client_id"), portalClientId);
    assert.equal(JSON.parse(files.get(path(v2.CONFIG.basicCacheFileName))).oidcClientId, portalClientId);
    const publicCalls = calls.filter(r => r.url.includes("/assets/")).length;
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) });
    assert.equal(calls.filter(r => r.url.includes("/assets/")).length, publicCalls);
    portalClientId = "66666666-7777-8888-9999-aaaaaaaaaaaa";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 24 * 3600000) });
    assert.equal(new URL(calls.filter(r => r.url.includes("/authorize?")).at(-1).url).searchParams.get("client_id"), portalClientId);
    assert.equal(calls.filter(r => r.url.includes("/assets/")).length, publicCalls + 1);

    reset();
    files.set(path(v2.CONFIG.basicCacheFileName), JSON.stringify({ version: 2, value: "cHVibGljOmZha2U=", oidcClientId: generalPortalClientId, savedAt: now.getTime() }));
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(new URL(calls.find(r => r.url.includes("/authorize?")).url).searchParams.get("client_id"), currentPortalClientId);
    assert.equal(JSON.parse(files.get(path(v2.CONFIG.basicCacheFileName))).version, 3);

    reset(); failure = "cachedExchange";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(state().lastSuccessAt, now.getTime());
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 1);

    reset(); failure = "publicConfigUnavailable";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(new URL(calls.find(r => r.url.includes("/authorize?")).url).searchParams.get("client_id"), currentPortalClientId);
    assert.equal(state().paused, false);

    // Un Home 401 persistente invalida también el cliente público guardado;
    // el próximo intento descubre la rotación antes de abrir una sola sesión.
    reset(); failure = "home401";
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.status === 401);
    assert.equal(files.has(path(v2.CONFIG.basicCacheFileName)), false);
    portalClientId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    failure = "";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    assert.equal(new URL(calls.filter(r => r.url.includes("/authorize?")).at(-1).url).searchParams.get("client_id"), portalClientId);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);

    // Reservar tiempo para revocar si las etapas anteriores agotan el presupuesto.
    reset();
    const originalDateNow = Date.now;
    let wallClock = originalDateNow();
    Date.now = () => wallClock;
    requestClock = req => {
      if (req.url.includes("/authorize?")) wallClock += 7000;
      if (req.url.endsWith("/oid-authorize-prod/token")) wallClock += 7000;
      if (req.url.includes("/v2/token?")) wallClock += 2000;
    };
    try {
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.code === "network");
      assert.equal(calls.some(r => r.url.includes("/flow/home?")), false);
      assert.equal(calls.find(r => r.url.includes("/v2/token?")).timeoutInterval, 2);
      assert.equal(isRevoke(calls.at(-1)), true);
      assert.equal(calls.at(-1).timeoutInterval, 2);
      assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
      assert.equal(state().paused, false);
    } finally { Date.now = originalDateNow; requestClock = null; }

    // Un Home 401 renueva B2F dentro de la misma sesión, sin reenviar contraseña.
    reset(); failure = "home401Once";
    const renewedUsage = await v2.fetchTelcelData(undefined, { now });
    assert.equal(renewedUsage.fromCache, false);
    assert.equal(state().paused, false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 2);
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 2);
    assert.deepEqual(calls.filter(r => r.url.includes("/flow/home?")).map(r => r.headers.Authorization), ["Bearer fake_b2f", "Bearer fake_b2f_renewed"]);
    assert.equal(new Set(calls.filter(r => r.url.includes("/flow/home?")).map(r => r.headers["X-Wave-Session-Id"])).size, 1);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(isRevoke(calls.at(-1)), true);

    for (const scenario of ["login401", "login429", "emptyOIDC", "wrongState", "exchange403"]) {
      reset(); failure = scenario;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e instanceof v2.TelcelError);
      assert.equal(state().paused, true, scenario);
      const count = calls.length;
      // Ni la ejecución manual ni el paso de varias horas reactivan automáticamente el acceso.
      await assert.rejects(() => v2.fetchTelcelData(undefined, { manual: true, now }), e => e.code === "wait");
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 86400000) }), e => e.code === "paused");
      assert.equal(calls.length, count);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, scenario === "exchange403" ? 1 : 0);
      if (scenario === "exchange403") assert(!files.has(path(v2.CONFIG.basicCacheFileName)));
      if (scenario === "emptyOIDC") assert(!state().message.includes("401"));
      assert(!state().message.includes(password));
      assert(!state().message.includes("unsafe request"));
      failure = "";
      await v2.validateTelcelCredentials(phone, password, { now: new Date(now.getTime() + 31 * 60000) });
      assert.equal(state().paused, false);
    }

    for (const scenario of ["timeout", "login503", "home503", "home401", "homeInvalid", "homeAndRevoke503", "exchange401", "emptyB2F"]) {
      reset(); failure = scenario;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }));
      assert.equal(state().paused, false); // Errores temporales no obligan a reingresar credenciales.
      assert.equal(state().retryPending, true);
      assert.equal(state().nextAllowedAt, now.getTime() + retryMs);
      assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, ["timeout", "login503"].includes(scenario) ? 0 : 1);
      if (scenario === "home401") {
        assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
        assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 2);
        assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 2);
        assert.equal(state().lastUsageError.reason, "same_token");
      }
      if (["exchange401", "emptyB2F"].includes(scenario)) assert(!files.has(path(v2.CONFIG.basicCacheFileName)));
      const beforeRetry = calls.length;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs - 1) }), e => e.code === "wait");
      assert.equal(calls.length, beforeRetry);
      failure = "";
      await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
      assert.equal(state().paused, false);
      assert.equal(state().retryPending, false);
    }
    // Una interrupción de iOS deja reservado el plazo, nunca una pausa permanente.
    // Suspender el transporte permite cargar otra ejecución usando el mismo estado.
    reset();
    let finishInterrupted;
    loginGate = new Promise(resolve => { finishInterrupted = resolve; });
    let signalStarted;
    const didStart = new Promise(resolve => { signalStarted = resolve; });
    started = signalStarted;
    const interruptedAttempt = v2.fetchTelcelData(undefined, { now }).catch(err => err);
    await didStart;
    const afterInterruption = await loadV2();
    const attemptsAfterInterruption = calls.length;
    await assert.rejects(() => afterInterruption.fetchTelcelData(undefined,
      { now: new Date(now.getTime() + retryMs - 1) }), e => e.code === "wait");
    assert.equal(calls.length, attemptsAfterInterruption);
    loginGate = null; started = null;
    await afterInterruption.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert.equal(state().paused, false);
    assert.equal(state().retryPending, false);
    const stateAfterRecovery = files.get(path(v2.CONFIG.stateFileName));
    finishInterrupted();
    assert.equal((await interruptedAttempt).code, "wait");
    assert.equal(files.get(path(v2.CONFIG.stateFileName)), stateAfterRecovery);
    assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 1);
    assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, 2);

    // Una respuesta B2F suspendida no recrea tokens ya eliminados por la
    // ejecución que recuperó y cerró la misma sesión.
    reset();
    let releaseExchange, signalExchange;
    exchangeGate = new Promise(resolve => { releaseExchange = resolve; });
    const exchanging = new Promise(resolve => { signalExchange = resolve; });
    requestClock = req => { if (req.url.includes("/v2/token?")) signalExchange(); };
    const interruptedExchange = v2.fetchTelcelData(undefined, { now }).catch(err => err);
    await exchanging;
    exchangeGate = null; requestClock = null;
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    const afterRecoveredExchange = files.get(path(v2.CONFIG.stateFileName));
    releaseExchange();
    assert.equal((await interruptedExchange).code, "wait");
    assert.equal(files.get(path(v2.CONFIG.stateFileName)), afterRecoveredExchange);
    assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    reset(); failure = "officialRevokeSuccessJSON";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(state().cleanupPending, false);
    assert.equal(state().paused, false);
    assert.equal(state().lastCleanupOutcome, "revoked");
    assert.equal(state().lastCleanupError, null);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
    assert.equal(state().nextAllowedAt, now.getTime() + refreshMs);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    // La recuperación de Basic tiene un solo reintento automático: si sigue
    // faltando B2F después de redescubrirla, hace falta revisar el servicio.
    for (const scenario of ["exchange401", "emptyB2F"]) {
      reset(); failure = scenario;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now }));
      assert.equal(state().paused, false);
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) }));
      assert.equal(state().paused, true);
      const requests = calls.length;
      await assert.rejects(() => v2.fetchTelcelData(undefined,
        { now: new Date(now.getTime() + 16 * 3600000) }), e => e.code === "paused");
      assert.equal(calls.length, requests);
      assert.equal(calls.filter(r => r.url.endsWith("/assets/index-test.js")).length, 2);
    }

    for (const scenario of ["revoke", "revokeTimeout"]) {
      reset(); failure = scenario;
      await v2.fetchTelcelData(undefined, { now });
      assert.equal(state().paused, false);
      assert.equal(state().retryPending, false); // El consumo sí se actualizó.
      assert.equal(state().cleanupPending, true);
      assert.equal(keys.get(v2.CONFIG.pendingSSOKey), "fake_sso");
      assert.equal(JSON.parse(keys.get(v2.CONFIG.pendingB2FKey)).token, "fake_b2f");
      assert.match(state().message, scenario === "revoke" ? /Cierre SSO:.*HTTP 503/ : /Cierre SSO:.*conexión/);
      assert.equal(state().lastSuccessAt, now.getTime());
      assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + retryMs);
      assert.equal(v2.loadCache(now).totalMB, 15001);
      const retryWidget = v2.createWidget(v2.loadCache(now), v2.loadState(now), now);
      assert(retryWidget.texts.some(t => t.includes(scenario === "revoke" ? "Cierre HTTP 503" : "Cierre sin conexión") && t.includes(data.updatedAt)));
      assert(!retryWidget.texts.some(t => t.includes("Acceso pausado")));
      assert.equal(retryWidget.refreshAfterDate.getTime(), now.getTime() + retryMs);
      const requestsBeforeRetry = calls.length;
      await assert.rejects(() => v2.fetchTelcelData(undefined,
        { now: new Date(now.getTime() + retryMs - 1) }), e => e.code === "wait");
      assert.equal(calls.length, requestsBeforeRetry);
      failure = "";
      const recovered = await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
      assert.equal(state().retryPending, false);
      assert.equal(state().cleanupPending, false);
      assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
      assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1, "Cerrar la sesión pendiente no inicia otra sesión");
      assert.equal(recovered.fromCache, true);
      assert.equal(recovered.updatedAtISO, now.toISOString());
      assert.equal(state().lastSuccessAt, now.getTime());
      assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + refreshMs);
      assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, 2);
      for (const text of files.values()) {
        assert(!text.includes("fake_sso"));
        assert(!text.includes("fake_b2f"));
      }
    }

    // iOS puede terminar el proceso DURANTE el cierre. La caché y la sesión
    // pendiente ya deben existir; una ejecución nueva solo recupera el cierre.
    reset();
    let releaseRevoke, signalRevoke;
    revokeGate = new Promise(resolve => { releaseRevoke = resolve; });
    const revoking = new Promise(resolve => { signalRevoke = resolve; });
    onRevoke = () => {
      assert.equal(v2.loadCache(now).updatedAtISO, now.toISOString());
      assert.equal(state().lastSuccessAt, now.getTime());
      assert.equal(keys.get(v2.CONFIG.pendingSSOKey), "fake_sso");
      signalRevoke();
    };
    const interruptedClose = v2.fetchTelcelData(undefined, { now }).catch(err => err);
    await revoking;
    onRevoke = null;
    const afterInterruptedClose = await loadV2();
    await assert.rejects(() => afterInterruptedClose.fetchTelcelData(undefined,
      { now: new Date(now.getTime() + retryMs - 1) }), e => e.code === "wait");
    revokeGate = null;
    await afterInterruptedClose.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(state().nextAllowedAt, now.getTime() + refreshMs);
    const recoveredState = files.get(path(v2.CONFIG.stateFileName));
    releaseRevoke();
    assert.equal((await interruptedClose).code, "wait");
    assert.equal(files.get(path(v2.CONFIG.stateFileName)), recoveredState);
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);

    // Un cierre caído no congela el consumo: con datos vigentes solo revoca;
    // a las tres horas consulta Home con el B2F de la MISMA sesión.
    reset(); failure = "revoke";
    await v2.fetchTelcelData(undefined, { now });
    for (const elapsed of [retryMs, 2 * retryMs]) {
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + elapsed) }));
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(v2.loadCache(new Date(now.getTime() + elapsed)).updatedAtISO, now.toISOString());
    }
    usagePayload = fixtures[1];
    const duringOutage = await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) });
    assert.equal(duringOutage.updatedAtISO, new Date(now.getTime() + refreshMs).toISOString());
    assert.equal(duringOutage.fromCache, false);
    assert.equal(duringOutage.totalMB, v2.parseTelcelResponse(fixtures[1], now).totalMB);
    assert.equal(state().cleanupPending, true);
    assert.equal(state().paused, false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 2);
    assert.equal(isRevoke(calls.at(-1)), true);
    failure = "";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs + retryMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(state().cleanupPending, false);
    assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
    assert.equal(state().lastSuccessAt, now.getTime() + refreshMs);

    // Actualizar desde 2.4.0: sin B2F guardado, intercambia el SSO pendiente;
    // nunca reutiliza un B2F perteneciente a otra sesión ni envía la contraseña.
    for (const savedB2F of [null, JSON.stringify({ sso: "other_sso", token: "other_b2f" })]) {
      reset(); failure = "revoke";
      await v2.fetchTelcelData(undefined, { now });
      if (savedB2F) keys.set(v2.CONFIG.pendingB2FKey, savedB2F);
      else keys.delete(v2.CONFIG.pendingB2FKey);
      const migrated = await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) });
      assert.equal(migrated.fromCache, false);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 2);
      assert.equal(calls.filter(r => r.url.includes("/flow/home?")).at(-1).headers.Authorization, "Bearer fake_b2f");
      assert.equal(isRevoke(calls.at(-1)), true);
    }

    // Si otra versión cambió la línea compartida en Keychain, confirmar el
    // cierre anterior antes de autenticar; nunca consultar Home con su B2F.
    reset(); failure = "revoke";
    await v2.fetchTelcelData(undefined, { now });
    keys.set("TELCEL_PHONE", "0000000001");
    const beforeLineChange = calls.length;
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) }), e => e.status === 503);
    assert.equal(calls.length, beforeLineChange + 2);
    assert.equal(isRevoke(calls.at(-1)), true);
    failure = "";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs + retryMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).at(-1).headers.USERNAME, "520000000001");

    // Una sesión pendiente vencida no demuestra que la contraseña sea inválida.
    // Si se confirma su cierre, la próxima consulta puede abrir UNA sesión nueva.
    for (const expired of ["home401", "exchange401"]) {
      reset(); failure = "revoke";
      await v2.fetchTelcelData(undefined, { now });
      if (expired === "exchange401") keys.delete(v2.CONFIG.pendingB2FKey);
      failure = expired;
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) }), e => e.status === 401);
      assert.equal(state().paused, false);
      assert.equal(state().cleanupPending, false);
      assert.equal(state().retryPending, true);
      assert.equal(state().lastSuccessAt, now.getTime());
      assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      failure = "";
      await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs + retryMs) });
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
      assert.equal(state().retryPending, false);
    }

    // Si también falla el cierre, descartar el B2F vencido y conservar el SSO.
    reset(); failure = "revoke";
    await v2.fetchTelcelData(undefined, { now });
    failure = "expiredB2FAndRevoke503";
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs) }), e => e.status === 401);
    assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
    assert.equal(keys.get(v2.CONFIG.pendingSSOKey), "fake_sso");
    assert.equal(state().paused, false);
    failure = "revoke";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + refreshMs + retryMs) });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/v2/token?")).length, 3);
    assert(calls.filter(r => r.url.includes("/v2/token?")).every(r => r.headers.Authorization === "Basic cHVibGljOmZha2U="));
    assert.equal(state().lastSuccessAt, now.getTime() + refreshMs + retryMs);

    // Un consumo fallido por toque no queda cancelado por tener caché de hace
    // pocos minutos: la recuperación automática debe consultar, además de cerrar.
    reset(); failure = "revoke";
    await v2.fetchTelcelData(undefined, { now });
    failure = "expiredB2FAndRevoke503";
    const tappedAt = new Date(now.getTime() + 20 * 60000);
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now: tappedAt, manual: true, force: true }), e => e.status === 401);
    assert.equal(state().retryPending, true);
    failure = "";
    const autoRetryAt = new Date(tappedAt.getTime() + retryMs);
    const recoveredRecentCache = await v2.fetchTelcelData(undefined, { now: autoRetryAt });
    assert.equal(recoveredRecentCache.fromCache, false);
    assert.equal(recoveredRecentCache.updatedAtISO, autoRetryAt.toISOString());
    assert.equal(state().retryPending, false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    // Reproduce once horas de caché: el puerto 9000 no conecta, pero el proxy
    // oficial confirma el cierre ANTES de abrir una sola sesión nueva.
    for (const foreground of [false, true]) {
      reset(); failure = "revoke";
      const oldSSO = jwt({ exp: now.getTime() / 1000 + 3600 });
      ssoToken = oldSSO;
      await v2.fetchTelcelData(undefined, { now });
      const elevenHoursLater = new Date(now.getTime() + 11 * 3600000);
      const freshSSO = jwt({ exp: elevenHoursLater.getTime() / 1000 + 3600 });
      ssoToken = freshSSO;
      failure = "legacyRevokeNetwork";
      usagePayload = fixtures[1];
      const recoveryStart = calls.length;
      const freshUsage = await v2.fetchTelcelData(undefined, { now: elevenHoursLater, foreground });
      const recovery = calls.slice(recoveryStart);
      assert.equal(recovery[0].url.endsWith("/sso/revoke"), true);
      assert.equal(recovery[0].body, `token=${encodeURIComponent(oldSSO)}&token_type=revoke`);
      assert.equal(recovery.at(-1).body, `token=${encodeURIComponent(freshSSO)}&token_type=revoke`);
      assert.equal(recovery.at(-1).url, officialRevokeURL);
      assert(recovery.at(-1).timeoutInterval > 0 && recovery.at(-1).timeoutInterval <= (foreground ? 12 : 8));
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
      assert.equal(freshUsage.updatedAtISO, elevenHoursLater.toISOString());
      assert.equal(freshUsage.fromCache, false);
      assert.equal(state().lastSuccessAt, elevenHoursLater.getTime());
      assert.equal(state().lastUsageError, null);
      assert.equal(state().cleanupPending, false);
      assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
      assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);
      for (const text of files.values()) {
        for (const secret of [oldSSO, freshSSO, phone, password]) assert(!text.includes(secret));
      }
      // Otro toque inmediato nunca abre una tercera sesión.
      await assert.rejects(() => v2.fetchTelcelData(undefined,
        { now: elevenHoursLater, manual: true, force: true }), e => e.code === "wait");
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    }

    // Si fallan AMBAS rutas, conservar incluso el JWT vencido y la caché. El
    // vencimiento local no demuestra que el backend haya cerrado una sesión.
    reset(); failure = "revoke";
    ssoToken = jwt({ exp: now.getTime() / 1000 + 60 });
    await v2.fetchTelcelData(undefined, { now });
    const unclosedSSO = ssoToken;
    await assert.rejects(() => v2.fetchTelcelData(undefined,
      { now: new Date(now.getTime() + 11 * 3600000) }), e => e.status === 503);
    assert.equal(keys.get(v2.CONFIG.pendingSSOKey), unclosedSSO);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(state().lastSuccessAt, now.getTime());

    // Con caché vigente, cerrar a través del proxy conserva la hora real del
    // consumo y las tres horas del siguiente login.
    reset(); failure = "revoke";
    ssoToken = jwt({ exp: now.getTime() / 1000 + 60 });
    await v2.fetchTelcelData(undefined, { now });
    failure = "legacyRevokeNetwork";
    const cachedAfterExpiry = await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 30 * 60000) });
    assert.equal(cachedAfterExpiry.fromCache, true);
    assert.equal(cachedAfterExpiry.updatedAtISO, now.toISOString());
    assert.equal(state().lastSuccessAt, now.getTime());
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + refreshMs);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    // HTML, redirecciones y JSON de rechazo nunca se confunden con un cierre.
    for (const proxyFailure of ["officialRevokeHTML", "officialRevokeRedirect", "officialRevokeRejectJSON", "officialRevoke401"]) {
      reset(); failure = proxyFailure;
      await v2.fetchTelcelData(undefined, { now });
      assert.equal(state().cleanupPending, true);
      assert.equal(state().paused, true);
      assert.equal(keys.get(v2.CONFIG.pendingSSOKey), "fake_sso");
      assert.equal(calls.filter(r => r.url === officialRevokeURL).length, 1);
      assert(!calls.some(r => r.url.startsWith("https://other.example")));
      assert(!calls.some(r => r.allowInsecureRequest));
    }

    reset(); failure = "officialSessionNotFound";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(state().cleanupPending, false);
    assert.equal(state().paused, false);
    assert.equal(state().lastCleanupOutcome, "already_inactive");
    assert.equal(state().lastCleanupError, null);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(keys.has(v2.CONFIG.pendingB2FKey), false);

    // El JSON ambiguo de la captura no confirma un cierre, pero tampoco pausa
    // para siempre las consultas. El siguiente intento vuelve a cerrar, sin login.
    reset(); failure = "officialRevokeUnknownJSON";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(state().paused, false);
    assert.equal(state().cleanupPending, true);
    assert.equal(state().lastCleanupOutcome, "unconfirmed");
    assert.equal(state().lastCleanupError.providerCode, "unrecognized_json");
    assert.equal(state().lastCleanupError.revokeSummary.error, "other_string");
    assert.equal(state().lastCleanupError.revokeSummary.message, "other");
    assert.equal(keys.get(v2.CONFIG.pendingSSOKey), "fake_sso");
    assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + retryMs);
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) }));
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 1);
    assert.equal(state().paused, false);
    failure = "officialSessionNotFound";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 2 * retryMs) });
    assert.equal(state().cleanupPending, false);
    assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    for (const saved of files.values()) assert(!saved.includes("unsafe_account_message"));

    // Recuperar automáticamente la pausa persistida por 2.4.4 en la captura,
    // manteniendo el intervalo y confirmando de nuevo el cierre en el servidor.
    reset(); failure = "officialRevokeUnknownJSON";
    await v2.fetchTelcelData(undefined, { now });
    v2.saveState({ ...state(), paused: true, pauseReason: "service", revokeRouteVersion: 2,
      nextAllowedAt: now.getTime() + 30 * 60000 });
    assert.equal(v2.loadState(now).paused, false);
    assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + retryMs);
    const beforeRecoveredCleanup = calls.length;
    failure = "officialSessionNotFound";
    await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
    assert(calls.slice(beforeRecoveredCleanup).every(isRevoke));
    assert.equal(state().cleanupPending, false);
    assert.equal(state().lastCleanupOutcome, "already_inactive");
    assert.equal(keys.get("TELCEL_PASS"), password);

    // Las dos rutas comparten ocho segundos; el proxy recibe solo el tiempo
    // que queda después del intento heredado y el cuerpo conserva su encoding.
    reset(); failure = "legacyRevokeNetwork";
    const clockBeforeRevoke = Date.now;
    let revokeClock = clockBeforeRevoke();
    Date.now = () => revokeClock;
    requestClock = req => { if (req.url === legacyRevokeURL) revokeClock += 2000; };
    try {
      await v2.fetchTelcelData(undefined, { now });
      assert.equal(calls.find(r => r.url === legacyRevokeURL).timeoutInterval, 2);
      assert.equal(calls.find(r => r.url === officialRevokeURL).timeoutInterval, 6);
      assert.equal(calls.find(r => r.url === officialRevokeURL).body, "token=fake_sso&token_type=revoke");
      assert.equal(state().cleanupPending, false);
      assert.equal(keys.has(v2.CONFIG.pendingSSOKey), false);
    } finally { Date.now = clockBeforeRevoke; requestClock = null; }

    // Un fallo del nuevo login conserva los datos antiguos y pausa el acceso.
    reset(); failure = "revoke";
    ssoToken = jwt({ exp: now.getTime() / 1000 + 60 });
    await v2.fetchTelcelData(undefined, { now });
    failure = "login401";
    await assert.rejects(() => v2.fetchTelcelData(undefined,
      { now: new Date(now.getTime() + 11 * 3600000) }), e => e.status === 401);
    assert.equal(state().paused, true);
    assert.equal(state().lastSuccessAt, now.getTime());
    assert.equal(v2.loadCache(now).updatedAtISO, now.toISOString());

    // Una antigüedad de once horas no prueba expiración de tokens opacos o
    // vigentes; un cierre 403 tampoco autoriza iniciar otra sesión.
    for (const scenario of ["opaque", "unexpired", "forbidden"]) {
      reset(); failure = "revoke";
      if (scenario !== "opaque") ssoToken = jwt({ exp: now.getTime() / 1000 + (scenario === "unexpired" ? 48 : 1) * 3600 });
      await v2.fetchTelcelData(undefined, { now });
      failure = scenario === "forbidden" ? "revoke403" : "expiredB2FAndRevoke503";
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 11 * 3600000) }));
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(state().lastSuccessAt, now.getTime());
      if (scenario !== "forbidden") {
        assert.equal(state().lastUsageError.status, 401);
        assert.equal(state().lastCleanupError.status, 503);
        const failedWidget = v2.createWidget(v2.loadCache(new Date(now.getTime() + 11 * 3600000)), state());
        assert(failedWidget.texts.some(t => t.includes("Sesión vencida")));
        assert.match(state().message, /Consumo Home:.*HTTP 401/);
      }
    }
    // Los errores nativos conservan la categoría sin copiar URLs ni secretos.
    for (const [nativeFailure, reason, label] of [["revokeTLS", "tls", "Cierre TLS"], ["revokeNativeTimeout", "timeout", "Cierre agotado"]]) {
      reset(); failure = nativeFailure;
      await v2.fetchTelcelData(undefined, { now });
      assert.equal(state().lastCleanupError.reason, reason);
      const errorWidget = v2.createWidget(v2.loadCache(now), state(), now);
      assert(errorWidget.texts.some(t => t.includes(label)));
      for (const text of files.values()) assert(!text.includes("unsafe_secret_"));
    }
    // Un rechazo explícito del cierre sí requiere revisión y no lo borra la migración.
    reset(); failure = "revoke401";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(state().paused, true);
    assert.match(state().message, /cierre SSO/);
    assert.equal(v2.loadCache(now).totalMB, 15001);
    const cached = v2.loadCache(new Date(now.getTime() + 2 * 86400000));
    assert.equal(cached.daysLeft, 7);
    assert.equal(cached.updatedAtISO, now.toISOString());
    const widget = v2.createWidget(cached, state(), new Date(now.getTime() + 2 * 86400000));
    assert(widget.texts.some(t => t.includes("Acceso pausado") && t.includes("2 d")));
    assert.equal(widget.images.find(image => image.arcs > 0).arcs, 3);
    assert(widget.refreshAfterDate instanceof Date);
    assert.equal(v2.loadState(new Date(now.getTime() + 16 * 3600000)).paused, true);
    assert.equal(v2.createWidget(null).url, "scriptable://");
    // Una lectura anticipada de caché no aplaza otras tres horas la consulta programada.
    const early = new Date(now.getTime() + 20 * 60000);
    const scheduledWidget = v2.createWidget(data, { paused: false, nextAllowedAt: now.getTime() + refreshMs }, early);
    assert.equal(scheduledWidget.refreshAfterDate.getTime(), now.getTime() + refreshMs);
    const overdueRetryWidget = v2.createWidget(data, { paused: false, retryPending: true, nextAllowedAt: now.getTime() - 1 }, now);
    assert.equal(overdueRetryWidget.refreshAfterDate.getTime(), now.getTime() + retryMs);
    reset();
    for (const oldInterval of [3600000, 6 * 3600000]) {
      v2.saveState({ version: 2, configured: true, paused: false, lastSuccessAt: now.getTime(),
        lastAttemptAt: now.getTime(), nextAllowedAt: now.getTime() + oldInterval });
      const migrated = v2.loadState(new Date(now.getTime() + 2 * 3600000));
      assert.equal(migrated.nextAllowedAt, now.getTime() + refreshMs);
    }
    // Actualizar un widget que llevaba 16 h en pausa recupera los casos temporales
    // de 2.2.1, sin borrar el estado ni pedir un botón o volver a capturar contraseñas.
    for (const message of [
      "La consulta anterior no terminó. Espera y revisa el acceso en Scriptable.",
      "No se confirmó el cierre SSO. Cierra Mi Telcel, espera y revisa el acceso en Scriptable."
    ]) {
      reset();
      v2.saveState({ version: 2, configured: true, paused: true, lastAttemptAt: now.getTime(),
        lastSuccessAt: now.getTime() - refreshMs, nextAllowedAt: now.getTime() + 30 * 60000, message });
      for (const elapsed of [20 * 60000, 2 * 3600000, 16 * 3600000]) {
        const migrated = v2.loadState(new Date(now.getTime() + elapsed));
        assert.equal(migrated.paused, false);
        assert.equal(migrated.nextAllowedAt, now.getTime() + retryMs);
      }
      await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 16 * 3600000) });
      assert.equal(state().paused, false);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    }
    // La captura de 2.4.6 guardaba una pausa redirect genérica sin HTTP/categoría.
    // El lector corregido admite UNA recuperación automática, sin adelantar 30 min
    // ni repetirla si el portal sigue rechazando el acceso.
    for (const recovered of [false, true]) {
      reset();
      v2.saveState({ version: 2, configured: true, paused: true, pauseReason: "access", lastAttemptAt: now.getTime(),
        nextAllowedAt: now.getTime() + 30 * 60000, lastUsageError: { code: "redirect", stage: "SSO OIDC", status: 0, reason: "" } });
      const beforeRecovery = new Date(now.getTime() + 20 * 60000);
      assert.equal(v2.loadState(beforeRecovery).paused, false);
      assert.equal(v2.canRefreshManually(v2.loadState(beforeRecovery), beforeRecovery), false);
      await assert.rejects(() => v2.fetchTelcelData(undefined, { now: beforeRecovery, manual: true, force: true }), e => e.code === "wait");
      assert.equal(calls.length, 0);
      failure = recovered ? "oidcJsonCode" : "emptyOIDC";
      const recoveryAt = new Date(now.getTime() + 30 * 60000);
      if (recovered) {
        await v2.fetchTelcelData(undefined, { now: recoveryAt });
        assert.equal(state().paused, false);
      } else {
        await assert.rejects(() => v2.fetchTelcelData(undefined, { now: recoveryAt }), e => e.reason === "html_response");
        assert.equal(state().paused, true);
        const after = calls.length;
        await assert.rejects(() => v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + 86400000) }), e => e.code === "paused");
        assert.equal(calls.length, after);
      }
      assert.equal(state().oidcResponseVersion, v2.CONFIG.oidcResponseVersion);
      assert.equal(state().oidcRecoveryPending, false);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(keys.get("TELCEL_PASS"), password);
    }

    // Un Home 401 heredado se recupera; un rechazo SSO, de cierre o un fallo
    // de almacenamiento sigue necesitando revisión, aunque exista un Home 401.
    for (const scenario of ["home", "sso", "storage", "closure"]) {
      reset();
      v2.saveState({ version: 2, configured: true, paused: true, pauseReason: scenario === "storage" ? "storage" : "access",
        nextAllowedAt: now.getTime() + 30 * 60000, lastAttemptAt: now.getTime(),
        lastUsageError: { code: "http", stage: scenario === "sso" ? "SSO OIDC" : "Consumo Home", status: 401 },
        ...(scenario === "closure" ? { cleanupPending: true, lastCleanupError: { code: "http", stage: "Cierre SSO", status: 403 } } : {}) });
      assert.equal(v2.loadState(now).paused, scenario !== "home");
      if (scenario === "home") {
        assert.equal(v2.loadState(now).nextAllowedAt, now.getTime() + retryMs);
        await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.code === "wait");
        await v2.fetchTelcelData(undefined, { now: new Date(now.getTime() + retryMs) });
        assert.equal(state().retryPending, false);
      } else assert.equal(calls.length, 0);
    }
    files.set(path(v2.CONFIG.cacheFileName), "[1,2]");
    assert.equal(v2.loadCache(now), null);

    reset();
    files.set(path(v2.CONFIG.stateFileName), "broken");
    assert.equal(v2.loadState(now).paused, true);
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }));
    assert.equal(calls.length, 0);
    reset(); storageFailure = true;
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }), e => e.code === "storage");
    assert.equal(calls.length, 0);

    // Una ejecución en widget recién instalado no reutiliza la contraseña antigua.
    reset(false);
    globalThis.config = { runsInWidget: true };
    let rendered;
    globalThis.Script = { name: () => "MiTelcelWidgetv2", setWidget: w => { rendered = w; }, complete() {} };
    await v2.main();
    assert.equal(calls.length, 0);
    assert(rendered.texts.some(t => t.includes("configurar")));
    // Configuración interactiva: una sola sesión valida, obtiene consumo y guarda credenciales.
    globalThis.config.runsInWidget = false;
    let formInputs = null;
    let forms = [];
    let nativeFieldReads = 0;
    let formLoadGate = null;
    let hangOnLoad = false;
    let completeCount = 0;
    let selectedMenuAction = null;
    let presentedMenus = [];
    globalThis.Script.complete = () => { completeCount++; };
    globalThis.Alert = class {
      constructor() { this.actions = []; }
      addTextField() { throw new Error("Do not capture credentials with native Alert fields"); }
      addSecureTextField() { throw new Error("Do not capture credentials with native Alert fields"); }
      addAction(title) { this.actions.push(title); } addCancelAction() {}
      async presentAlert() {
        presentedMenus.push({ title: this.title, message: this.message, actions: [...this.actions] });
        return selectedMenuAction ? this.actions.indexOf(selectedMenuAction) : 0;
      }
      // Reproduce el síntoma del dispositivo: el getter nativo devuelve vacío.
      textFieldValue() { nativeFieldReads++; return ""; }
    };
    globalThis.WebView = class {
      async loadHTML(html) {
        if (this.shouldAllowRequest) {
          assert.equal(this.shouldAllowRequest({ url: "about:blank" }), true, "Do not block WKWebView's local navigation");
        }
        this.context = null;
        if (!html.includes("<script>")) return;
        if (hangOnLoad) await new Promise(() => {});
        if (formLoadGate) await formLoadGate;
        const nodes = new Map();
        const node = id => {
          if (!nodes.has(id)) nodes.set(id, { value: "", textContent: "", hidden: id === "ready", handlers: {},
            focus() {}, addEventListener(event, handler) { this.handlers[event] = handler; } });
          return nodes.get(id);
        };
        this.node = node;
        this.context = createContext({ window: {}, document: { getElementById: node } });
        // Ejecutar el mismo manejador del formulario que se entrega al iPhone.
        runInContext(html.match(/<script>([\s\S]+)<\/script>/)[1], this.context);
        assert.match(html, /connect-src 'none'; form-action 'none'/);
      }
      async present() {
        assert.equal(this.shouldAllowRequest({ url: "https://www.mitelcel.com" }), false);
        while (!this.node("form").hidden) {
          const input = formInputs ? formInputs.shift() : { values: [phone, password], action: 0 };
          assert(input, "Unexpected extra credential prompt");
          forms.push({ message: this.node("error").textContent,
            phoneBefore: this.node("phone").value, calls: calls.length });
          this.node("phone").value = input.values[0];
          this.node("password").value = input.values[1];
          if (input.action === -1) return; // Cerrar con Listo sin Continuar.
          if (input.action === -2) { this.node("cancel").handlers.click(); return; }
          this.node("form").handlers.submit({ preventDefault() {} });
        }
      }
      async evaluateJavaScript(script) {
        const result = runInContext(script, this.context);
        assert.equal(this.context.window.__telcelCredentials, null);
        assert.equal(this.node("phone").value, "");
        assert.equal(this.node("password").value, "");
        return result;
      }
    };
    ListWidget.prototype.presentSmall = async () => {};
    keys.set("TELCEL_PASS", "old invalid password");
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    // Varias actualizaciones en widget y dentro de la app reutilizan Keychain sin WebView.
    const capturedForms = forms.length;
    const savedPassword = keys.get("TELCEL_PASS");
    const makeDue = () => {
      const s = v2.loadState();
      const last = Date.now() - refreshMs - 1000;
      Object.assign(s, { lastSuccessAt: last, lastAttemptAt: last, nextAllowedAt: last + refreshMs });
      if (s.cleanupPending) s.lastCleanupAttemptAt = last;
      v2.saveState(s);
    };
    for (const inWidget of [true, false, true]) {
      makeDue();
      globalThis.config.runsInWidget = inWidget;
      const before = calls.filter(r => r.url.includes("/authorize?")).length;
      await v2.main();
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, before + 1);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).at(-1).headers.PASSWORD, savedPassword);
      assert.equal(forms.length, capturedForms);
      assert(state().nextAllowedAt > Date.now() + refreshMs - 60000);
      if (inWidget) assert(Number.isFinite(state().lastWidgetRunAt));
      const after = calls.length;
      await v2.main();
      assert.equal(calls.length, after);
    }

    // En background, ni un cierre temporal fallido ni una ejecución interrumpida
    // exigen acciones del usuario al vencer el siguiente intervalo.
    globalThis.config.runsInWidget = true;
    makeDue(); failure = "revoke";
    await v2.main();
    assert.equal(state().paused, false);
    assert.equal(state().retryPending, false);
    assert.equal(state().cleanupPending, true);
    makeDue(); failure = "";
    const beforeAutomaticRetry = calls.filter(r => r.url.includes("/authorize?")).length;
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, beforeAutomaticRetry);
    assert.equal(state().retryPending, false);
    assert.equal(forms.length, capturedForms);
    assert(!rendered.texts.some(t => t.includes("Acceso pausado")));

    // Un rechazo se reintenta solo por acción manual, usando las llaves existentes.
    makeDue(); failure = "login401";
    globalThis.config.runsInWidget = true;
    await v2.main();
    assert.equal(state().paused, true);
    assert.equal(keys.get("TELCEL_PASS"), savedPassword);
    const s = v2.loadState();
    s.nextAllowedAt = Date.now() - 1;
    v2.saveState(s);
    globalThis.config.runsInWidget = false;
    selectedMenuAction = "Reintentar con credenciales guardadas";
    failure = "";
    const beforeResume = calls.filter(r => r.url.includes("/authorize?")).length;
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, beforeResume + 1);
    assert.equal(state().paused, false);
    assert.equal(forms.length, capturedForms);
    assert.equal(keys.get("TELCEL_PASS"), savedPassword);
    selectedMenuAction = null;
    assert.equal(nativeFieldReads, 0);
    assert.equal(calls.find(r => r.url.includes("/authorize?")).headers.PASSWORD, password);
    assert.equal(state().configured, true);
    assert.equal(keys.get("TELCEL_PASS"), password);
    assert(rendered.texts.includes("Mi Telcel"));
    globalThis.config.runsInWidget = true;
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, beforeResume + 1);

    // Play abre el menú sin gastar el intento manual de «Actualizar ahora».
    reset();
    globalThis.config = { runsInApp: true, runsInWidget: false };
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 20 * 60000) });
    const beforeOpenMenu = calls.length;
    presentedMenus = [];
    await v2.main();
    assert.equal(calls.length, beforeOpenMenu);
    assert(presentedMenus.at(-1).actions.includes("Actualizar ahora"));
    selectedMenuAction = "Actualizar ahora";
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    selectedMenuAction = null;

    // La captura mostraba consumo reciente y un cierre rechazado. Reintentar
    // debe cerrar primero y consultar consumo nuevo, sin limitarse a la caché.
    reset(); failure = "officialRevokeRejectJSON";
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 31 * 60000) });
    assert.equal(state().paused, true);
    const usageBeforeResume = v2.loadCache().updatedAtISO;
    const requestsBeforeResume = calls.length;
    usagePayload = fixtures[1];
    failure = "";
    selectedMenuAction = "Reintentar con credenciales guardadas";
    await v2.main();
    const resumedRequests = calls.slice(requestsBeforeResume);
    assert(isRevoke(resumedRequests[0]));
    assert(resumedRequests.findIndex(r => r.url.includes("/authorize?")) > 0);
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 2);
    assert(v2.loadCache().updatedAtISO > usageBeforeResume);
    assert.equal(v2.loadCache().totalMB, v2.parseTelcelResponse(fixtures[1]).totalMB);
    assert.equal(state().paused, false);
    assert.equal(state().cleanupPending, false);
    assert.equal(keys.get("TELCEL_PASS"), password);
    assert.equal(forms.length, capturedForms);
    selectedMenuAction = null;

    // Un fallo antes del menú no debe ocultar las opciones de recuperación.
    reset(); failure = "login401";
    presentedMenus = [];
    await v2.main();
    assert.equal(state().paused, true);
    assert(presentedMenus.some(m => m.title === "Mi Telcel v2.4.8" && m.actions.includes("Ver gráfica guardada")));
    assert(!presentedMenus.some(m => m.title === "Consulta detenida"));

    // El diagnóstico no inicia peticiones ni lee credenciales para exponerlas.
    // Solo muestra las categorías permitidas persistidas por el intento real.
    reset(); failure = "officialRevokeUnknownJSON";
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 2 * 60000) });
    selectedMenuAction = "Ver diagnóstico del cierre";
    presentedMenus = [];
    const requestsBeforeDiagnostic = calls.length;
    await v2.main();
    assert.equal(calls.length, requestsBeforeDiagnostic);
    const diagnostic = presentedMenus.find(m => m.title === "Diagnóstico del cierre SSO");
    assert(diagnostic);
    assert(diagnostic.message.includes('"error": "other_string"'));
    for (const secret of ["unsafe_account_message", "unknown_provider_result", "fake_sso", "fake_b2f", phone, password]) {
      assert(!diagnostic.message.includes(secret));
      for (const saved of files.values()) assert(!saved.includes(secret));
    }
    selectedMenuAction = null;

    // Un toque solicita datos nuevos en lugar de abrir el menú de caché. El caso
    // reproduce 55 GB de plan + 28 GB de promo, ahora con 8.5 GB consumidos.
    reset();
    globalThis.config = { runsInApp: true, runsInWidget: false };
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 20 * 60000) });
    usagePayload = { blocks: { children: [
      ...[["0-0-0", 55000, 8500, 46500], ["0-1-0", 28000, 0, 28000]].flatMap(([suffix, total, used, available]) => [
        { id: `tabs-plans-v2-plan-name-${suffix}`, config: { value: suffix === "0-0-0" ? "Datos de mi plan" : "Datos Promocionales" } },
        { id: `tabs-plans-v2-total-data-value-${suffix}`, config: { value: total } },
        { id: `tabs-plans-v2-used-data-value-${suffix}`, config: { value: used } },
        { id: `tabs-plans-v2-available-data-value-${suffix}`, config: { value: available } }
      ]),
      { id: "tabs-plans-v2-limited-cutoff-message-0-0-0", config: { segments: [{ text: "Faltan 20 días" }] } }
    ] } };
    globalThis.args = { queryParameters: { action: "refresh" } };
    const OriginalAlert = globalThis.Alert;
    const OriginalWebView = globalThis.WebView;
    let previews = 0;
    ListWidget.prototype.presentSmall = async () => { previews++; };
    globalThis.Alert = class { constructor() { throw new Error("El toque no debe abrir menús"); } };
    globalThis.WebView = class { constructor() { throw new Error("No volver a pedir credenciales"); } };
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert.equal(v2.loadCache().consumedMB, 8500);
    assert.equal(v2.loadCache().availableMB, 74500);
    assert(rendered.texts.includes("● 8.50 GB"));
    assert(rendered.images.some(img => img.texts.includes("74.50 GB")));
    assert.equal(rendered.url, "scriptable:///run?scriptName=MiTelcelWidgetv2&action=refresh");
    const afterTap = calls.length;
    await v2.main();
    assert.equal(calls.length, afterTap, "No repetir el login al tocar de nuevo inmediatamente");

    // Tocar con cierre pendiente y el intervalo cumplido consulta Home en esa
    // ejecución, aunque los datos aún tengan menos de tres horas.
    reset(); failure = "revoke";
    globalThis.config = { runsInApp: true, runsInWidget: false };
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 20 * 60000) });
    usagePayload = fixtures[1];
    failure = "";
    globalThis.args = { queryParameters: { action: "refresh" } };
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
    assert.equal(calls.filter(r => r.url.includes("/flow/home?")).length, 2);
    assert.equal(v2.loadCache().totalMB, v2.parseTelcelResponse(fixtures[1]).totalMB);
    assert.equal(state().cleanupPending, false);
    const afterPendingTap = calls.length;
    await v2.main();
    assert.equal(calls.length, afterPendingTap);

    // La captura mostraba cuatro minutos de espera del cierre, con datos de
    // once horas. La actualización de ruta recupera también un SSO opaco sin
    // esperar el plazo heredado; confirma el cierre antes de enviar credenciales.
    reset(); failure = "revoke";
    globalThis.Alert = OriginalAlert;
    globalThis.config = { runsInApp: true, runsInWidget: false };
    const oldConsultation = new Date(Date.now() - 11 * 3600000);
    ssoToken = "legacy_opaque_sso";
    await v2.fetchTelcelData(undefined, { now: oldConsultation });
    const oldPendingState = v2.loadState();
    oldPendingState.lastAttemptAt = Date.now() - 11 * 60000;
    oldPendingState.lastCleanupAttemptAt = oldPendingState.lastAttemptAt;
    oldPendingState.nextAllowedAt = Date.now() + 4 * 60000;
    oldPendingState.message = "Cierre SSO pendiente; se reintentará sin iniciar otra sesión en 15 minutos.";
    delete oldPendingState.revokeRouteVersion;
    v2.saveState(oldPendingState);
    ssoToken = "fresh_opaque_sso";
    failure = "legacyRevokeNetwork";
    usagePayload = fixtures[1];
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert(state().lastSuccessAt > oldConsultation.getTime() + 10 * 3600000);
    assert(state().lastLoginAttemptAt > oldConsultation.getTime() + 10 * 3600000);
    assert.equal(state().lastUsageError, null);
    assert.equal(state().message, "");
    assert.equal(state().cleanupPending, false);
    assert.equal(state().revokeRouteVersion, v2.CONFIG.revokeRouteVersion);
    assert(!rendered.texts.some(t => t.includes("Cierre") || t.includes("11 h")));
    const afterPlayRecovery = calls.length;
    await v2.main();
    assert.equal(calls.length, afterPlayRecovery);

    // Reproduce la captura de 2.4.3: una pausa de servicio por «formato» y 30
    // minutos pendientes. Confirmar Session Not Found antes de un único login,
    // conservando credenciales y sin volver a presentar el formulario.
    reset(); failure = "revoke";
    globalThis.Alert = OriginalAlert;
    globalThis.config = { runsInApp: true, runsInWidget: false };
    const beforeBadFormat = new Date(Date.now() - 12 * 3600000);
    ssoToken = "old_opaque_session";
    await v2.fetchTelcelData(undefined, { now: beforeBadFormat });
    const paused243 = v2.loadState();
    Object.assign(paused243, { paused: true, pauseReason: "service", cleanupPending: true, revokeRouteVersion: 1,
      lastAttemptAt: Date.now(), lastCleanupAttemptAt: Date.now(), nextAllowedAt: Date.now() + 30 * 60000,
      lastCleanupError: { code: "format", stage: "Cierre SSO", status: 0, at: Date.now() },
      message: "Cierre SSO: El servicio devolvió un formato inesperado. No se confirmó el cierre SSO." });
    v2.saveState(paused243);
    assert.equal(v2.loadState().paused, false);
    const after243RequestCount = calls.length;
    const formsBefore243 = forms.length;
    ssoToken = "fresh_session_after_missing";
    failure = "officialOldSessionNotFound";
    usagePayload = fixtures[1];
    await v2.main();
    const recovery244 = calls.slice(after243RequestCount);
    const confirmOldSession = recovery244.findIndex(r => r.url === officialRevokeURL && r.body.includes("old_opaque_session"));
    const freshLogin = recovery244.findIndex(r => r.url.includes("/authorize?"));
    assert(confirmOldSession >= 0 && confirmOldSession < freshLogin);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert.equal(forms.length, formsBefore243);
    assert.equal(keys.get("TELCEL_PHONE"), phone);
    assert.equal(keys.get("TELCEL_PASS"), password);
    assert.equal(state().paused, false);
    assert.equal(state().cleanupPending, false);
    assert.equal(state().lastCleanupOutcome, "revoked");
    assert.equal(state().lastCleanupError, null);
    assert(state().lastSuccessAt > beforeBadFormat.getTime() + 11 * 3600000);
    const after244Recovery = calls.length;
    await v2.main();
    assert.equal(calls.length, after244Recovery);

    // La migración nunca levanta pausas de credenciales, almacenamiento o HTTP
    // ni errores de formato que pertenezcan a otra etapa.
    for (const [pauseReason, code, stage, status] of [["access", "format", "Cierre SSO", 0],
      ["storage", "format", "Cierre SSO", 0], ["service", "http", "Cierre SSO", 401],
      ["service", "http", "Cierre SSO", 403], ["service", "format", "Intercambio B2F", 0]]) {
      reset();
      v2.saveState({ ...paused243, pauseReason, lastCleanupError: { code, stage, status } });
      assert.equal(v2.loadState().paused, true);
    }

    // Atajos y Siri nunca presentan formularios, diálogos ni previsualizaciones,
    // incluso sin configuración, durante un error o al estar el acceso pausado.
    let shortcutOutput;
    globalThis.Script.setShortcutOutput = output => { shortcutOutput = output; };
    for (const mode of ["siri", "parameter", "extension"]) {
      reset();
      globalThis.config = mode === "siri" ? { runsWithSiri: true }
        : mode === "extension" ? { runsInApp: false, runsInActionExtension: true } : { runsInApp: true };
      if (mode === "parameter") globalThis.args = { shortcutParameter: "refresh" };
      const previewsBefore = previews;
      await v2.main();
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(previews, previewsBefore);
      const afterRun = calls.length;
      await v2.main();
      assert.equal(calls.length, afterRun);
      if (mode !== "extension") {
        assert.equal(shortcutOutput.status, "ok");
        assert.equal(shortcutOutput.fromCache, true);
        assert(Number.isFinite(state().lastShortcutRunAt));
      }
    }
    for (const scenario of ["setup", "login401", "timeout", "revoke"]) {
      reset(scenario !== "setup");
      globalThis.config = { runsWithSiri: true, runsInApp: false };
      if (scenario !== "setup") failure = scenario;
      const previewsBefore = previews;
      await v2.main();
      assert.equal(previews, previewsBefore);
      assert.equal(shortcutOutput.status, { setup: "setup_required", login401: "paused", timeout: "retry_pending", revoke: "cleanup_pending" }[scenario]);
      const afterRun = calls.length;
      await v2.main();
      assert.equal(calls.length, afterRun);
      if (scenario === "login401") {
        const paused = state();
        paused.nextAllowedAt = Date.now() - 1;
        v2.saveState(paused);
        failure = "";
        globalThis.args = { shortcutParameter: "refresh" };
        await v2.main();
        assert.equal(calls.length, afterRun, "La automatización explícita tampoco levanta una pausa de acceso");
        assert.equal(shortcutOutput.status, "paused");
      }
    }
    // La petición explícita de Atajos tolera el desfase con la actualización del
    // widget, respeta 15 min entre accesos y no levanta una pausa por rechazo.
    reset();
    await v2.fetchTelcelData(undefined, { now: new Date(Date.now() - 20 * 60000) });
    globalThis.config = { runsWithSiri: true, runsInApp: false };
    globalThis.args = { shortcutParameter: "refresh" };
    await v2.main();
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 2);
    assert.equal(shortcutOutput.fromCache, false);
    globalThis.Alert = OriginalAlert;
    globalThis.WebView = OriginalWebView;
    ListWidget.prototype.presentSmall = async () => {};

    // Corregir errores en el mismo DOM, sin consultas ni pausas de acceso nuevas.
    globalThis.config = { runsInWidget: false };
    for (const [values, expectedMessage] of [
      [[phone, ""], /Escribe tu contraseña/],
      [[phone, "   "], /Escribe tu contraseña/],
      [["00000", password], /número Telcel a 10 dígitos/]
    ]) {
      reset(false); forms = [];
      formInputs = [{ values, action: 0 }, { values: [phone, password], action: 0 }];
      await v2.main();
      assert.equal(forms.length, 2);
      assert.match(forms[1].message, expectedMessage);
      assert.equal(forms[0].calls, 0);
      assert.equal(forms[1].calls, 0);
      assert.equal(forms[1].phoneBefore, values[0]);
      assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);
      assert.equal(keys.get("TELCEL_PASS"), password);
      assert.equal(state().configured, true);
      assert.equal(formInputs.length, 0);
    }
    reset(false); forms = [];
    formInputs = [{ values: [phone, ""], action: 0 }, { values: [phone, ""], action: -1 }];
    const beforeCancel = files.get(path(v2.CONFIG.stateFileName));
    await v2.main();
    assert.equal(calls.length, 0);
    assert.equal(files.get(path(v2.CONFIG.stateFileName)), beforeCancel);
    reset(false);
    formInputs = [{ values: [phone, password], action: -2 }];
    await v2.main();
    assert.equal(calls.length, 0);
    assert.equal(state().configured, false);
    formInputs = null;

    // Ejecutar el ARCHIVO COMPLETO: no debe terminar mientras WKWebView aún carga.
    reset(false); forms = [];
    formInputs = [{ values: [phone, ""], action: -1 }];
    let releaseLoad;
    formLoadGate = new Promise(resolve => { releaseLoad = resolve; });
    let entryFinished = false;
    const beforeComplete = completeCount;
    const entry = loadV2().then(() => { entryFinished = true; });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(entryFinished, false);
    assert.equal(completeCount, beforeComplete);
    releaseLoad();
    await entry;
    assert.equal(completeCount, beforeComplete + 1);
    assert.equal(forms.length, 1);
    assert.equal(calls.length, 0);
    formLoadGate = null;
    formInputs = null;

    // Una carga que no termina debe mostrar un error acotado, sin abrir sesión.
    reset(false);
    const timerCallbacks = [];
    let invalidatedTimers = 0;
    globalThis.Timer = { schedule: (_milliseconds, _repeat, callback) => {
      timerCallbacks.push(callback);
      return { invalidate() { invalidatedTimers++; } };
    } };
    hangOnLoad = true;
    const frozenRun = v2.main();
    assert.equal(timerCallbacks.length, 1);
    timerCallbacks[0]();
    await frozenRun;
    assert.equal(calls.length, 0);
    assert.equal(state().paused, false);
    assert(warnings.some(message => message.includes("Abrir formulario") && message.includes("no respondió")));
    assert(invalidatedTimers >= 1);
    hangOnLoad = false;
    delete globalThis.Timer;

    // Error de configuración: no persistir la contraseña introducida ni entrar en bucle de alertas.
    reset(false); failure = "login401";
    globalThis.config.runsInWidget = false;
    keys.set("TELCEL_PASS", "old invalid password");
    await v2.main();
    assert.equal(keys.get("TELCEL_PASS"), "old invalid password");
    assert.equal(state().configured, false);
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 1);

    reset(false); failure = "revoke401";
    keys.set("TELCEL_PASS", "old invalid password");
    await v2.main();
    assert.equal(keys.get("TELCEL_PASS"), password);
    assert.equal(state().paused, true);
    assert.equal(state().configured, true);
    assert(v2.loadCache()); // Credenciales validadas guardadas; el cierre fallido sigue pausado.
    const formsAfterRevokeFailure = forms.length;
    const requestsAfterRevokeFailure = calls.length;
    await v2.main(); // Ver la gráfica no vuelve a pedir contraseña ni salta la pausa.
    assert.equal(forms.length, formsAfterRevokeFailure);
    assert.equal(calls.length, requestsAfterRevokeFailure);

    // Transporte fetch de Node: OIDC manual y WebLogin siguen solo el salto SSO permitido.
    reset(); delete globalThis.Request;
    globalThis.fetch = async (url, opts) => {
      const r = respond({ url, ...opts });
      return { status: r.statusCode || 200, url, text: async () => r.text || "",
        headers: new Headers({ ...(r.headers || {}), ...(r.location ? { location: r.location } : {}) }) };
    };
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(calls.find(r => r.url.includes("/authorize?")).redirect, "manual");
    reset(); failure = "oidcJsonState";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(new URLSearchParams(calls.find(r => r.url.endsWith("/oid-authorize-prod/token")).body).get("code"), "grant+%/=&");
    reset(); v2.CONFIG.authMethod = "weblogin";
    await v2.fetchTelcelData(undefined, { now });
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 0);
    assert.equal(calls.filter(r => r.url.endsWith("/sso/revoke")).length, 1);
    reset(); v2.CONFIG.authMethod = "weblogin"; failure = "webloginEmpty";
    await assert.rejects(() => v2.fetchTelcelData(undefined, { now }));
    assert.equal(calls.filter(r => r.url.includes("/authorize?")).length, 0);
    assert.equal(state().paused, true);
    // Un módulo recién cargado también respeta la pausa persistida.
    delete globalThis.Script;
    const restarted = await loadV2();
    const countAfterFailure = calls.length;
    await assert.rejects(() => restarted.fetchTelcelData(undefined, { now: new Date(now.getTime() + 86400000) }), e => e.code === "paused");
    assert.equal(calls.length, countAfterFailure);

    // Alertas: límites de porcentaje/días, datos recientes y días confirmados.
    const usage = (percent = 80, daysLeft = 7, at = now, cutoffISO = "2026-12-02") => ({
      totalMB: 10000, consumedMB: percent * 100, availableMB: 10000 - percent * 100,
      daysLeft, cutoffISO, updatedAtISO: at.toISOString(), fromCache: false, daysLeftEstimated: false
    });
    for (const [percent, days, level] of [
      [79.99, 30, null], [80, 6, null], [80, 7, 1], [80, 30, 1],
      [89.99, 3, null], [90, 2, null], [90, 3, 2], [94.99, 2, null],
      [95, 2, 3], [100, 1, null], [100, 0, null], [100, 20, 3]
    ]) assert.equal(v2.usageAlertRisk(usage(percent, days), now)?.level ?? null, level, `${percent}%/${days}d`);
    for (const override of [
      { fromCache: true }, { daysLeftEstimated: true }, { totalMB: 0 }, { availableMB: -1 },
      { consumedMB: NaN }, { daysLeft: 2.5 }, { cutoffISO: "2026-02-30" },
      { updatedAtISO: new Date(now.getTime() - 16 * 60000).toISOString() },
      { updatedAtISO: new Date(now.getTime() + 1000).toISOString() }
    ]) assert.equal(v2.usageAlertRisk({ ...usage(), ...override }, now), null);
    v2.CONFIG.usageAlertsEnabled = false;
    assert.equal(v2.usageAlertRisk(usage(), now), null);
    v2.CONFIG.usageAlertsEnabled = true;
    const estimated = v2.parseTelcelResponse({ blocks: { children: [
      { id: "tabs-plans-v2-plan-name-0-0-0", config: { value: "Plan" } },
      { id: "tabs-plans-v2-total-data-value-0-0-0", config: { value: 10000 } },
      { id: "tabs-plans-v2-used-data-value-0-0-0", config: { value: 9000 } }
    ] } }, now);
    assert.equal(estimated.daysLeftEstimated, true);
    assert.equal(v2.usageAlertRisk(estimated, now), null);

    let scheduled = [];
    let notificationAttempts = 0;
    let notificationFailure = false;
    let onSchedule = null;
    let notificationGate = null;
    globalThis.Notification = class {
      setTriggerDate(date) { this.triggerDate = date; }
      async schedule() {
        notificationAttempts++;
        onSchedule?.();
        if (notificationFailure) throw new Error(`Private error ${password}`);
        if (notificationGate) await notificationGate;
        scheduled.push({ ...this });
      }
    };
    const later = hours => new Date(now.getTime() + hours * 3600000);
    reset();
    assert.deepEqual(await Promise.all([v2.notifyUsageRisk(usage(), now), v2.notifyUsageRisk(usage(), now)]), [true, false]);
    assert.equal(scheduled.length, 1);
    assert.match(scheduled[0].body, /80%.*7 días.*2\.00 GB/);
    assert.equal(scheduled[0].sound, "default");
    assert.equal(scheduled[0].triggerDate.getTime(), now.getTime() + 1000);
    assert.equal(await v2.notifyUsageRisk(usage(90, 3, later(23)), later(23)), false);
    assert.equal(await v2.notifyUsageRisk(usage(90, 3, later(24)), later(24)), true);
    assert.equal(await v2.notifyUsageRisk(usage(95, 2, later(25)), later(25)), false);
    assert.equal(await v2.notifyUsageRisk(usage(95, 2, later(48)), later(48)), true);
    // No rearmar un nivel menor ni otro aviso por un día de diferencia del servidor.
    assert.equal(await v2.notifyUsageRisk(usage(80, 7, later(72)), later(72)), false);
    assert.equal(await v2.notifyUsageRisk(usage(95, 2, later(72), "2026-12-03"), later(72)), false);
    assert.equal(scheduled.length, 3);
    // El historial en disco también se respeta después de cargar un módulo nuevo.
    const afterRestart = await loadV2();
    assert.equal(await afterRestart.notifyUsageRisk(usage(95, 2, later(72)), later(72)), false);
    assert.equal(await v2.notifyUsageRisk(usage(80, 7, later(72), "2027-01-02"), later(72)), true);
    assert.equal(scheduled.length, 4);
    for (const text of files.values()) {
      for (const secret of [phone, password, "fake_sso", "fake_b2f"]) assert(!text.includes(secret));
    }
    assert.equal(calls.length, 0); // Las alertas no consultan la red.

    // Una programación pendiente conserva la reserva incluso tras pasar 24 horas.
    reset(); scheduled = [];
    let releaseNotification;
    notificationGate = new Promise(resolve => { releaseNotification = resolve; });
    const pendingNotification = v2.notifyUsageRisk(usage(), now);
    assert.equal(await v2.notifyUsageRisk(usage(80, 7, later(48)), later(48)), false);
    releaseNotification();
    assert.equal(await pendingNotification, true);
    assert.equal(scheduled.length, 1);
    notificationGate = null;

    // Permisos/almacenamiento: no alterar la sesión ni perder la gráfica.
    reset(); scheduled = []; notificationAttempts = 0; notificationFailure = true;
    const sessionBefore = files.get(path(v2.CONFIG.stateFileName));
    assert.equal(await v2.notifyUsageRisk(usage(), now), false);
    assert.equal(await v2.notifyUsageRisk(usage(), now), false);
    assert.equal(notificationAttempts, 1);
    assert.equal(files.get(path(v2.CONFIG.stateFileName)), sessionBefore);
    notificationFailure = false;
    assert.equal(await v2.notifyUsageRisk(usage(80, 7, later(1)), later(1)), true);
    assert.equal(scheduled.length, 1);
    reset(); scheduled = []; notificationAttempts = 0; storageFailure = true;
    assert.equal(await v2.notifyUsageRisk(usage(), now), false);
    assert.equal(notificationAttempts, 0);
    storageFailure = false;
    files.set(path(v2.CONFIG.alertStateFileName), "broken");
    assert.equal(await v2.notifyUsageRisk(usage(), now), false);
    assert.equal(notificationAttempts, 0);
    assert.equal(state().paused, false);
    // La prueba manual no modifica los límites automáticos ni autentica.
    const alertHistoryBeforeTest = files.get(path(v2.CONFIG.alertStateFileName));
    await v2.sendTestUsageNotification(now);
    assert.equal(scheduled[0].identifier, "mitelcel-v2-usage-test");
    assert.equal(files.get(path(v2.CONFIG.alertStateFileName)), alertHistoryBeforeTest);
    assert.equal(calls.length, 0);
    notificationFailure = true;
    await assert.rejects(() => v2.sendTestUsageNotification(now), e => e.code === "notification" && !e.message.includes(password));
    notificationFailure = false;

    // Integración real de main con transporte simulado: primero revocar, luego avisar.
    reset(); failure = "highUsage"; scheduled = []; notificationAttempts = 0;
    globalThis.config = { runsInWidget: true };
    let widgetReady = false;
    globalThis.Script = { name: () => "Mi Telcel", setWidget: () => { widgetReady = true; }, complete() {} };
    onSchedule = () => {
      assert(calls.at(-1).url.endsWith("/sso/revoke"));
      assert.equal(state().paused, false);
      assert.equal(widgetReady, true);
    };
    await v2.main();
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].openURL, "scriptable:///run?scriptName=Mi%20Telcel");
    const networkAfterAlert = calls.length;
    await v2.main();
    assert.equal(scheduled.length, 1);
    assert.equal(calls.length, networkAfterAlert);
    onSchedule = null;
    // Durante el intervalo de protección se puede probar la notificación sin otro login.
    globalThis.config.runsInWidget = false;
    const historyBeforeMenu = files.get(path(v2.CONFIG.alertStateFileName));
    selectedMenuAction = "Probar notificación";
    await v2.main();
    selectedMenuAction = null;
    assert.equal(scheduled.at(-1).identifier, "mitelcel-v2-usage-test");
    assert.equal(calls.length, networkAfterAlert);
    assert.equal(files.get(path(v2.CONFIG.alertStateFileName)), historyBeforeMenu);
    // Si falla la notificación después de un consumo válido, el acceso sigue habilitado.
    reset(); failure = "highUsage"; notificationFailure = true; scheduled = [];
    globalThis.config.runsInWidget = true;
    await v2.main();
    assert.equal(state().paused, false);
    assert(v2.loadCache());
    assert.equal(scheduled.length, 0);
    // Guardar el consumo antes del cierre no autoriza avisos hasta confirmarlo.
    reset(); failure = "highUsage"; notificationFailure = false; scheduled = [];
    onRevoke = () => { failure = "revoke"; };
    await v2.main();
    assert.equal(state().cleanupPending, true);
    assert(v2.loadCache());
    assert.equal(scheduled.length, 0);
    console.log("✅ Alertas Telcel: umbrales, caché, ciclos, 24 h, permisos y revocación previa sin red.");
    console.log("✅ Telcel v2.4.8: cierre JSON positivo y diagnóstico sin secretos, cliente de contraseña, JSON OIDC y state, configuración OIDC vigente, caché HTTP desactivada, cabeceras Wave, renovación Home 401, reintento con consumo nuevo, migración de pausas, cierre ambiguo, proxy, TLS y Atajos sin red.");
  } finally {
    for (const [key, value] of originals) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
    Object.assign(v2.CONFIG, originalConfig);
    console.warn = originalWarn;
    if (originalPreview === undefined) delete ListWidget.prototype.presentSmall;
    else ListWidget.prototype.presentSmall = originalPreview;
  }
}
