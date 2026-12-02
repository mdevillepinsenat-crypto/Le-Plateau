// Graphiques de l'onglet Rythme (SVG dessiné à la main, sans bibliothèque).
(function () {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function hm(m) { if (m == null) return ""; m = ((Math.round(m) % 1440) + 1440) % 1440; var h = Math.floor(m / 60), mn = m % 60; return h + " h " + (mn < 10 ? "0" : "") + mn; }
  function hc(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; var h = Math.floor(m / 60), mn = m % 60; return mn ? h + " h " + (mn < 10 ? "0" : "") + mn : h + " h"; }
  function duree(x) { if (x == null) return "non mesurée"; if (x < 1) return "< 1 min"; if (x < 60) return x + " min"; var h = Math.floor(x / 60), mn = x % 60; return h + " h " + (mn < 10 ? "0" : "") + mn; }
  function arrondiMax(v) { if (v <= 5) return 5; var p = Math.pow(10, Math.floor(Math.log10(v))), c = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; for (var i = 0; i < c.length; i++) if (c[i] * p >= v) return c[i] * p; return 10 * p; }
  function axeHeures(x0, x1, larg) { var pas = (x1 - x0) > 480 || larg < 520 ? 120 : 60, t = []; for (var m = Math.ceil(x0 / 60) * 60; m <= x1; m += 60) if ((m % pas) === 0 || pas === 60) t.push(m); return t; }
  var DEFS = '<defs><pattern id="hSusp" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="fsusp"></rect><line x1="0" y1="0" x2="0" y2="6" class="lsusp"></line></pattern><pattern id="hTrou" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(135)"><line x1="0" y1="0" x2="0" y2="6" class="ltrou"></line></pattern></defs>';
  function bulle(g, html, px, py) {
    var t = g.querySelector(".tip"); t.innerHTML = html; t.hidden = false;
    var w = g.clientWidth, tw = t.offsetWidth; t.style.left = Math.max(4, Math.min(w - tw - 4, px - tw / 2)) + "px"; t.style.top = Math.max(0, py - t.offsetHeight - 10) + "px";
  }
  function bandes(R, x, yh, ht, sous) {
    var h = "";
    R.trous.forEach(function (g) { var a = x(g.debut), b = x(g.fin); if (b - a > 1) h += '<rect x="' + a + '" y="' + yh + '" width="' + (b - a) + '" height="' + ht + '" fill="url(#hTrou)"><title>Relevé interrompu ' + hm(g.debut) + " – " + hm(g.fin) + "</title></rect>"; });
    R.suspensions.forEach(function (s) {
      var a = x(s.debut), b = x(s.fin); if (b - a < 1) return;
      h += '<rect x="' + a + '" y="' + yh + '" width="' + (b - a) + '" height="' + ht + '" fill="url(#hSusp)"><title>Suspension ' + hm(s.debut) + " – " + hm(s.fin) + " (" + esc(s.source) + ")</title></rect>";
      if (sous && b - a > 54) h += '<text x="' + ((a + b) / 2) + '" y="' + (yh + 14) + '" text-anchor="middle" class="ax">Suspension</text><text x="' + ((a + b) / 2) + '" y="' + (yh + 27) + '" text-anchor="middle" class="ax">' + hc(s.debut) + " – " + hc(s.fin) + "</text>";
    });
    return h;
  }

  function courbe(g1, R) {
    if (!g1 || !R.serie.length) return;
    var W = g1.clientWidth || 320, H = Math.round(Math.min(300, Math.max(220, W * 0.42))), pg = 40, pd = 58, ph = 34, pb = 26;
    var deb = Math.min(R.serie[0].m, R.stats.premier != null ? R.stats.premier : R.serie[0].m);
    R.suspensions.forEach(function (s) { if (s.debut < deb && s.fin > deb - 90) deb = s.debut; });
    var finx = Math.max(R.serie[R.serie.length - 1].m, R.stats.dernier || 0, R.maintenant != null ? R.maintenant : 0);
    R.suspensions.forEach(function (s) { if (s.fin > finx && s.debut < finx + 5) finx = s.fin; });
    var x0 = Math.floor((deb - 10) / 30) * 30, x1 = Math.ceil((finx + 10) / 30) * 30;
    var ymax = arrondiMax(R.serie[R.serie.length - 1].n);
    var X = function (m) { return pg + (m - x0) / (x1 - x0) * (W - pg - pd); }, Y = function (n) { return H - pb - (n / ymax) * (H - pb - ph); };
    var s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Cumul des amendements examinés : ' + R.stats.examines + '">' + DEFS;
    s += bandes(R, X, ph - 6, H - pb - ph + 6, true);
    for (var k = 0; k <= 4; k++) { var v = ymax * k / 4, y = Y(v); s += '<line x1="' + pg + '" x2="' + (W - pd) + '" y1="' + y + '" y2="' + y + '" class="grille"></line><text x="' + (pg - 6) + '" y="' + (y + 4) + '" text-anchor="end" class="ax">' + v + "</text>"; }
    axeHeures(x0, x1, W).forEach(function (m) { s += '<text x="' + X(m) + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + hc(m) + "</text>"; });
    var d = "M" + X(R.serie[0].m) + "," + Y(0);
    R.serie.forEach(function (p) { d += " H" + X(p.m) + " V" + Y(p.n); });
    var der = R.serie[R.serie.length - 1], xf = R.maintenant != null && R.enDirect ? Math.max(X(der.m), X(Math.min(R.maintenant, x1))) : X(der.m);
    d += " H" + xf;
    s += '<path d="' + d + " V" + Y(0) + ' Z" class="aire"></path><path d="' + d + '" class="trait"></path>';
    s += '<circle cx="' + xf + '" cy="' + Y(der.n) + '" r="5" class="point"></circle><text x="' + (xf + 8) + '" y="' + (Y(der.n) + 4) + '" class="val">' + der.n + "</text>";
    s += '<line class="viseur" x1="0" x2="0" y1="' + ph + '" y2="' + (H - pb) + '" visibility="hidden"></line><circle class="pviseur" r="4" visibility="hidden"></circle>';
    s += '<rect class="zone" x="' + pg + '" y="' + ph + '" width="' + (W - pg - pd) + '" height="' + (H - pb - ph) + '"></rect></svg><div class="tip" hidden></div>';
    g1.innerHTML = s;
    var svg = g1.querySelector("svg"), vis = svg.querySelector(".viseur"), pv = svg.querySelector(".pviseur");
    var cache = function () { vis.setAttribute("visibility", "hidden"); pv.setAttribute("visibility", "hidden"); g1.querySelector(".tip").hidden = true; };
    var bouge = function (ev) {
      var r = svg.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      var m = x0 + (cx - pg) / (W - pg - pd) * (x1 - x0), best = null;
      R.serie.forEach(function (p) { if (p.m <= m + 0.5) best = p; });
      if (!best) { cache(); return; }
      var bx = X(best.m); vis.setAttribute("x1", bx); vis.setAttribute("x2", bx); vis.setAttribute("visibility", "visible"); pv.setAttribute("cx", bx); pv.setAttribute("cy", Y(best.n)); pv.setAttribute("visibility", "visible");
      var susp = R.suspensions.filter(function (q) { return m >= q.debut && m <= q.fin; })[0];
      bulle(g1, "<b>" + hm(best.m) + "</b> · " + best.n + " examinés<br>dernier : " + esc(best.num) + (susp ? "<br><i>suspension " + hm(susp.debut) + " – " + hm(susp.fin) + "</i>" : ""), bx, Y(best.n));
    };
    svg.addEventListener("mousemove", bouge); svg.addEventListener("touchstart", bouge, { passive: true }); svg.addEventListener("touchmove", bouge, { passive: true }); svg.addEventListener("mouseleave", cache);
  }

  function colonnes(g2, R) {
    if (!g2 || !R.tranches.length) return;
    var W2 = g2.clientWidth || 320, H2 = 200, pg2 = 34, pd2 = 10, ph2 = 18, pb2 = 26, T = R.tranches;
    var vmax = arrondiMax(Math.max.apply(null, T.map(function (t) { return t.n; }).concat([1])));
    var bw = (W2 - pg2 - pd2) / T.length, bar = Math.max(3, Math.min(24, bw - 2));
    var Y2 = function (n) { return H2 - pb2 - (n / vmax) * (H2 - pb2 - ph2); };
    var s2 = '<svg width="' + W2 + '" height="' + H2 + '" role="img" aria-label="Amendements examinés par demi-heure">' + DEFS;
    T.forEach(function (t, i) { if (t.suspendu) s2 += '<rect x="' + (pg2 + i * bw) + '" y="' + ph2 + '" width="' + bw + '" height="' + (H2 - pb2 - ph2) + '" fill="url(#hSusp)"></rect>'; });
    for (var k2 = 0; k2 <= 2; k2++) { var v2 = vmax * k2 / 2, yy = Y2(v2); s2 += '<line x1="' + pg2 + '" x2="' + (W2 - pd2) + '" y1="' + yy + '" y2="' + yy + '" class="grille"></line><text x="' + (pg2 - 6) + '" y="' + (yy + 4) + '" text-anchor="end" class="ax">' + v2 + "</text>"; }
    var imax = 0; T.forEach(function (t, i) { if (t.n > T[imax].n) imax = i; });
    T.forEach(function (t, i) {
      var cx = pg2 + i * bw + bw / 2, x = cx - bar / 2, y = Y2(t.n), hh = H2 - pb2 - y;
      if (t.n > 0) { var rr = Math.min(4, hh, bar / 2); s2 += '<path class="barre" d="M' + x + "," + (H2 - pb2) + " V" + (y + rr) + " Q" + x + "," + y + " " + (x + rr) + "," + y + " H" + (x + bar - rr) + " Q" + (x + bar) + "," + y + " " + (x + bar) + "," + (y + rr) + " V" + (H2 - pb2) + ' Z"></path>'; }
      if (i === imax && t.n > 0) s2 += '<text x="' + cx + '" y="' + (y - 5) + '" text-anchor="middle" class="val">' + t.n + "</text>";
      s2 += '<rect class="cible" data-i="' + i + '" x="' + (pg2 + i * bw) + '" y="' + ph2 + '" width="' + bw + '" height="' + (H2 - pb2 - ph2) + '"></rect>';
    });
    var dernierX = -1e9;
    T.forEach(function (t, i) { var lx = pg2 + i * bw + bw / 2; if (t.debut % 60 === 0 && lx - dernierX >= 46) { s2 += '<text x="' + lx + '" y="' + (H2 - 8) + '" text-anchor="middle" class="ax">' + hc(t.debut) + "</text>"; dernierX = lx; } });
    g2.innerHTML = s2 + '</svg><div class="tip" hidden></div>';
    Array.prototype.forEach.call(g2.querySelectorAll(".cible"), function (c) {
      var montre = function () { var t = T[Number(c.getAttribute("data-i"))]; bulle(g2, "<b>" + hm(t.debut) + " – " + hm(t.debut + 30) + "</b><br>" + (t.suspendu ? "suspension" : t.n + " amendement" + (t.n > 1 ? "s" : "") + " · soit " + (t.n * 2) + " / h"), Number(c.getAttribute("x")) + bw / 2, Y2(t.n)); };
      c.addEventListener("mouseenter", montre); c.addEventListener("touchstart", montre, { passive: true }); c.addEventListener("mouseleave", function () { g2.querySelector(".tip").hidden = true; });
    });
  }

  function articles(g3, R) {
    if (!g3) return;
    var A = (R.articles || []).filter(function (a) { return a.minutes > 0; }).slice(0, 10);
    if (!A.length) { g3.innerHTML = '<p class="pet" style="padding:8px">Durées pas encore mesurables.</p>'; return; }
    var W3 = g3.clientWidth || 320, lab = Math.min(190, Math.round(W3 * 0.38)), pv3 = 96, rh = 30, H3 = A.length * rh + 6, mx = A[0].minutes, L3 = W3 - lab - pv3;
    var s3 = '<svg width="' + W3 + '" height="' + H3 + '" role="img" aria-label="Temps passé par article">';
    A.forEach(function (a, i) {
      var y = i * rh + 6, w = Math.max(2, a.minutes / mx * L3), bh = 14, yb = y + (rh - bh) / 2 - 3, r = Math.min(4, w / 2);
      s3 += '<text x="' + (lab - 8) + '" y="' + (yb + 11) + '" text-anchor="end" class="ax">' + esc(a.article.length > 30 ? a.article.slice(0, 29) + "…" : a.article) + "</text>";
      s3 += '<path class="barre" d="M' + lab + "," + yb + " H" + (lab + w - r) + " Q" + (lab + w) + "," + yb + " " + (lab + w) + "," + (yb + r) + " V" + (yb + bh - r) + " Q" + (lab + w) + "," + (yb + bh) + " " + (lab + w - r) + "," + (yb + bh) + " H" + lab + ' Z"><title>' + esc(a.article) + " : " + duree(a.minutes) + ", " + a.n + " amendements</title></path>";
      s3 += '<text x="' + (lab + w + 6) + '" y="' + (yb + 11) + '" class="val">' + duree(a.minutes) + " · " + a.n + "</text>";
    });
    g3.innerHTML = s3 + "</svg>";
  }

  window.Graphiques = { courbe: courbe, colonnes: colonnes, articles: articles, hm: hm, hc: hc, duree: duree };
})();
