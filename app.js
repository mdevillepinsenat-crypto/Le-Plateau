// Suivi de séance — application (lit les données du relais, aucune dépendance).
(function () {
  "use strict";
  var C = window.CONFIG, G = window.Graphiques;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- État ----------
  var S = {
    src: "", liste: "", vue: "derouleur",
    V: null, L: null, R: null, CAL: null, F: {},
    filtres: { art: "", grp: "", statut: "avenir", q: "" },
    voirExamines: false, ouverts: {},
    rjour: "", calMois: null, calSel: null,
    suivis: [], profil: "", mail: "", seuil: 10,
    tick: 0, etaCache: null, dernierNumero: "", chargeFiches: false,
  };
  try {
    var p = JSON.parse(localStorage.getItem("seance-prefs") || "{}");
    S.suivis = p.suivis || []; S.profil = p.profil || ""; S.mail = p.mail || ""; S.seuil = p.seuil || 10; S.src = p.src || "";
    if (p.vue) S.vue = p.vue;
  } catch (e) {}
  function sauver() {
    try { localStorage.setItem("seance-prefs", JSON.stringify({ suivis: S.suivis, profil: S.profil, mail: S.mail, seuil: S.seuil, src: S.src, vue: S.vue })); } catch (e) {}
  }

  // ---------- Outils ----------
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function norm(s) { s = String(s || "").normalize("NFD"); var r = ""; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 768 || c > 879) r += s.charAt(i); } return r.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function chiffres(n) { var m = String(n).match(/\d+/); return m ? m[0] : ""; }
  function prefixe(n) { var m = String(n).toUpperCase().match(/^\s*(I{1,3})\s*-/); return m ? m[1] + "-" : ""; }
  function memeAmdt(a, b) { return chiffres(a) === chiffres(b) && (!prefixe(a) || !prefixe(b) || prefixe(a) === prefixe(b)); }
  function cSort(s) { s = norm(s); if (s.indexOf("adopt") === 0) return "bleu"; if (s.indexOf("rejet") === 0) return "brun"; return "gris"; }
  function cAvis(s) { s = norm(s); if (s.indexOf("fav") === 0) return "bleu"; if (s.indexOf("def") === 0) return "brun"; return "gris"; }
  function grp(s) { return s ? '<span class="g">' + esc(s) + "</span>" : ""; }
  function minutesParis(d) {
    var p = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d || new Date());
    var h = 0, m = 0; p.forEach(function (x) { if (x.type === "hour") h = +x.value; if (x.type === "minute") m = +x.value; });
    var t = h * 60 + m; return t < 360 ? t + 1440 : t;
  }
  function heure() { var d = new Date(); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function jourLib(j) { var d = new Date(+j.slice(0, 4), +j.slice(4, 6) - 1, +j.slice(6, 8)); return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); }

  // ---------- Relais ----------
  function api(params) {
    var u = new URL(C.relais);
    Object.keys(params).forEach(function (k) { if (params[k] != null && params[k] !== "") u.searchParams.set(k, params[k]); });
    return fetch(u.toString(), { redirect: "follow" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function ecrire(corps) {
    return fetch(C.relais, { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corps) })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function base() { return { src: S.src, liste: S.liste }; }

  // ---------- Chargements ----------
  function chargerEtat() {
    return api(Object.assign({ api: "etat" }, base())).then(function (v) {
      if (v.erreur) throw new Error(v.erreur);
      var changeTexte = !S.V || !S.V.texte || !v.texte || S.V.texte.url !== v.texte.url;
      var num = v.amendement ? v.amendement.numero : "";
      var changeAmdt = num !== S.dernierNumero;
      S.V = v; S.dernierNumero = num;
      $("maj").textContent = heure();
      $("maj").title = "Dernière mise à jour";
      $("maj").previousElementSibling.previousElementSibling.className = "pt" + (v.inactif ? " off" : "");
      rendreHaut();
      if (changeTexte || changeAmdt || !S.L || S.tick % 3 === 0) chargerListe();
      if (!S.R || S.tick % 15 === 0) chargerRythme(false);
      notifier();
    }).catch(function (e) {
      $("maj").textContent = "hors ligne (" + heure() + ")";
      if (!S.V) $("texte").innerHTML = '<p class="vide">Données indisponibles : ' + esc(e.message) + "</p>";
    });
  }
  function chargerListe() {
    return api(Object.assign({ api: "liste" }, base())).then(function (l) {
      if (l.erreur) { S.L = { erreur: l.erreur, items: [] }; } else { S.L = l; }
      S.etaCache = null;
      rendreHaut();
      if (S.vue === "derouleur" || S.vue === "bilan" || S.vue === "suivis") rendreVue(false);
      chargerFiches();
    }).catch(function () {});
  }
  function chargerRythme(rendre) {
    return api(Object.assign({ api: "rythme", rjour: S.rjour }, base())).then(function (r) {
      S.R = r; S.etaCache = null;
      rendreTuiles();
      if (S.vue === "rythme" || rendre) rendreVue(true);
    }).catch(function () {});
  }
  function chargerCalendrier() {
    return api({ api: "calendrier" }).then(function (c) { S.CAL = c; if (S.vue === "calendrier") rendreVue(true); }).catch(function () {});
  }
  // Fiches (avis, cosignataires, amendement de groupe, objet) des amendements visibles, par lots de 40.
  function chargerFiches() {
    if (S.chargeFiches || !S.L || !S.L.items || !S.L.items.length) return;
    var veut = [], cur = rangCourant();
    var debut = Math.max(0, (cur >= 0 ? cur : premierLibre()) - 5);
    for (var i = debut; i < S.L.items.length && veut.length < 45; i++) veut.push(S.L.items[i][0]);
    filtrees().slice(0, 60).forEach(function (i) { veut.push(S.L.items[i][0]); });
    S.L.items.forEach(function (o) { if (estSuivi(o) && !o[3]) veut.push(o[0]); });
    var manque = veut.filter(function (n, k) { return !(n in S.F) && veut.indexOf(n) === k; }).slice(0, 120);
    if (!manque.length) return;
    S.chargeFiches = true;
    var lots = []; for (var k = 0; k < manque.length; k += 40) lots.push(manque.slice(k, k + 40));
    var suite = function () {
      if (!lots.length) { S.chargeFiches = false; if (S.vue === "derouleur") majRangs(); return; }
      var lot = lots.shift();
      api(Object.assign({ api: "fiches", nums: lot.join(",") }, base())).then(function (r) {
        var f = (r && r.fiches) || {};
        lot.forEach(function (n) { S.F[n] = f[n] || null; });
        if (S.vue === "derouleur") majRangs();
        suite();
      }).catch(function () { S.chargeFiches = false; });
    };
    suite();
  }

  // ---------- Position, suivis, estimations ----------
  function rangCourant() {
    if (!S.L || !S.L.items) return -1;
    var num = S.V && S.V.amendement ? S.V.amendement.numero : S.L.courant;
    if (!num) return -1;
    for (var i = 0; i < S.L.items.length; i++) if (S.L.items[i][0] === num) return i;
    for (var j = 0; j < S.L.items.length; j++) if (memeAmdt(S.L.items[j][0], num)) return j;
    return -1;
  }
  function premierLibre() { if (!S.L || !S.L.items) return 0; for (var i = 0; i < S.L.items.length; i++) if (!S.L.items[i][3]) return i; return 0; }
  function estSuivi(o) {
    for (var k = 0; k < S.suivis.length; k++) {
      var s = S.suivis[k];
      if (s.t === "groupe" && o[6] === s.v) return true;
      if (s.t === "senateur" && (" " + norm(o[2]) + " ").indexOf(" " + norm(s.v) + " ") >= 0) return true;
      if (s.t === "amdt" && memeAmdt(o[0], s.v)) return true;
      if (s.t === "article") { var a = norm(o[1]), b = norm(s.v); if (a === b || a.indexOf(b + " ") === 0) return true; }
    }
    return false;
  }
  function rythme() {
    var R = S.R;
    if (R && R.stats) {
      if (R.enDirect && R.stats.derniereHeure) return { r: R.stats.derniereHeure, src: "dernière heure" };
      if (R.enDirect && R.stats.parHeure) return { r: R.stats.parHeure, src: "rythme du jour" };
      if (R.cumul && R.cumul.parHeure) return { r: R.cumul.parHeure, src: "moyenne du texte" };
    }
    return { r: C.rythmeParDefaut, src: "valeur par défaut" };
  }
  // Heure de passage estimée pour chaque amendement à venir (minutes Paris), hors suspensions habituelles.
  function estimations() {
    if (S.etaCache) return S.etaCache;
    var res = {}, L = S.L;
    if (!L || !L.items || !L.items.length) return res;
    var cur = rangCourant(), r = rythme().r, pas = 60 / Math.max(1, r);
    var susp = C.suspensions.map(function (x) { return [x[0] * 60, x[1] * 60]; }), fin = C.finDeSeance * 60;
    var t = minutesParis();
    // Séance pas encore ouverte : on part de l'heure d'ouverture annoncée (« À 11 heures… »).
    var e = S.V && S.V.etape;
    if (e && e.code === "attente") {
      var m = String(e.detail || "").match(/(\d{1,2}) h(?:eures?)?(?: (\d{2}))?/);
      if (m) t = Math.max(t, +m[1] * 60 + +(m[2] || 0));
    }
    S.departEstim = t;
    var depart = cur >= 0 ? cur + 1 : premierLibre();
    for (var i = depart; i < L.items.length; i++) {
      var o = L.items[i];
      if (o[3]) continue;
      if (/réservé jusqu/i.test(o[1])) { res[i] = "reserve"; continue; }
      susp.forEach(function (s) { if (t >= s[0] && t < s[1]) t = s[1]; });
      if (t >= fin) { res[i] = null; continue; }
      res[i] = t;
      t += pas;
    }
    S.etaCache = res;
    return res;
  }
  function etaTexte(v) { if (v === "reserve") return "réservé"; if (v == null) return "séance suivante"; return "vers " + G.hc(Math.round(v / 5) * 5); }

  // ---------- Haut de page ----------
  function rendreHaut() { rendreTexte(); rendreEtape(); rendreTuiles(); majAller(); }
  function rendreTexte() {
    var v = S.V, h = "";
    if (!v) return;
    if (!v.texte) { $("texte").innerHTML = '<p class="et">' + (S.src ? "En commission" : "Séance publique") + '</p><h1>Aucun texte en discussion aujourd’hui</h1>'; return; }
    h += '<p class="et">' + (S.src ? "En commission" : "Texte en discussion") + (v.force ? " · choisi à la main" : "") + "</p>";
    h += "<h1>" + esc(v.texte.titre) + "</h1>";
    h += '<div class="sous">' + esc([v.texte.detail, v.texte.nature, v.texte.lecture].filter(Boolean).join(" · ")) + "</div>";
    if (v.textes && v.textes.length > 1) {
      h += '<div class="choix" role="group" aria-label="Textes du jour"><button type="button" class="puce' + (S.liste ? "" : " on") + '" data-l="">Automatique</button>';
      v.textes.forEach(function (t) { h += '<button type="button" class="puce' + (S.liste === t.url ? " on" : "") + '" data-l="' + esc(t.url) + '">' + esc(t.detail || t.titre) + (t.numero ? " <small>· " + esc(t.numero) + "</small>" : "") + "</button>"; });
      h += "</div>";
    }
    $("texte").innerHTML = h;
    $("texte").className = "carte bloc-texte";
  }
  function rendreEtape() {
    var v = S.V, e = v && v.etape, a = v && v.amendement, h = "";
    if (!v) return;
    if (e) {
      h += '<div class="etape"><p class="et">Étape en cours · ' + esc(e.depuis || "") + '</p><div class="etl">' + esc(e.libelle || "") + "</div>";
      if (e.detail) h += '<div class="pet">' + esc(e.detail) + "</div>";
      var vg = e.vote || (e.dernierScrutin && e.dernierScrutin.vote);
      if (e.vote && e.vote.pour != null) h += "<div><b>" + esc(e.vote.conclusion || e.vote.resultat) + "</b> · pour " + e.vote.pour + ", contre " + e.vote.contre + (e.vote.abstention != null ? ", abst. " + e.vote.abstention : "") + "</div>";
      if (e.dernierScrutin && !(e.vote && e.vote.num === e.dernierScrutin.num)) h += '<div class="pet">Dernier scrutin public : <a href="' + esc(e.dernierScrutin.url) + '" target="_blank" rel="noopener">n° ' + e.dernierScrutin.num + "</a> " + esc(e.dernierScrutin.objet) + ' · <b class="' + cSort(e.dernierScrutin.resultat) + '">' + esc(e.dernierScrutin.resultat) + "</b></div>";
      if (vg && vg.groupes && vg.groupes.length) h += '<details><summary>Vote par groupe (scrutin n° ' + vg.num + ')</summary><div class="defile"><table class="bil"><thead><tr><th>Groupe</th><th>Pour</th><th>Contre</th><th>Abst.</th><th>NPPV</th></tr></thead><tbody>' + vg.groupes.map(function (g) { return "<tr><td>" + esc(g[0]) + '</td><td class="bleu">' + g[2] + '</td><td class="brun">' + g[3] + "</td><td>" + g[4] + "</td><td>" + g[5] + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
      if (e.orateurs && e.orateurs.length) h += "<details><summary>Orateurs inscrits · " + esc(e.titreOrateurs) + " (" + e.orateurs.length + ")</summary><ul class=\"liste-s\">" + e.orateurs.map(function (o) { return "<li><span>" + esc(o[0]) + " " + (o[1] && o[1].length < 12 ? grp(o[1]) : "<small>" + esc(o[1]) + "</small>") + '</span><span class="pet">' + esc(o[2]) + "</span></li>"; }).join("") + "</ul></details>";
      if (e.prochain) h += '<div class="pet">Ensuite : ' + esc(e.prochain) + "</div>";
      if (e.bandeau) h += '<div class="pet">Bandeau du Sénat : ' + esc(e.bandeau) + "</div>";
      h += "</div>";
    }
    if (a && (!e || e.code === "articles")) {
      h += '<div class="carte" style="margin-top:8px"><p class="et">En discussion · ' + esc(a.depuis || "") + "</p>";
      h += '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><b style="font-size:26px;color:var(--accent)">' + esc(a.numero) + "</b><b>" + esc(a.subdivision || "") + (a.alinea ? " · " + esc(a.alinea) : "") + "</b></div>";
      h += '<div class="qui" style="margin-top:4px"><b>' + esc(a.auteurs || a.auteur || "") + "</b>" + grp(a.groupe) + (a.commune ? "<i>· discussion commune</i>" : "") + "</div>";
      h += '<div class="pet" style="margin-top:6px">Commission : <b class="' + cAvis(a.avisCommission) + '">' + esc(a.avisCommission || "—") + '</b> · Gouvernement : <b class="' + cAvis(a.avisGouvernement) + '">' + esc(a.avisGouvernement || "—") + "</b></div>";
      h += '<div class="choix"><a class="bt p" href="' + esc(a.url) + '" target="_blank" rel="noopener">Amendement complet</a>' + (a.texteUrl ? '<a class="bt" href="' + esc(a.texteUrl) + '" target="_blank" rel="noopener">Texte de l’article</a>' : "") + "</div>";
      if (v.inactif) h += '<div class="alerte" style="margin-top:8px">Aucun changement depuis ' + v.inactifMin + " min : séance probablement suspendue.</div>";
      h += "</div>";
    }
    $("etape").innerHTML = h;
  }
  function rendreTuiles() {
    var L = S.L, h = "";
    if (!L || !L.items || !L.items.length) { $("tuiles").innerHTML = ""; return; }
    var tot = L.items.length, ex = 0, ad = 0, rj = 0;
    L.items.forEach(function (o) { if (o[3]) { ex++; var s = norm(o[3]); if (s.indexOf("adopt") === 0) ad++; else if (s.indexOf("rejet") === 0) rj++; } });
    var ry = rythme(), eta = estimations(), cur = rangCourant(), finArt = null, art = cur >= 0 ? L.items[cur][1] : null;
    if (art) for (var i = cur + 1; i < L.items.length && L.items[i][1] === art; i++) if (typeof eta[i] === "number") finArt = eta[i];
    h += '<div class="tuile"><small>Amendements</small><b>' + tot + "</b><span>" + (tot - ex) + " à examiner</span></div>";
    h += '<div class="tuile"><small>Examinés</small><b>' + ex + "</b><span>" + ad + " adoptés · " + rj + ' rejetés</span><div class="barre"><i style="width:' + Math.round(100 * ex / tot) + '%"></i></div></div>';
    h += '<div class="tuile"><small>Rythme</small><b>' + String(ry.r).replace(".", ",") + " <i>/ h</i></b><span>" + esc(ry.src) + "</span></div>";
    if (art) h += '<div class="tuile"><small>Fin estimée de l’article</small><b>' + (finArt != null ? G.hc(Math.round((finArt + 60 / ry.r) / 5) * 5) : "—") + "</b><span>" + esc(art) + "</span></div>";
    $("tuiles").innerHTML = h;
  }
  function majAller() {
    var b = $("aller"), cur = rangCourant();
    b.hidden = !(S.vue === "derouleur" && cur >= 0);
  }

  // ---------- Vues ----------
  function rendreVue(force) {
    document.querySelectorAll(".onglets button").forEach(function (b) { b.className = b.getAttribute("data-v") === S.vue ? "on" : ""; });
    majAller();
    if (S.vue === "derouleur") return vueDerouleur(force);
    if (S.vue === "rythme") return vueRythme();
    if (S.vue === "bilan") return vueBilan();
    if (S.vue === "calendrier") return vueCalendrier();
    if (S.vue === "suivis") return vueSuivis(force);
  }

  // --- Dérouleur ---
  function filtrees() {
    if (!S.L || !S.L.items) return [];
    var f = S.filtres, q = norm(f.q), cur = rangCourant(), res = [];
    S.L.items.forEach(function (o, i) {
      if (f.art && o[1] !== f.art) return;
      if (f.grp && (o[6] || "Sans groupe") !== f.grp) return;
      if (f.statut === "avenir" && (o[3] || i < cur)) return;
      if (f.statut === "examines" && !o[3]) return;
      if (f.statut === "adoptes" && cSort(o[3]) !== "bleu") return;
      if (f.statut === "rejetes" && cSort(o[3]) !== "brun") return;
      if (f.statut === "suivis" && !estSuivi(o)) return;
      if (q && (" " + norm(o[0] + " " + o[2] + " " + (o[6] || "") + " " + o[1]) + " ").indexOf(q) < 0) return;
      res.push(i);
    });
    return res;
  }
  function vueDerouleur(force) {
    var L = S.L, zone = $("vue");
    if (!L) { zone.innerHTML = '<p class="vide">Chargement de la liste…</p>'; return; }
    if (L.erreur || !L.items.length) { zone.innerHTML = '<p class="vide">' + esc(L.erreur || "Aucun amendement dans cette liste.") + "</p>"; return; }
    if (force || !$("rangs") || zone.getAttribute("data-idtxt") !== L.url) {
      var arts = [], grps = {};
      L.items.forEach(function (o) { if (arts.indexOf(o[1]) < 0) arts.push(o[1]); var g = o[6] || "Sans groupe"; grps[g] = (grps[g] || 0) + 1; });
      var h = '<div class="filtres">';
      h += '<label>Article<select id="f-art"><option value="">Tous les articles</option>' + arts.map(function (a) { return '<option value="' + esc(a) + '"' + (S.filtres.art === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select></label>";
      h += '<label>Groupe<select id="f-grp"><option value="">Tous les groupes</option>' + Object.keys(grps).sort().map(function (g) { return '<option value="' + esc(g) + '"' + (S.filtres.grp === g ? " selected" : "") + ">" + esc(g) + " (" + grps[g] + ")</option>"; }).join("") + "</select></label>";
      h += '<label>Statut<select id="f-st">' + [["avenir", "À venir"], ["", "Tous"], ["examines", "Examinés"], ["adoptes", "Adoptés"], ["rejetes", "Rejetés"], ["suivis", "Mes suivis"]].map(function (x) { return '<option value="' + x[0] + '"' + (S.filtres.statut === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></label>";
      h += '<label style="flex:2 1 220px">Recherche<input type="search" id="f-q" placeholder="N°, sénateur, groupe, article" value="' + esc(S.filtres.q) + '"></label></div>';
      h += '<div id="estim"></div>';
      h += '<div class="tableau"><div class="entete-tab"><span>N°</span><span>Auteur</span><span>Groupe</span><span>Commission</span><span>Gouvernement</span><span>Sort</span></div><div class="rangs" id="rangs"></div></div>';
      zone.innerHTML = h;
      zone.setAttribute("data-idtxt", L.url);
      ["f-art", "f-grp", "f-st"].forEach(function (id) { $(id).addEventListener("change", function () { S.filtres.art = $("f-art").value; S.filtres.grp = $("f-grp").value; S.filtres.statut = $("f-st").value; majRangs(); chargerFiches(); }); });
      var tq; $("f-q").addEventListener("input", function () { clearTimeout(tq); tq = setTimeout(function () { S.filtres.q = $("f-q").value; majRangs(); chargerFiches(); }, 200); });
    }
    majRangs();
  }
  function ligneRang(o, i, cur, eta, comptesFil) {
    var f = S.F[o[0]], suivi = estSuivi(o), cls = "rang";
    if (i === cur) cls += " cur"; if (suivi) cls += " suivi"; if (o[5]) cls += " dc";
    var lien = S.L.dossier + "Amdt_" + o[0].split(" ")[0] + ".html";
    var h = '<div class="' + cls + '"' + (i === cur ? ' id="courant"' : "") + ">";
    h += '<span class="num">' + (suivi ? '<span class="etoile" aria-label="suivi">★</span> ' : "") + '<a href="' + esc(lien) + '" target="_blank" rel="noopener">' + esc(o[0]) + "</a></span>";
    h += '<span class="qui"><b>' + esc(o[2]) + "</b>" + (f && f.cosign ? '<span class="cos">+' + f.cosign + "</span>" : "") + (f && f.groupe ? '<span class="g amdgrp">AMDT GROUPE</span>' : "") + '<span class="mob">' + grp(o[6]) + "</span>"
      + (o[4] ? "<i>" + esc(o[4]) + "</i>" : "") + (o[5] && comptesFil[o[5]] > 1 ? "<i>· discussion commune (" + comptesFil[o[5]] + ")</i>" : "")
      + (f && f.objet ? '<button type="button" class="objet-b" data-obj="' + i + '" aria-expanded="' + (S.ouverts[i] ? "true" : "false") + '">Objet</button>' : "") + "</span>";
    h += '<span class="grp">' + grp(o[6]) + "</span>";
    var av = function (x, lab, c) { return '<span class="avis ' + c + " " + (f ? cAvis(x) : "gris") + '"><span class="lab">' + lab + " </span>" + (f === undefined ? "…" : esc(x || "—")) + "</span>"; };
    h += '<span class="avis-l">' + av(f && f.c, "C :", "avc") + av(f && f.g, "G :", "avg") + "</span>";
    var sort = i === cur ? '<span class="acc">En cours</span>' : o[3] ? '<span class="' + cSort(o[3]) + '">' + esc(o[3]) + "</span>" : '<span class="eta">' + (i in eta ? etaTexte(eta[i]) : "à examiner") + "</span>";
    h += '<span class="sort">' + sort + "</span>";
    if (S.ouverts[i] && f && f.objet) h += '<div class="objet">' + esc(f.objet) + "</div>";
    return h + "</div>";
  }
  function majRangs() {
    var L = S.L, box = $("rangs");
    if (!box || !L || !L.items) return;
    var cur = rangCourant(), eta = estimations(), idx = filtrees(), comptesFil = {};
    L.items.forEach(function (o) { if (o[5]) comptesFil[o[5]] = (comptesFil[o[5]] || 0) + 1; });
    var h = "", art = null, avant = [], courant = [], apres = [];
    idx.forEach(function (i) { (i < cur || (cur < 0 && L.items[i][3]) ? avant : i === cur ? courant : apres).push(i); });
    var sections = [];
    if (avant.length) sections.push(["Déjà examinés · " + avant.length, S.voirExamines || S.filtres.statut === "examines" || S.filtres.statut === "adoptes" || S.filtres.statut === "rejetes" ? avant : avant.slice(-8), avant.length > 8 && S.filtres.statut !== "examines" && S.filtres.statut !== "adoptes" && S.filtres.statut !== "rejetes"]);
    if (courant.length) sections.push(["En cours", courant, false]);
    if (apres.length) sections.push(["À venir · " + apres.length, apres, false]);
    if (!sections.length) h = '<p class="vide" style="padding:12px">Aucun amendement ne correspond.</p>';
    sections.forEach(function (sec) {
      h += '<div class="sect"><span>' + sec[0] + "</span>" + (sec[2] ? '<button type="button" id="b-exam">' + (S.voirExamines ? "Masquer" : "Tout afficher") + "</button>" : "") + "</div>";
      art = null;
      sec[1].forEach(function (i) {
        var o = L.items[i];
        if (o[1] !== art) {
          art = o[1];
          var reste = 0, finA = null;
          for (var k = i; k < L.items.length && L.items[k][1] === art; k++) { if (!L.items[k][3]) { reste++; if (typeof eta[k] === "number") finA = eta[k]; } }
          var info = (L.articles || []).filter(function (a) { return a.nom && norm(art).indexOf(norm(a.nom)) === 0; })[0];
          h += '<div class="art"><span>' + esc(art) + (info && info.texteUrl ? ' · <a href="' + esc(info.texteUrl) + '" target="_blank" rel="noopener">texte</a>' : "") + (info && info.orateurs && info.orateurs.length ? " · " + info.orateurs.length + " orateur" + (info.orateurs.length > 1 ? "s" : "") : "") + "</span><span>" + (reste ? reste + " restant" + (reste > 1 ? "s" : "") + (finA != null ? " · fin vers " + G.hc(Math.round(finA / 5) * 5) : "") : "terminé") + "</span></div>";
        }
        h += ligneRang(o, i, cur, eta, comptesFil);
      });
    });
    box.innerHTML = h;
    var be = $("b-exam"); if (be) be.addEventListener("click", function () { S.voirExamines = !S.voirExamines; majRangs(); });
    var ry = rythme();
    var est = $("estim");
    var dep = S.departEstim != null && S.departEstim > minutesParis() + 1 ? "à partir de l’ouverture de la séance (" + G.hc(S.departEstim) + ")" : "à partir de maintenant";
    if (est) est.innerHTML = '<p class="pet" style="margin:8px 2px">Heures de passage estimées ' + dep + ', au rythme de <b>' + String(ry.r).replace(".", ",") + " amendements par heure</b> (" + esc(ry.src) + "), hors suspensions de 13 h à 14 h 30 et de 20 h à 21 h 30. Estimation indicative.</p>";
  }

  // --- Rythme ---
  function tuile(lib, val, sous) { return '<div class="tuile"><small>' + esc(lib) + "</small><b>" + val + "</b>" + (sous ? "<span>" + sous + "</span>" : "") + "</div>"; }
  function vueRythme() {
    var R = S.R, zone = $("vue");
    zone.removeAttribute("data-idtxt");
    if (!R) { zone.innerHTML = '<p class="vide">Chargement du rythme…</p>'; return; }
    if (R.erreur) { zone.innerHTML = '<p class="vide">Rythme indisponible : ' + esc(R.erreur) + "</p>"; return; }
    var s = R.stats, h = "";
    if (R.jours && R.jours.length > 1) h += '<div class="choix" role="group" aria-label="Jour de séance">' + R.jours.map(function (j) { return '<button type="button" class="puce' + (j.jour === R.jour ? " on" : "") + '" data-rj="' + j.jour + '">' + esc(j.libelle) + "</button>"; }).join("") + "</div>";
    if (!s.examines) { zone.innerHTML = h + '<p class="vide" style="margin-top:10px">Aucun amendement examiné relevé ' + (R.enDirect ? "aujourd’hui" : "ce jour-là") + ".</p>"; return; }
    h += '<div class="tuiles" style="margin-top:10px">' + tuile("Amendements examinés", s.examines, R.enDirect ? "aujourd’hui" : "ce jour-là") + tuile("Temps de séance effectif", G.duree(s.minutesEffectives), "hors suspensions")
      + tuile("Rythme moyen", String(s.parHeure).replace(".", ",") + " <i>/ h</i>", s.derniereHeure != null ? "dernière heure : " + String(s.derniereHeure).replace(".", ",") + " / h" : "")
      + (R.projection ? tuile("Restant à examiner", R.restants, "≈ " + String(R.projection.heures).replace(".", ",") + " h au " + esc(R.projection.source)) : "") + "</div>";
    if (R.finEtat) h += '<p class="pet">' + (R.finEtat.type === "levee" ? "Séance levée à " + G.hm(R.finEtat.m) + " (compte rendu)." : R.finEtat.type === "fin probable" ? "Dernier vote relevé à " + G.hm(R.finEtat.m) + "." : "Aucun vote depuis " + R.finEtat.depuis + " min.") + "</p>";
    h += '<p class="et" style="margin-top:12px">Progression au fil de la séance</p><div class="graph" id="g1"></div>';
    if (R.suspensions.length) h += '<div class="leg2"><span><i class="sw susp"></i>Suspension' + (R.cra ? " (compte rendu)" : " (détectée)") + "</span></div>";
    h += '<p class="et" style="margin-top:12px">Amendements examinés par demi-heure</p><div class="graph" id="g2"></div>';
    h += '<p class="et" style="margin-top:12px">Temps passé par article</p><div class="graph" id="g3"></div>';
    h += '<div class="deux" style="margin-top:12px"><div><p class="et">Discussions les plus longues</p><div class="tableau"><ul class="liste-s">' + (R.lents.length ? R.lents.map(function (b) { return "<li><span><b>" + esc(b.nums.slice(0, 3).join(", ") + (b.nums.length > 3 ? "…" : "")) + "</b><small>" + esc([b.article, b.auteur + (b.groupe ? " (" + b.groupe + ")" : ""), "à " + G.hm(b.fin)].filter(Boolean).join(" · ")) + '</small></span><span class="acc">' + G.duree(b.duree) + "</span></li>"; }).join("") : '<li><span class="pet">Aucune discussion de plus de 5 min.</span></li>') + "</ul></div></div>";
    h += '<div><p class="et">Séries balayées</p><div class="tableau"><ul class="liste-s">' + (R.rapides.length ? R.rapides.map(function (r) { return "<li><span><b>" + r.n + " amendements</b><small>" + esc(r.articles.join(", ")) + '</small></span><span class="pet">' + G.hm(r.debut != null ? r.debut : r.fin) + " – " + G.hm(r.fin) + "</span></li>"; }).join("") : '<li><span class="pet">Aucune série rapide relevée.</span></li>') + "</ul></div></div></div>";
    zone.innerHTML = h;
    G.courbe($("g1"), R); G.colonnes($("g2"), R); G.articles($("g3"), R);
  }

  // --- Bilan ---
  function vueBilan() {
    var L = S.L, zone = $("vue");
    zone.removeAttribute("data-idtxt");
    if (!L || !L.items || !L.items.length) { zone.innerHTML = '<p class="vide">Bilan indisponible.</p>'; return; }
    var cumul = function (cle) {
      var m = {};
      L.items.forEach(function (o) {
        var k = cle(o), b = m[k] || (m[k] = { k: k, total: 0, ad: 0, rj: 0, au: 0, re: 0 }), s = norm(o[3]);
        b.total++; if (!s) b.re++; else if (s.indexOf("adopt") === 0) b.ad++; else if (s.indexOf("rejet") === 0) b.rj++; else b.au++;
      });
      return Object.keys(m).map(function (k) { return m[k]; });
    };
    var table = function (titre, lignes, id) {
      return '<div><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><p class="et">' + titre + '</p><button type="button" class="bt" data-copie="' + id + '">Copier pour Excel</button></div><div class="tableau defile"><table class="bil" id="' + id + '"><thead><tr><th></th><th>Total</th><th>Adoptés</th><th>Rejetés</th><th>Autres</th><th>Restants</th></tr></thead><tbody>'
        + lignes.map(function (b) { return "<tr><td>" + esc(b.k) + "</td><td>" + b.total + '</td><td class="bleu">' + b.ad + '</td><td class="brun">' + b.rj + "</td><td>" + b.au + "</td><td>" + b.re + "</td></tr>"; }).join("") + "</tbody></table></div></div>";
    };
    var parG = cumul(function (o) { return o[6] || "Sans groupe"; }).sort(function (a, b) { return b.total - a.total; });
    var ordreArt = []; L.items.forEach(function (o) { if (ordreArt.indexOf(o[1]) < 0) ordreArt.push(o[1]); });
    var parA = cumul(function (o) { return o[1]; }).sort(function (a, b) { return ordreArt.indexOf(a.k) - ordreArt.indexOf(b.k); });
    zone.innerHTML = '<div class="deux">' + table("Bilan par groupe (premier signataire)", parG, "t-grp") + table("Bilan par article", parA, "t-art") + "</div>";
  }

  // --- Calendrier ---
  function vueCalendrier() {
    var zone = $("vue"), cal = S.CAL;
    zone.removeAttribute("data-idtxt");
    if (!cal) { zone.innerHTML = '<p class="vide">Chargement du calendrier…</p>'; chargerCalendrier(); return; }
    var auj = cal.aujourdhui, seances = {}, enreg = {};
    cal.aVenir.forEach(function (j) { seances[j.jour] = j; });
    cal.enregistres.forEach(function (j) { enreg[j] = 1; });
    if (!S.calMois) S.calMois = auj.slice(0, 6);
    var an = +S.calMois.slice(0, 4), mo = +S.calMois.slice(4, 6) - 1;
    var premier = new Date(an, mo, 1), decal = (premier.getDay() + 6) % 7, nbj = new Date(an, mo + 1, 0).getDate();
    var titre = premier.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    var h = '<div class="carte"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><button type="button" class="bt" data-mois="-1" aria-label="Mois précédent">‹</button><b style="text-transform:capitalize">' + esc(titre) + '</b><button type="button" class="bt" data-mois="1" aria-label="Mois suivant">›</button></div><div class="cal">';
    ["LU", "MA", "ME", "JE", "VE", "SA", "DI"].forEach(function (d) { h += '<span class="jl">' + d + "</span>"; });
    for (var k = 0; k < decal; k++) h += '<span class="hors"></span>';
    for (var d = 1; d <= nbj; d++) {
      var j = an + ("0" + (mo + 1)).slice(-2) + ("0" + d).slice(-2), cls = [];
      if (seances[j]) cls.push("seance"); if (enreg[j]) cls.push("enreg"); if (j === auj) cls.push("auj"); if (S.calSel === j) cls.push("sel");
      h += '<button type="button" class="' + cls.join(" ") + '" data-jour="' + j + '">' + d + "</button>";
    }
    h += '</div><div class="leg2"><span><i class="sw" style="background:var(--accent)"></i>aujourd’hui</span><span><i class="sw" style="border-color:var(--bord)"></i>séance prévue</span><span><i class="sw" style="box-shadow:inset 0 -3px 0 var(--bleu)"></i>rythme enregistré</span></div></div>';
    var sel = S.calSel || auj;
    h += '<div class="carte" style="margin-top:10px"><p class="et">' + esc(jourLib(sel)) + "</p>";
    if (seances[sel]) h += seances[sel].creneaux.map(function (c) { return '<div style="margin-top:8px"><b>' + esc(c.titre) + '</b><ul style="margin:4px 0 0;padding-left:18px">' + c.points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>"; }).join("");
    else h += '<p class="pet">Pas de séance prévue à l’ordre du jour publié.</p>';
    if (enreg[sel]) h += '<div class="choix"><button type="button" class="bt p" data-rythme="' + sel + '">Voir le rythme de ce jour</button></div>';
    zone.innerHTML = h + "</div>";
  }

  // --- Mes suivis ---
  function vueSuivis(force) {
    var zone = $("vue"), L = S.L;
    zone.removeAttribute("data-idtxt");
    if (force || !$("s-form")) {
      var auteurs = [], arts = [], grps = [];
      if (L && L.items) L.items.forEach(function (o) {
        var nom = o[2].replace(/^(M\.|Mme|MM\.|Mmes)\s+/, ""); if (nom && auteurs.indexOf(nom) < 0) auteurs.push(nom);
        if (arts.indexOf(o[1]) < 0) arts.push(o[1]); if (o[6] && grps.indexOf(o[6]) < 0) grps.push(o[6]);
      });
      var h = '<div class="carte" id="s-form"><p class="et">Ajouter un suivi</p><div class="ligne-form" style="margin-top:8px">';
      h += '<label class="pet">Type<select id="s-type"><option value="senateur">Sénateur</option><option value="groupe">Groupe</option><option value="amdt">Amendement</option><option value="article">Article</option></select></label>';
      h += '<label class="pet">Valeur<input type="text" id="s-val" list="s-liste" placeholder="ex. : GACQUERRE, UCI, I-1990, Article 7"></label><button type="button" class="bt p" id="s-ajout">Ajouter</button></div>';
      h += '<datalist id="s-liste">' + auteurs.sort().concat(grps.sort(), arts).map(function (x) { return '<option value="' + esc(x) + '"></option>'; }).join("") + "</datalist>";
      h += '<div class="chips" id="s-chips" style="margin-top:10px"></div></div>';
      h += '<div class="carte" style="margin-top:10px"><p class="et">Alertes</p><p class="pet">Sur cet appareil, l’application vous prévient quand un amendement suivi approche, tant qu’elle est ouverte. Pour être prévenu application fermée, indiquez une adresse mail.</p>';
      h += '<div class="choix"><button type="button" class="bt" id="s-notif">Activer les notifications</button></div>';
      h += '<div class="ligne-form" style="margin-top:10px"><label class="pet">Adresse mail<input type="email" id="s-mail" value="' + esc(S.mail) + '" placeholder="facultatif"></label><label class="pet" style="flex:0 0 140px">Prévenir à<input type="number" id="s-seuil" min="1" max="100" value="' + S.seuil + '"></label><button type="button" class="bt p" id="s-enr">Enregistrer les alertes mail</button></div><p class="pet" id="s-etat"></p></div>';
      h += '<div style="margin-top:10px"><p class="et">Prochains amendements suivis</p><div class="tableau"><ul class="liste-s" id="s-prochains"></ul></div></div>';
      zone.innerHTML = h;
      $("s-ajout").addEventListener("click", function () {
        var v = $("s-val").value.trim(), t = $("s-type").value; if (!v) return;
        if (t === "senateur") v = v.toUpperCase();
        if (!S.suivis.some(function (s) { return s.t === t && s.v === v; })) S.suivis.push({ t: t, v: v });
        $("s-val").value = ""; sauver(); S.etaCache = null; majSuivis(); chargerFiches();
      });
      $("s-notif").addEventListener("click", function () {
        if (!("Notification" in window)) { $("s-etat").textContent = "Les notifications ne sont pas disponibles sur ce navigateur. Sur iPhone, installez d’abord l’application sur l’écran d’accueil."; return; }
        Notification.requestPermission().then(function (r) { $("s-etat").textContent = r === "granted" ? "Notifications activées sur cet appareil." : "Notifications refusées."; });
      });
      $("s-enr").addEventListener("click", function () {
        S.mail = $("s-mail").value.trim(); S.seuil = +$("s-seuil").value || 10;
        if (!S.profil) S.profil = "app-" + Math.random().toString(36).slice(2, 10);
        sauver();
        var cibles = S.suivis.map(function (s) { return s.t === "article" ? s.v.replace(/^Article/i, "article") : s.v; }).join("\n");
        $("s-etat").textContent = "Enregistrement…";
        ecrire({ action: "suivi", profil: S.profil, src: S.src, cibles: cibles, seuil: S.seuil, mail: S.mail }).then(function (r) {
          $("s-etat").textContent = r && r.erreur ? "Échec : " + r.erreur : S.mail ? "Alertes mail enregistrées pour " + S.mail + "." : "Suivis enregistrés (sans mail).";
        }).catch(function (e) { $("s-etat").textContent = "Échec : " + e.message; });
      });
    }
    majSuivis();
  }
  function majSuivis() {
    var ch = $("s-chips"), pr = $("s-prochains");
    if (!ch) return;
    var lib = { senateur: "Sénateur", groupe: "Groupe", amdt: "Amdt", article: "" };
    ch.innerHTML = S.suivis.length ? S.suivis.map(function (s, k) { return '<span class="chip">' + esc((lib[s.t] ? lib[s.t] + " " : "") + s.v) + '<button type="button" data-suppr="' + k + '" aria-label="Retirer">×</button></span>'; }).join("") : '<span class="pet">Aucun suivi pour l’instant.</span>';
    var L = S.L;
    if (!pr || !L || !L.items) return;
    var cur = rangCourant(), eta = estimations(), lignes = [], dist = 0;
    for (var i = Math.max(0, cur); i < L.items.length && lignes.length < 30; i++) {
      var o = L.items[i];
      if (o[3]) continue;
      if (estSuivi(o)) lignes.push("<li><span><b>" + esc(o[0]) + "</b> " + grp(o[6]) + "<small>" + esc(o[1] + " · " + o[2]) + '</small></span><span class="' + (i === cur ? "acc" : dist <= S.seuil ? "acc" : "pet") + '">' + (i === cur ? "en discussion" : "dans " + dist + " · " + etaTexte(eta[i])) + "</span></li>");
      if (i > cur) dist++;
    }
    pr.innerHTML = lignes.length ? lignes.join("") : '<li><span class="pet">Aucun amendement suivi à venir dans ce texte.</span></li>';
  }
  // Notifications locales (application ouverte), une fois par amendement et par niveau.
  function notifier() {
    if (!("Notification" in window) || Notification.permission !== "granted" || !S.L || !S.L.items || !S.suivis.length) return;
    var cur = rangCourant(), dist = 0, deja = {};
    try { deja = JSON.parse(localStorage.getItem("seance-notifs") || "{}"); } catch (e) {}
    for (var i = Math.max(0, cur); i < S.L.items.length && dist <= S.seuil; i++) {
      var o = S.L.items[i];
      if (o[3]) continue;
      if (estSuivi(o)) {
        var niveau = i === cur ? 2 : 1, cle = o[0];
        if ((deja[cle] || 0) < niveau) {
          deja[cle] = niveau;
          try { new Notification(niveau === 2 ? "En discussion : " + o[0] : o[0] + " dans " + dist + " amendements", { body: o[1] + " · " + o[2], tag: cle }); } catch (e) {}
        }
      }
      if (i > cur) dist++;
    }
    try { localStorage.setItem("seance-notifs", JSON.stringify(deja)); } catch (e) {}
  }

  // ---------- Événements ----------
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("button, a") : null;
    if (!t) return;
    if (t.hasAttribute("data-v")) { S.vue = t.getAttribute("data-v"); sauver(); rendreVue(true); if (S.vue === "rythme" && !S.R) chargerRythme(true); if (S.vue === "calendrier" && !S.CAL) chargerCalendrier(); return; }
    if (t.hasAttribute("data-l")) { S.liste = t.getAttribute("data-l"); S.L = null; S.F = {}; S.R = null; chargerEtat(); rendreVue(true); return; }
    if (t.hasAttribute("data-obj")) { var i = t.getAttribute("data-obj"); S.ouverts[i] = !S.ouverts[i]; majRangs(); return; }
    if (t.hasAttribute("data-rj")) { S.rjour = t.getAttribute("data-rj"); chargerRythme(true); return; }
    if (t.hasAttribute("data-jour")) { S.calSel = t.getAttribute("data-jour"); vueCalendrier(); return; }
    if (t.hasAttribute("data-mois")) { var d = new Date(+S.calMois.slice(0, 4), +S.calMois.slice(4, 6) - 1 + (+t.getAttribute("data-mois")), 1); S.calMois = d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2); vueCalendrier(); return; }
    if (t.hasAttribute("data-rythme")) { S.rjour = t.getAttribute("data-rythme"); S.vue = "rythme"; chargerRythme(true); rendreVue(true); return; }
    if (t.hasAttribute("data-suppr")) { S.suivis.splice(+t.getAttribute("data-suppr"), 1); sauver(); S.etaCache = null; majSuivis(); return; }
    if (t.hasAttribute("data-copie")) {
      var tab = $(t.getAttribute("data-copie")), txt = Array.prototype.map.call(tab.rows, function (r) { return Array.prototype.map.call(r.cells, function (c) { return c.textContent; }).join("\t"); }).join("\n");
      var ok = function () { t.textContent = "Copié"; };
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, function () {}); return;
    }
    if (t.id === "aller") { var c = $("courant"); if (c) c.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    if (t.id === "b-source") { S.src = S.src ? "" : "com"; S.liste = ""; S.L = null; S.F = {}; S.R = null; t.textContent = S.src ? "Séance" : "Commission"; sauver(); chargerEtat(); rendreVue(true); return; }
  });
  window.addEventListener("resize", function () { if (S.vue === "rythme" && S.R) { G.courbe($("g1"), S.R); G.colonnes($("g2"), S.R); G.articles($("g3"), S.R); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) chargerEtat(); });

  // ---------- Démarrage ----------
  $("b-source").textContent = S.src ? "Séance" : "Commission";
  rendreVue(true);
  chargerEtat();
  chargerCalendrier();
  setInterval(function () { if (!document.hidden) { S.tick++; S.etaCache = null; chargerEtat(); } }, C.rafraichissement * 1000);
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(function () {});
})();
