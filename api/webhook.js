// Paystack webhook. Paste this URL in Paystack (test and live):
//   https://silentnight-dinner.vercel.app/api/webhook
// Signature is HMAC SHA512 of the raw body using the matching secret key.
var crypto = require("crypto");
var S = require("./_settings");

function readRawBody(req) {
  return new Promise(function (resolve, reject) {
    if (typeof req.body === "string") return resolve(req.body);
    if (Buffer.isBuffer(req.body)) return resolve(req.body.toString("utf8"));
    if (req.body && typeof req.body === "object") {
      return resolve(JSON.stringify(req.body));
    }
    var chunks = [];
    req.on("data", function (c) { chunks.push(c); });
    req.on("end", function () { resolve(Buffer.concat(chunks).toString("utf8")); });
    req.on("error", reject);
  });
}

function matchesSignature(raw, signature, secret) {
  if (!signature || !secret) return false;
  var hash = crypto.createHmac("sha512", secret).update(raw).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(String(signature)));
  } catch (e) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, reason: "method_not_allowed" });
  }

  try {
    var raw = await readRawBody(req);
    var signature = req.headers["x-paystack-signature"] || req.headers["X-Paystack-Signature"] || "";
    var keys = await S.allSecretKeys();
    var matched = null;
    for (var i = 0; i < keys.length; i++) {
      if (matchesSignature(raw, signature, keys[i].secret)) {
        matched = keys[i];
        break;
      }
    }
    if (!matched) {
      return res.status(401).json({ ok: false, reason: "invalid_signature" });
    }

    var event = {};
    try { event = JSON.parse(raw); } catch (e) { event = {}; }

    return res.status(200).json({
      ok: true,
      event: event.event || "",
      mode: matched.mode
    });
  } catch (e) {
    return res.status(500).json({ ok: false, reason: "error" });
  }
};

module.exports.config = { api: { bodyParser: false } };
