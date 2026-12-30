/* Pocket Backup bill reader: turns the text of an Australian electricity bill into the
   details a grid application needs. Runs in the browser; nothing leaves the device.
   Every result says where it came from so the user can check it. */
(function (root) {
  "use strict";

  // NMI ranges from AEMO's NMI Allocation List (numeric blocks). Names are the current distributors.
  var DNSP = [
    [3000000000, 3099999999, "Ergon Energy", "QLD"],
    [3100000000, 3199999999, "Energex", "QLD"],
    [4001000000, 4001999999, "Essential Energy", "NSW"],
    [4204000000, 4204999999, "Essential Energy", "NSW"],
    [4407000000, 4407999999, "Essential Energy", "NSW"],
    [4508000000, 4508099999, "Essential Energy", "NSW"],
    [4102000000, 4104999999, "Ausgrid", "NSW"],
    [4310000000, 4319999999, "Endeavour Energy", "NSW"],
    [7001000000, 7001999999, "Evoenergy", "ACT"],
    [6001000000, 6001999999, "Jemena", "VIC"],
    [6102000000, 6103999999, "CitiPower", "VIC"],
    [6203000000, 6204999999, "Powercor", "VIC"],
    [6305000000, 6306999999, "AusNet Services", "VIC"],
    [6407000000, 6408999999, "United Energy", "VIC"],
    [2001000000, 2002999999, "SA Power Networks", "SA"],
    [8000000000, 8000999999, "TasNetworks", "TAS"],
    [8001000000, 8021999999, "Western Power", "WA"],
    [2500000000, 2509999999, "Power and Water", "NT"]
  ];
  var DNSP_NAMES = ["Energex", "Ergon", "Ausgrid", "Endeavour Energy", "Essential Energy", "Evoenergy", "Jemena",
    "CitiPower", "Powercor", "AusNet", "United Energy", "SA Power Networks", "TasNetworks", "Western Power", "Horizon Power", "Power and Water"];
  var RETAILERS = ["Origin", "AGL", "EnergyAustralia", "Energy Australia", "Alinta", "Red Energy", "Simply Energy", "Powershop",
    "Momentum Energy", "Lumo", "Dodo", "OVO", "Amber", "GloBird", "Tango", "Sumo", "Energy Locals", "Diamond Energy", "ReAmped",
    "1st Energy", "Nectr", "CovaU", "Kogan Energy", "ENGIE", "Aurora Energy", "Synergy", "Ergon Energy Retail", "ActewAGL",
    "Powerclub", "Discover Energy", "Arcline", "Flow Power", "Radian", "Pacific Blue", "Zen Energy"];

  // AEMO MSATS NMI Procedure: double the ASCII value of every second character from the right, add all the digits,
  // checksum = distance to the next multiple of 10.
  function nmiChecksum(nmi) {
    var sum = 0, dbl = true;
    for (var i = nmi.length - 1; i >= 0; i--) {
      var v = nmi.charCodeAt(i);
      if (dbl) v *= 2;
      dbl = !dbl;
      while (v > 0) { sum += v % 10; v = Math.floor(v / 10); }
    }
    return (10 - (sum % 10)) % 10;
  }

  function dnspFor(nmi) {
    if (!/^\d{10}$/.test(nmi)) return null;
    var n = +nmi;
    for (var i = 0; i < DNSP.length; i++) if (n >= DNSP[i][0] && n <= DNSP[i][1]) return { name: DNSP[i][2], state: DNSP[i][3] };
    return null;
  }

  // Three or more spaces = a gap between columns: keep it as a tab so columns do not run together.
  function clean(s) { return String(s || "").replace(/[ \t]{3,}/g, "\t").replace(/ {2}/g, " ").replace(/[ \t]*\n[ \t]*/g, "\n").trim(); }
  function oneLine(s) { return clean(s).replace(/\n/g, ", ").replace(/^[\s:#.-]+|[\s,.-]+$/g, ""); }

  // OCR often reads O for 0, I/l for 1, S for 5, B for 8 inside numbers.
  function digitsFix(s) { return s.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5").replace(/B/g, "8"); }

  function findNmi(text) {
    var out = null;
    var label = /\b(?:NMI|N\.M\.I\.?|National Meter(?:ing)? Identifier)\b[^A-Za-z0-9]{0,20}([0-9OoIlSB][0-9OoIlSB \-]{8,16})/gi, m;
    while ((m = label.exec(text))) {
      var raw = digitsFix(m[1]).replace(/[ \-]/g, "");
      var cand = raw.slice(0, 11);
      if (/^\d{10,11}$/.test(cand)) { out = { raw: cand, how: "label" }; break; }
    }
    if (!out) {
      // No label: any 11-digit number whose last digit is a valid NMI checksum and whose first 10 fit a distributor.
      var any = /\b(\d{11})\b/g;
      while ((m = any.exec(text))) {
        if (dnspFor(m[1].slice(0, 10)) && nmiChecksum(m[1].slice(0, 10)) === +m[1][10]) { out = { raw: m[1], how: "pattern" }; break; }
      }
    }
    if (!out) return null;
    var base = out.raw.slice(0, 10), given = out.raw.length === 11 ? +out.raw[10] : null, calc = nmiChecksum(base);
    return { nmi: base, checksum: calc, given: given, ok: given === null ? null : given === calc, how: out.how, dnsp: dnspFor(base) };
  }

  function after(text, labels, maxLines) {
    for (var i = 0; i < labels.length; i++) {
      var re = new RegExp("(?:^|\\n)[^\\n]{0,30}?\\b" + labels[i] + "\\b\\s*[:\\-]?\\s*([^\\n]*)((?:\\n[^\\n]*){0," + (maxLines || 0) + "})", "i");
      var m = re.exec(text);
      if (m) return { same: m[1].trim(), next: m[2].split("\n").map(function (x) { return x.trim(); }).filter(Boolean) };
    }
    return null;
  }

  var STATE = "(QLD|NSW|VIC|SA|WA|TAS|ACT|NT)";
  function findAddress(text) {
    var a = after(text, ["Supply address", "Service address", "Site address", "Property address", "Premises address", "Connection address", "Supply point", "Your property"], 2);
    if (!a) return null;
    var parts = [a.same].concat(a.next), got = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      got.push(parts[i]);
      if (new RegExp("\\b" + STATE + "\\b\\s*\\d{4}\\b", "i").test(parts[i])) break;
    }
    var s = oneLine(got.join("\n"));
    var cut = new RegExp("^(.*?\\b" + STATE + "\\b\\s*\\d{4})", "i").exec(s);
    return cut ? cut[1] : (s.length > 6 ? s : null);
  }

  function findName(text) {
    var a = after(text, ["Account name", "Customer name", "Account holder", "Name on account", "Customer"], 0);
    if (a && /[A-Za-z]{2,}/.test(a.same) && !/number|no\.|id\b/i.test(a.same)) return oneLine(a.same).replace(/\s{2,}.*/, "");
    var d = /(?:^|\n)\s*(?:Dear|Hi|Hello)\s+([A-Z][A-Za-z'\-]+(?:\s+(?:&|and)?\s*[A-Z][A-Za-z'\-]+){0,4})\s*,?/m.exec(text);
    if (d) return d[1].trim();
    // Mailing block: a name line, a street line, then SUBURB STATE POSTCODE.
    var L = text.split("\n").map(function (x) { return x.split("\t")[0].replace(/\s+(?:Account|Issue|Due|Invoice|Amount|Customer|Tax|Bill|Page)\b.*$/i, "").trim(); });
    for (var i = 0; i < L.length - 2; i++) {
      var t = /^(?:MR|MRS|MS|MISS|DR|MX)\.?\s+(.{3,40})$/i.exec(L[i]);
      var looksName = t || /^[A-Za-z'\-]+(?:\s+(?:&|and)\s+|\s+)[A-Za-z'\- &]{2,40}$/.test(L[i]);
      if (looksName && /^\d+[A-Za-z]?\s+\S+/.test(L[i + 1]) && new RegExp("\\b" + STATE + "\\s+\\d{4}\\b", "i").test(L[i + 2] || "")) {
        var nm = (t ? t[1] : L[i]).trim();
        return nm === nm.toUpperCase() ? nm.toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) : nm;
      }
    }
    return null;
  }

  function findFirst(text, names) {
    var best = null;
    names.forEach(function (n) {
      var i = text.search(new RegExp("\\b" + n.replace(/ /g, "\\s*") + "\\b", "i"));
      if (i >= 0 && (best === null || i < best.i)) best = { i: i, name: n };
    });
    return best ? best.name.replace(/^Energy Australia$/, "EnergyAustralia") : null;
  }

  function num(s) { return parseFloat(String(s).replace(/,/g, "")); }

  function findUsage(text) {
    var rows = [], seen = {};
    var lines = text.split("\n");
    var key = /(peak|off[\s-]?peak|shoulder|controlled load|economy|night|general|anytime|usage|consumption|tariff\s*\d{2,3}|solar|feed[\s-]?in|export|import|demand)/i;
    lines.forEach(function (ln) {
      var m = /([\d,]+(?:\.\d+)?)\s*kWh\b(?!\s*(?:per|\/|a)\s*day)/i.exec(ln);
      if (!m || !key.test(ln)) return;
      var label = ln.slice(0, m.index).replace(/[\d$.,@:]+\s*$/g, "").replace(/\s{2,}/g, " ").trim().slice(0, 60) || "Usage";
      var k = label.toLowerCase() + "|" + m[1];
      if (seen[k]) return;
      seen[k] = 1;
      rows.push({ label: label, kwh: num(m[1]), solar: /solar|feed|export/i.test(ln) });
    });
    return rows.slice(0, 8);
  }

  function parseBill(text) {
    text = clean(text);
    var r = { fields: [], usage: [], flags: [] };
    function add(key, label, value, how, need) { r.fields.push({ key: key, label: label, value: value || "", how: value ? how : "missing", need: !!need }); }

    var n = findNmi(text);
    add("nmi", "NMI", n ? n.nmi + (n.given !== null ? n.given : "") : "", n ? (n.how === "label" ? "found" : "guessed") : "missing", true);
    if (n) {
      if (n.ok === false) r.flags.push("The NMI's last digit doesn't pass the official check. It is probably misread: check it against the bill.");
      else if (n.ok === true) r.flags.push("NMI passes the official checksum.");
      else r.flags.push("Bill shows a 10-digit NMI. Its check digit would be " + n.checksum + ".");
    }
    var dn = n && n.dnsp ? n.dnsp.name : null, dnText = findFirst(text, DNSP_NAMES);
    add("dnsp", "Distributor (network)", dn || dnText, dn ? "worked out" : "found", true);
    if (dn && dnText && dn.indexOf(dnText.split(" ")[0]) < 0 && dnText.indexOf(dn.split(" ")[0]) < 0) r.flags.push("The NMI says " + dn + " but the bill mentions " + dnText + ". Check which network it is.");

    add("name", "Account holder", findName(text), "found", true);
    add("address", "Supply address", findAddress(text), "found", true);
    var acct = /Account\s*(?:number|no\.?|#)\s*[:\-]?\s*([0-9][0-9 ]{4,18}[0-9])/i.exec(text);
    add("account", "Account number", acct ? acct[1].replace(/\s+/g, " ") : "", "found", false);
    add("retailer", "Retailer", findFirst(text, RETAILERS), "found", false);
    var meter = /Meter[^\n]{0,24}?(?:number|no\.?|#|serial(?:\s*(?:no\.?|number))?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-]{3,14})/i.exec(text);
    add("meter", "Meter number", meter ? meter[1] : "", "found", true);
    var tariffs = (text.match(/\b(?:Tariff|NTC)\s*\d{1,4}[A-Z]?\b|\bTime[\s-]of[\s-]use\b|\bFlat rate\b|\bDemand tariff\b/gi) || [])
      .map(function (t) { return t.replace(/\s+/g, " ").replace(/^(\w)/, function (c) { return c.toUpperCase(); }); })
      .filter(function (t, i, a) { return a.indexOf(t) === i; });
    add("tariff", "Tariff", tariffs.join(", "), "found", false);
    var period = /(\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{2,4}|\d{1,2}\/\d{1,2}\/\d{2,4})\s*(?:to|-|–|until)\s*(\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{2,4}|\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(text);
    add("period", "Billing period", period ? period[1] + " to " + period[2] : "", "found", false);
    var daily = /([\d.]+)\s*kWh\s*(?:per|\/|a)\s*day/i.exec(text);
    add("daily", "Average use per day", daily ? daily[1] + " kWh" : "", "found", false);

    r.usage = findUsage(text);
    var hasSolar = r.usage.some(function (u) { return u.solar && u.kwh > 0; }) || /\b(solar feed[\s-]?in|feed[\s-]?in tariff|solar credit|export(?:ed)? (?:to|energy))\b/i.test(text);
    add("solar", "Solar already on site?", hasSolar ? "Looks like yes (bill shows solar export)" : "No solar export shown", hasSolar ? "found" : "guessed", true);

    var missing = r.fields.filter(function (f) { return f.need && f.how === "missing"; }).map(function (f) { return f.label; });
    if (missing.length) r.flags.unshift("Not found on the bill: " + missing.join(", ") + ". You'll need these for the grid application.");
    r.textLength = text.length;
    return r;
  }

  var api = { parseBill: parseBill, nmiChecksum: nmiChecksum, dnspFor: dnspFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.BillParse = api;
})(this);
