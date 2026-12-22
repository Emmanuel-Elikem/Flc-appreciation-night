// Verifies a Paystack transaction server-side. Tries the active mode first,
// then the other secret so a test/live switch does not hide a paid ticket.
var S = require("./_settings");

async function verifyWithSecret(reference, secret) {
  var r = await fetch(
    "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
    { headers: { Authorization: "Bearer " + secret } }
  );
  return r.json();
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  try {
    var url = new URL(req.url, "http://localhost");
    var reference =
      url.searchParams.get("reference") ||
      url.searchParams.get("trxref") ||
      url.searchParams.get("ref");

    var s = await S.readSettings();
    var keys = await S.allSecretKeys();
    keys.sort(function (a, b) {
      if (a.mode === s.mode) return -1;
      if (b.mode === s.mode) return 1;
      return 0;
    });

    if (!reference) {
      return res.status(400).json({ ok: false, reason: "missing_reference" });
    }
    if (!keys.length) {
      return res.status(200).json({ ok: false, reason: "verification_unavailable", mode: s.mode });
    }

    var j = null;
    var usedMode = s.mode;
    for (var k = 0; k < keys.length; k++) {
      j = await verifyWithSecret(reference, keys[k].secret);
      if (j && j.status && j.data) {
        usedMode = keys[k].mode;
        break;
      }
    }

    if (!j || !j.status || !j.data) {
      return res.status(200).json({ ok: false, reason: "not_verified", message: (j && j.message) || "" });
    }

    var d = j.data;
    var fullName = "";
    var cf = (d.metadata && d.metadata.custom_fields) || [];
    for (var i = 0; i < cf.length; i++) {
      if (cf[i] && cf[i].variable_name === "full_name" && cf[i].value) fullName = cf[i].value;
    }

    var domain = String(d.domain || usedMode || "").toLowerCase();
    return res.status(200).json({
      ok: d.status === "success",
      status: d.status,
      reference: d.reference,
      amount: typeof d.amount === "number" ? d.amount / 100 : null,
      currency: d.currency || "",
      email: (d.customer && d.customer.email) || "",
      name: fullName,
      paidAt: d.paid_at || d.paidAt || null,
      paystackMode: domain === "live" ? "live" : "test"
    });
  } catch (e) {
    return res.status(200).json({ ok: false, reason: "error" });
  }
};
