// Shared helpers for reading/writing admin-managed settings,
// and for selecting the active Paystack keys based on test/live mode.
// Secret keys are only ever read here, server-side.
// New writes go to private Blob storage. Edge Config is still read for older values.

var blob = require("@vercel/blob");

var DEFAULTS = { priceGHS: 150, mode: "test" };

function normalize(v) {
  v = v || {};
  var price = Number(v.priceGHS);
  return {
    priceGHS: isFinite(price) && price > 0 ? price : DEFAULTS.priceGHS,
    mode: v.mode === "live" ? "live" : "test"
  };
}

function cleanKey(v) {
  return String(v || "").trim();
}

function normalizeKeys(v) {
  v = v || {};
  return {
    publicTest: cleanKey(v.publicTest),
    secretTest: cleanKey(v.secretTest),
    publicLive: cleanKey(v.publicLive),
    secretLive: cleanKey(v.secretLive)
  };
}

async function readItem(key) {
  var id = process.env.EDGE_CONFIG_ID;
  var tok = process.env.EDGE_CONFIG_READ_TOKEN;
  if (!id || !tok) return null;
  try {
    var r = await fetch(
      "https://edge-config.vercel.com/" + id + "/item/" + key + "?token=" + tok,
      { cache: "no-store" }
    );
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  }
}

async function readBlobJson(name) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return null;
  try {
    var result = await blob.get(name, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    var text = await new Response(result.stream).text();
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}

async function writeBlobJson(name, value) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    return { ok: false, reason: "store_unconfigured" };
  }
  try {
    await blob.put(name, JSON.stringify(value), {
      access: "private",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 0
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "write_failed" };
  }
}

async function writeItem(key, value) {
  return writeBlobJson(key + ".json", value);
}

async function readSettings() {
  var v = await readBlobJson("settings.json");
  if (!v) v = await readItem("settings");
  if (!v) return Object.assign({}, DEFAULTS);
  return normalize(v);
}

async function writeSettings(next) {
  var value = normalize(next);
  var result = await writeItem("settings", value);
  if (!result.ok) return result;
  return { ok: true, settings: value };
}

async function readStoredKeys() {
  var v = await readBlobJson("paystack.json");
  if (!v) v = await readItem("paystack");
  return normalizeKeys(v);
}

async function loadKeys() {
  var stored = await readStoredKeys();
  return {
    publicTest: stored.publicTest || process.env.PAYSTACK_PUBLIC_KEY_TEST || process.env.PAYSTACK_PUBLIC_KEY || "",
    secretTest: stored.secretTest || process.env.PAYSTACK_SECRET_KEY_TEST || process.env.PAYSTACK_SECRET_KEY || "",
    publicLive: stored.publicLive || process.env.PAYSTACK_PUBLIC_KEY_LIVE || "",
    secretLive: stored.secretLive || process.env.PAYSTACK_SECRET_KEY_LIVE || ""
  };
}

function keyStatus(keys) {
  return {
    publicTest: !!keys.publicTest,
    secretTest: !!keys.secretTest,
    publicLive: !!keys.publicLive,
    secretLive: !!keys.secretLive,
    publicTestKey: keys.publicTest || "",
    publicLiveKey: keys.publicLive || ""
  };
}

async function writeKeys(next) {
  var current = await readStoredKeys();
  var incoming = normalizeKeys(next);
  var value = {
    publicTest: incoming.publicTest || current.publicTest,
    secretTest: incoming.secretTest || current.secretTest,
    publicLive: incoming.publicLive || current.publicLive,
    secretLive: incoming.secretLive || current.secretLive
  };
  var result = await writeItem("paystack", value);
  if (!result.ok) return result;
  return { ok: true, keys: keyStatus(await loadKeys()) };
}

async function publicKey(mode) {
  var keys = await loadKeys();
  return mode === "live" ? keys.publicLive : keys.publicTest;
}

async function secretKey(mode) {
  var keys = await loadKeys();
  return mode === "live" ? keys.secretLive : keys.secretTest;
}

async function allSecretKeys() {
  var keys = await loadKeys();
  var out = [];
  if (keys.secretLive) out.push({ mode: "live", secret: keys.secretLive });
  if (keys.secretTest && keys.secretTest !== keys.secretLive) out.push({ mode: "test", secret: keys.secretTest });
  return out;
}

module.exports = {
  DEFAULTS: DEFAULTS,
  normalize: normalize,
  readSettings: readSettings,
  writeSettings: writeSettings,
  loadKeys: loadKeys,
  keyStatus: keyStatus,
  writeKeys: writeKeys,
  publicKey: publicKey,
  secretKey: secretKey,
  allSecretKeys: allSecretKeys,
  readBlobJson: readBlobJson,
  writeBlobJson: writeBlobJson
};
