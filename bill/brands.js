/* Businesses that send this page to their own customers as their own.
   Open as /bill/?for=<key> or /for/<key>. demo:true = made-up example. */
window.PB_BRANDS = {
  "harbour-line": {
    name: "Harbour Line Electrical",
    logo: "/bill/brands/harbour-line.svg",
    color: "#1d6a7a",
    email: "office@harbourline.example",
    phone: "07 3000 0000",
    licence: "Electrical contractor licence 00000 (example)",
    demo: true
  }
};
(function () {
  var m = location.pathname.match(/^\/for\/([a-z0-9-]+)/) || location.search.match(/[?&]for=([a-z0-9-]+)/);
  window.PB_BRAND = m ? window.PB_BRANDS[m[1]] || null : null;
})();
