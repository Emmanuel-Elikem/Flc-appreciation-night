/* SILENT NIGHT DINNER — First Love Church, Cape Coast
   Live runtime values (Paystack public key, price, test/live mode) are served
   by /api/env from server-side settings, so the admin can change price and flip
   test -> live without any code change. window.ENV is set before this file runs. */
var ENV = (typeof window !== "undefined" && window.ENV) || {};
window.EVENT_CONFIG = {
  eventName: "Silent Night Dinner",
  church: "First Love Church, Cape Coast",
  tagline: "A Christmas Eve dinner to gather, give thanks, and share the table on Silent Night.",
  date: "2026-12-24T19:00:00+00:00",
  displayDate: "Thursday, 24 December 2026",
  displayDateShort: "Thu \u00b7 24 Dec 2026",
  displayTime: "7:00 PM GMT",
  venueName: "Park Springs Hotel",
  venueArea: "Pedu, Cape Coast",
  mapsUrl: "https://maps.google.com/?q=Park+Springs+Hotel,+Cape+Coast",
  dressCode: "Dinner best",
  paystackSplitCode: "SPL_RSgonCglUm",
  priceGHS: (ENV.PRICE_GHS != null && !isNaN(Number(ENV.PRICE_GHS))) ? Number(ENV.PRICE_GHS) : 150,
  currency: "GHS",
  paystackPublicKey: ENV.PAYSTACK_PUBLIC_KEY || "",
  mode: ENV.MODE || "test",
  supportContact: ""
};
