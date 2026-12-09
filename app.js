// Le Plateau — suivi de la séance publique du Sénat (outil non officiel, sans dépendance).
// Lit le relais Google Apps Script (adresse dans config.js) et les flux publics du Sénat.
"use strict";
// ===================== Réglages (config.js) =====================
const C = Object.assign({ rafraichissement: 20, rythmeParDefaut: 25, suspensions: [[13, 14.5], [20, 21.5]], finDeSeance: 24.5 }, window.CONFIG || {});
const API = C.relais;
const PROFIL = "";                      // profil lu par défaut : profil commun du relais
const TICK_SECONDS = C.rafraichissement; // flux du Sénat (texte en séance)
const SLOW_EVERY = 3;                   // relais, direct vidéo et autres textes : tous les 3 tours
// ================================================================

const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const unent = s => { const t = document.createElement("textarea"); t.innerHTML = String(s ?? ""); return t.value.replace(/ /g, " "); };
const isObj = v => v && typeof v === "object" && !Array.isArray(v);
const plural = (n, s, p) => `${n} ${n == 1 ? s : (p || s + "s")}`;
const hm = t => { const d = new Date(t); return d.getHours() + " h " + String(d.getMinutes()).padStart(2, "0"); };
const dur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ICON = {
  check: '<svg class="lp-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  cross: '<svg class="lp-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
};
const GROUPES = { "CRCE-K":"Communiste Républicain Citoyen et Écologiste – Kanaky", "SER":"Socialiste, Écologiste et Républicain", "GEST":"Écologiste – Solidarité et Territoires", "UC":"Union Centriste", "INDEP":"Les Indépendants – République et Territoires", "RDSE":"Rassemblement Démocratique et Social Européen", "RDPI":"Rassemblement des démocrates, progressistes et indépendants", "LR":"Les Républicains", "NI":"Sénateurs non inscrits", "UCI":"Union Centriste et Indépendants", "UNT":"Union nationale pour les territoires" };

// ===================== Thème =====================
function applyTheme(t) {
  $("root").dataset.theme = t;
  document.documentElement.style.background = t === "dark" ? "#0F1626" : "#F3F4F1";
  $("ico-theme").innerHTML = t === "dark" ? ICON.sun : ICON.moon;
  $("btn-theme").setAttribute("aria-label", t === "dark" ? "Passer au thème Jour" : "Passer au thème Nuit");
}
let theme = localStorage.getItem("lp-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
applyTheme(theme);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", ev => { if (!localStorage.getItem("lp-theme")) { theme = ev.matches ? "dark" : "light"; applyTheme(theme); } });
$("btn-theme").onclick = () => { theme = theme === "dark" ? "light" : "dark"; localStorage.setItem("lp-theme", theme); applyTheme(theme); };

// ===================== État =====================
const st = {
  S: null,            // données du script Google
  lives: null,        // direct vidéo (videos.senat.fr)
  texts: {},          // idtxt -> { base, url, meta, live, courant, structure }
  errors: {},
  lastOk: 0,
  R: null, Rat: 0, Rbusy: false,   // rythme relevé par le script (?api=rythme)
  B: null, Bat: 0, Bbusy: false,   // bilan de tous les textes (?api=bilan)
  Ract: null, RactAt: 0,           // rythme du texte en séance (heures de passage)
  F: {}, Fbusy: false,             // fiches des amendements (avis, cosignataires, objet), par liste
  CAL: null, CALat: 0,             // calendrier (?api=calendrier)
  ph: null,                        // phase en cours
};
const ui = { view: "seance", derTxt: null, f: { art: "", grp: "", statut: "tous", q: "" }, showAll: false, open: {}, step: 60, win: "all", sel: null,
  rTxt: "", rJour: "", bTxt: "", calMois: null, calSel: null };

// ===================== Outils complémentaires =====================
const hm5 = t => hm(Math.round(t / 300000) * 300000);
const hmc = t => { const d = new Date(t), m = d.getMinutes(); return d.getHours() + " h" + (m ? " " + String(m).padStart(2, "0") : ""); };
const hDec = x => Math.floor(x) + " h" + (x % 1 ? " " + String(Math.round(x % 1 * 60)).padStart(2, "0") : "");
const chiffres = n => (String(n).match(/\d+/) || [""])[0];
const prefixe = n => { const m = String(n).toUpperCase().match(/^\s*(I{1,3})\s*-/); return m ? m[1] + "-" : ""; };
const memeAmdt = (a, b) => chiffres(a) === chiffres(b) && (!prefixe(a) || !prefixe(b) || prefixe(a) === prefixe(b));
const jourLib = j => new Date(+j.slice(0, 4), +j.slice(4, 6) - 1, +j.slice(6, 8)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

// ===================== Préférences (gardées sur l'appareil) =====================
// Même clé que l'ancienne application « Suivi de séance » : les suivis déjà saisis sont repris.
const P = (() => { try { return JSON.parse(localStorage.getItem("seance-prefs") || "{}") || {}; } catch (e) { return {}; } })();
P.suivis = Array.isArray(P.suivis) ? P.suivis : [];
if (!P.seuil) P.seuil = 10;
try { // anciens suivis locaux de la page Le Plateau (numéros d'amendement)
  JSON.parse(localStorage.getItem("lp-suivis") || "[]").forEach(v => { if (!P.suivis.some(s => s.t === "amdt" && memeAmdt(s.v, v))) P.suivis.push({ t: "amdt", v }); });
  localStorage.removeItem("lp-suivis");
} catch (e) {}
const savePrefs = () => { try { localStorage.setItem("seance-prefs", JSON.stringify(P)); } catch (e) {} };
const SUIVI_LIB = { senateur: "Sénateur", groupe: "Groupe", amdt: "Amdt", article: "" };
function estSuivi(a, g) {
  for (const s of P.suivis) {
    if (s.t === "groupe" && g && g === s.v) return true;
    if (s.t === "senateur" && (" " + nrm(unent(a.premierSignataire)) + " ").includes(" " + nrm(s.v) + " ")) return true;
    if (s.t === "amdt" && memeAmdt(a.amdnum, s.v)) return true;
    if (s.t === "article") { const x = nrm(a.sub), y = nrm(s.v); if (y && (x === y || x.startsWith(y + " "))) return true; }
  }
  return false;
}
// Minutes depuis minuit du jour de séance (format du script) → horodatage
const mToT = m => { const d = new Date(Date.now() - 6 * 3600000); d.setHours(0, 0, 0, 0); return d.getTime() + m * 60000; };
const fr1 = x => x == null ? "—" : String(Math.round(x * 10) / 10).replace(".", ",");

// Journal du jour (gardé dans le navigateur) : horodate les sorts et les changements de phase
const JKEY = "lp-journal-" + todayKey();
let J = JSON.parse(localStorage.getItem(JKEY) || "null") || { lastSeen: 0, sorts: {}, events: [], phase: null, liveSince: null, liveSeen: false, liveEnd: null };
const saveJ = () => { J.events = J.events.slice(-400); try { localStorage.setItem(JKEY, JSON.stringify(J)); } catch (e) {} };
for (const k of Object.keys(localStorage)) if (k.startsWith("lp-journal-") && k !== JKEY) localStorage.removeItem(k); // ménage des jours précédents
const addEvent = (type, label, detail) => { J.events.push({ t: Date.now(), type, label, detail: detail || "" }); };

// ===================== Accès réseau =====================
async function getText(url) {
  const r = await fetch(url + (url.includes("?") ? "&" : "?") + "_=" + Date.now(), { cache: "no-store" });
  if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
  const buf = await r.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); }
}
const getJSON = async url => JSON.parse(await getText(url));

// À partir de l'URL de liste de discussion : « liste_discussion_107219.html » ou « liste_discussion.html » (identifiant donné par le relais)
function textInfo(t) {
  const m = String((t && t.url) || "").match(/^(.*\/)liste_discussion(_(\d+))?\.html/);
  if (!m) return null;
  const S = st.S || {};
  const id = m[3] || t.idtxt || (S.texte && S.texte.url === t.url ? S.texte.idtxt : "");
  return id ? { base: m[1], id: String(id), struct: "liste_discussion" + (m[2] || "") + ".json" } : null;
}

async function loadScript() {
  const d = await getJSON(API + (PROFIL ? "?profil=" + encodeURIComponent(PROFIL) : ""));
  st.S = d;
  for (const t of d.textes || []) {
    const inf = textInfo(t); if (!inf) continue;
    st.texts[inf.id] = Object.assign(st.texts[inf.id] || {}, { id: inf.id, base: inf.base, struct: inf.struct, meta: t });
  }
}
async function loadLives() {
  st.lives = await getJSON("https://videos.senat.fr/senat_lives.json");
}
const postJSON = (body) => fetch(API, { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
  .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
// Rythme et bilan calculés par le script : chargés à part, sans bloquer le reste de la page.
// active : rythme du texte en séance (heures de passage) ; sinon, texte et jour choisis dans l'onglet Rythme.
function loadRythme(active) {
  if (st.Rbusy) return; st.Rbusy = true;
  const txt = active ? "" : ui.rTxt, jour = active ? "" : ui.rJour, key = txt + "|" + jour;
  const url = API + "?api=rythme" + (txt ? "&liste=" + encodeURIComponent(txt) : "") + (jour ? "&rjour=" + jour : "");
  getJSON(url).then(d => {
    if (key === "|" && !d.erreur) { st.Ract = d; st.RactAt = Date.now(); }
    if (key === ui.rTxt + "|" + ui.rJour) { st.R = d; st.Rat = Date.now(); }
  }).catch(e => { if (key === ui.rTxt + "|" + ui.rJour && !st.R) st.R = { erreur: e.message }; if (key === "|") st.RactAt = Date.now() - 60000; })
    .finally(() => { st.Rbusy = false; renderAll(); });
}
function loadCal() {
  st.CALat = Date.now();
  getJSON(API + "?api=calendrier").then(d => { st.CAL = d; }).catch(e => { if (!st.CAL) st.CAL = { erreur: e.message }; st.CALat = Date.now() - 1500000; })
    .finally(() => { if (ui.view === "calendrier") renderAll(); });
}
function loadBilan() {
  if (st.Bbusy) return; st.Bbusy = true; renderAll();
  getJSON(API + "?api=bilan").then(d => { st.B = d; st.Bat = Date.now(); })
    .catch(e => { if (!st.B) st.B = { erreur: e.message }; })
    .finally(() => { st.Bbusy = false; renderAll(); });
}
function refreshExtras(force) {
  const now = Date.now();
  if (ui.view === "rythme") { if (force || now - st.Rat > 55000) loadRythme(false); }
  else if (force || now - st.RactAt > 110000) loadRythme(true);
  if (ui.view === "bilan" && (force || now - st.Bat > 110000)) loadBilan();
  if (!st.CALat || (ui.view === "calendrier" && (force && now - st.CALat > 60000 || now - st.CALat > 1800000))) loadCal();
  // Listes vues par le relais (groupes, articles) de tous les textes : utiles aux suivis et au dérouleur
  for (const T of Object.values(st.texts)) if (T.meta && T.meta.url) loadListe(T.meta.url);
}
// Liste vue par le script (?api=liste) : groupe politique de chaque auteur, texte et orateurs de chaque article.
st.lists = {};
const normNum = s => String(s || "").toUpperCase().replace(/\s+RECT.*$/, "").replace(/\s+/g, "");
function loadListe(url) {
  const L = st.lists[url] || (st.lists[url] = { at: 0, busy: false });
  if (L.busy || Date.now() - L.at < 300000) return;
  L.busy = true;
  getJSON(API + "?api=liste&liste=" + encodeURIComponent(url)).then(d => {
    if (d.erreur || !Array.isArray(d.items)) { L.at = Date.now() - 240000; return; } // nouvel essai dans 1 min
    L.grp = {}; L.numOf = {}; d.items.forEach(o => { const k = normNum(o[0]); L.numOf[k] = o[0]; if (o[6]) L.grp[k] = o[6]; });
    L.items = d.items; L.arts = d.articles || []; L.at = Date.now();
  }).catch(() => { L.at = Date.now() - 240000; }).finally(() => { L.busy = false; if (["derouleur", "suivis", "seance"].includes(ui.view)) renderAll(); });
}
const listeOf = id => { const T = st.texts[id]; return T && T.meta && st.lists[T.meta.url]; };
const grpFn = id => { const L = listeOf(id); return a => (L && L.grp && L.grp[normNum(a.amdnum)]) || ""; };
// Fiches lues par le relais (?api=fiches) : avis commission et gouvernement, cosignataires, amendement de groupe, objet.
function loadFiches(url, nums) {
  if (!url || st.Fbusy) return;
  const F = st.F[url] || (st.F[url] = {}), L = st.lists[url] || {};
  const want = [...new Set(nums.map(n => (L.numOf && L.numOf[normNum(n)]) || n))].filter(n => n && !(normNum(n) in F)).slice(0, 120);
  if (!want.length) return;
  st.Fbusy = true;
  const lots = []; for (let k = 0; k < want.length; k += 40) lots.push(want.slice(k, k + 40));
  const next = () => {
    if (!lots.length) { st.Fbusy = false; return; }
    const lot = lots.shift();
    getJSON(API + "?api=fiches&nums=" + encodeURIComponent(lot.join(",")) + "&liste=" + encodeURIComponent(url)).then(r => {
      const f = (r && r.fiches) || {};
      lot.forEach(n => { F[normNum(n)] = f[n] || null; });
      if (ui.view === "derouleur") renderDerouleur();
      next();
    }).catch(() => { st.Fbusy = false; });
  };
  next();
}
const nrm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function articleInfo(L, sub) { // « Article 7 (précédemment réservé) » → article « Article 7 »
  const s = nrm(sub); let best = null;
  for (const a of (L && L.arts) || []) { const n = nrm(a.nom); if (n && (s === n || s.startsWith(n + " ")) && (!best || n.length > nrm(best.nom).length)) best = a; }
  return best;
}
const rythmeOk = () => st.R && !st.R.erreur && Array.isArray(st.R.serie) ? st.R : null;
const bilanOk = () => st.B && !st.B.erreur && Array.isArray(st.B.textes) ? st.B : null;
async function loadText(id, withCourant) {
  const T = st.texts[id]; if (!T) return;
  const jobs = [getJSON(T.base + "modifs/JSON_" + id + ".txt").then(v => { T.live = v; T.liveAt = Date.now(); })];
  if (!T.structure || Date.now() - (T.structureAt || 0) > (withCourant ? 120000 : 600000))
    jobs.push(getJSON(T.base + (T.struct || "liste_discussion_" + id + ".json")).then(v => { T.structure = v; T.structureAt = Date.now(); }).catch(() => {}));
  if (withCourant)
    jobs.push(getText(T.base + "modifs/amd_courant_" + id + ".txt").then(v => { T.courant = /<html/i.test(v) ? "" : v.trim(); }).catch(e => { T.courant = ""; }));
  await Promise.all(jobs);
}
const activeId = () => { const S = st.S; const t = S && S.texte; return t && t.idtxt ? String(t.idtxt) : (Object.values(st.texts).find(x => x.meta && x.meta.actif) || {}).id; };

// ===================== Amendements =====================
const SHOW_ETAT = [7, 9, 11];
function sortKind(a) {
  if (a.libirrecevabilite) return "irrecevable";
  const s = String(a.libsort || "").toLowerCase();
  if (!s.trim()) return "";
  if (s.startsWith("adopt")) return "adopte";
  if (s.startsWith("rejet")) return "rejete";
  if (s.startsWith("retir")) return "retire";
  if (s.startsWith("tomb")) return "tombe";
  if (s.includes("non soutenu")) return "nonsoutenu";
  return "autre";
}
const SORT_LABEL = { adopte:"Adopté", rejete:"Rejeté", retire:"Retiré", tombe:"Tombé", nonsoutenu:"Non soutenu", irrecevable:"Irrecevable", autre:"Autre" };
function voteBadge(kind, raw) {
  if (kind === "adopte") return `<span class="lp-vote lp-vote--adopte">${ICON.check}${esc(raw || "Adopté")}</span>`;
  if (kind === "rejete") return `<span class="lp-vote lp-vote--rejete">${ICON.cross}${esc(raw || "Rejeté")}</span>`;
  if (kind) return `<span class="lp-vote lp-vote--retire">${esc(raw || SORT_LABEL[kind])}</span>`;
  return `<span class="lp-vote lp-vote--a-venir">À venir</span>`;
}
// Liste des amendements « en séance » d'un texte, dans l'ordre du dérouleur
// Base : liste officielle (liste_discussion_<id>.json : tous les amendements, dans l'ordre).
// Par-dessus : flux en direct (modifs/JSON_<id>.txt : seulement les amendements modifiés, avec leur sort).
function amdts(id) {
  const T = st.texts[id]; if (!T || (!T.structure && !T.live)) return [];
  const yes = v => v === true || v === "true";
  const out = [], byId = {}, subOrder = {}, subLabel = {};
  ((T.structure && T.structure.Subdivisions) || []).forEach((s, si) => {
    subOrder[s.id_subdivision] = si; subLabel[s.id_subdivision] = s.libelle_subdivision;
    (s.Amendements || []).forEach((a, ai) => {
      const o = { amdid: String(a.idAmendement), amdnum: a.num, premierSignataire: a.auteur, url: a.urlAmdt, alinea: a.libelleAlinea,
        amdtypid: yes(a.isSousAmendement) ? "S" : "A", amdperid: a.idAmendementPere,
        discomid: yes(a.isDiscussionCommune) && !yes(a.isDiscussionCommuneIsolee) ? (a.idDiscussionCommune || 1) : -1, ideid: yes(a.isIdentique) ? (a.idIdentique || 1) : -1,
        libsort: yes(a.isAdopte) ? "Adopté" : yes(a.isRejete) ? "Rejeté" : null, libirrecevabilite: null, etaid: 7, subid: s.id_subdivision, sub: s.libelle_subdivision, ord: si * 10000 + ai };
      out.push(o); byId[o.amdid] = o;
    });
  });
  for (const l of (T.live && T.live.amendements) || []) {
    const o = byId[String(l.amdid)];
    if (o) {
      o.etaid = +l.etaid;
      if (l.libsort || l.libirrecevabilite) { o.libsort = l.libsort; o.libirrecevabilite = l.libirrecevabilite; }
      if (l.amdnum) o.amdnum = l.amdnum;
      if (l.premierSignataire) o.premierSignataire = l.premierSignataire;
      if (l.alinea) o.alinea = l.alinea;
      if (+l.discomid > 0) o.discomid = l.discomid;
      if (+l.ideid > 0) o.ideid = l.ideid;
    } else if (SHOW_ETAT.includes(+l.etaid)) { // amendement ajouté après la génération de la liste
      const so = subOrder[l.subid] ?? 900;
      out.push({ amdid: String(l.amdid), amdnum: l.amdnum, premierSignataire: l.premierSignataire, url: l.url, alinea: l.alinea, amdtypid: l.amdtypid, amdperid: l.amdperid,
        discomid: l.discomid, ideid: l.ideid, libsort: l.libsort, libirrecevabilite: l.libirrecevabilite, etaid: +l.etaid, subid: l.subid, sub: subLabel[l.subid] || l.libsubdivision || "", ord: so * 10000 + 5000 + (+l.posder || 0) });
    }
  }
  return out.filter(a => SHOW_ETAT.includes(+a.etaid)).sort((x, y) => x.ord - y.ord)
    .map(a => Object.assign(a, { kind: sortKind(a), txt: id, href: T.base + (String(a.url).endsWith(".html") ? a.url : a.url + ".html") }));
}
const isCourant = (a, courant) => { if (!courant) return false; const n = courant.replace(/\D/g, ""); return n && String(a.amdnum).replace(/ rect.*$/i, "").replace(/\D/g, "") === n; };
function statsOf(list) {
  const s = { total: list.length, examines: 0, adopte: 0, rejete: 0, autres: 0 };
  list.forEach(a => { if (a.kind) { s.examines++; if (a.kind === "adopte") s.adopte++; else if (a.kind === "rejete") s.rejete++; else s.autres++; } });
  s.restants = s.total - s.examines; return s;
}
// Position dans le dérouleur : amendement en discussion, sinon premier après le dernier examiné
function positionOf(list, T, isActive) {
  const cur = isActive ? list.find(a => isCourant(a, T && T.courant)) || null : null;
  const curIdx = cur ? list.indexOf(cur) : -1;
  const lastDone = list.reduce((acc, a, i) => a.kind ? i : acc, -1);
  return { cur, curIdx, pivot: curIdx >= 0 ? curIdx : lastDone + 1 };
}

// ===================== Heures de passage estimées =====================
function rateInfo() {
  const R = st.Ract;
  if (R && R.stats) {
    if (R.enDirect && R.stats.derniereHeure) return { r: R.stats.derniereHeure, src: "dernière heure" };
    if (R.enDirect && R.stats.parHeure) return { r: R.stats.parHeure, src: "rythme du jour" };
    if (R.cumul && R.cumul.parHeure) return { r: R.cumul.parHeure, src: "moyenne du texte" };
  }
  const lh = rateLastHour(); if (lh) return { r: lh, src: "dernière heure, relevé de la page" };
  return { r: C.rythmeParDefaut, src: "valeur par défaut" };
}
const phStart = () => { const ph = st.ph; return ph && ph.key === "off" && ph.start && ph.start > Date.now() ? ph.start : 0; };
// Estimation utile seulement pendant la séance : avant l'ouverture, on ignore quand le texte sera appelé.
const etaActive = () => { const ph = st.ph; return !!ph && (!!ph.live || ph.key === "pause"); };
const lastEta = eta => Math.max(...Object.values(eta).filter(v => typeof v === "number"), 0) || null;
function etas(list, from) {
  const res = {}, pas = 3600000 / Math.max(1, rateInfo().r);
  const susp = C.suspensions.map(([a, b]) => [mToT(a * 60), mToT(b * 60)]), fin = mToT(C.finDeSeance * 60);
  let t = Math.max(Date.now(), phStart());
  for (let i = Math.max(0, from); i < list.length; i++) {
    const a = list[i]; if (a.kind) continue;
    if (/r[ée]serv[ée]/i.test(a.sub) && /jusqu/i.test(a.sub)) { res[a.amdid] = "reserve"; continue; }
    susp.forEach(([x, y]) => { if (t >= x && t < y) t = y; });
    if (t >= fin) { res[a.amdid] = null; continue; }
    res[a.amdid] = t; t += pas;
  }
  return res;
}
const etaTxt = v => v === "reserve" ? "réservé" : v == null ? "séance suivante" : "vers " + hm5(v);

// ===================== Journal : sorts horodatés =====================
function recordSorts() {
  const now = Date.now();
  const fresh = J.lastSeen && now - J.lastSeen < 3 * 60000; // page restée ouverte : on peut dater
  for (const id of Object.keys(st.texts)) {
    for (const a of amdts(id)) {
      if (!a.kind || J.sorts[a.amdid]) continue;
      J.sorts[a.amdid] = { t: fresh ? now : null, k: a.kind, n: a.amdnum, x: id };
      if (fresh) addEvent("sort", `n° ${a.amdnum} : ${a.libsort || SORT_LABEL[a.kind]}`, (st.texts[id].meta && st.texts[id].meta.detail || "").replace(/^Seconde partie · /, ""));
    }
  }
  J.lastSeen = now; saveJ();
}

// ===================== Phase en cours =====================
const STEPS = [["dg", "Discussion générale"], ["amdt", "Discussion des articles"], ["ev", "Explications de vote"], ["scrutin", "Vote sur l'ensemble"]];
function hemicycle() {
  const L = st.lives;
  if (L) return Object.values(L).find(v => v && (/h[ée]micycle/i.test(v.stream || "") || /s[ée]ance publique/i.test(v.title || ""))) || null;
  const D = st.S && st.S.direct; // à défaut : direct vu par le script
  return D && D.lu && D.enDirect ? { date: (D.debut || Date.now()) / 1000, title: D.titre } : null;
}
const livesKnown = () => !!st.lives || !!(st.S && st.S.direct && st.S.direct.lu);
// Coupures et reprises du direct relevées par le script (même page fermée)
function serverLive() {
  const D = st.S && st.S.direct;
  const ev = (D && D.evenements) || [];
  const offs = ev.filter(x => !x.enDirect);
  return { seen: ev.some(x => x.enDirect), end: offs.length && !ev[ev.length - 1].enDirect ? mToT(offs[offs.length - 1].m) : null, events: ev.map(x => ({ t: mToT(x.m), on: x.enDirect })) };
}
function detectPhase() {
  const S = st.S || {}, e = S.etape || {}, b = S.bandeau || {};
  const live = hemicycle(), now = Date.now(), sv = serverLive();
  const liveSeen = J.liveSeen || sv.seen, liveEnd = J.liveEnd || sv.end;
  const id = activeId(), T = st.texts[id] || {};
  const list = amdts(id), stats = statsOf(list);
  const cur = list.find(a => isCourant(a, T.courant));
  const dg = (T.live && T.live.Interventions_DG) || [];
  const ev = (T.live && T.live.Interventions_EV) || [];
  const etxt = [e.code, e.libelle, e.bandeau, e.titreOrateurs, e.detail].filter(Boolean).join(" ");
  const ctx = { list, stats, cur, dg, ev, id };
  const start = (() => {
    let m = String(e.bandeau || b.info || "").match(/(\d{1,2})\s*h\s*(\d{2})?/);
    if (!m && e.code === "attente") m = String(e.detail || "").match(/(\d{1,2}) ?h(?:eures?)?(?: ?(\d{2}))?/); // « À 15 heures »
    if (!m) return null; const d = new Date(); d.setHours(+m[1], +(m[2] || 0), 0, 0); return d.getTime();
  })();

  const code = e.code || "";
  const point = String(e.point || "").replace(/\s*\(durée maximale prévisionnelle : [^)]*\)/i, "");
  if (!live) {
    if (livesKnown() && liveSeen) return Object.assign(ctx, { key: "pause", tag: "Hors direct", title: "Séance suspendue", sub: "Le direct de l'hémicycle est interrompu" + (liveEnd ? " depuis " + hm(liveEnd) : "") + ". Suspension ou séance levée : la reprise s'affichera automatiquement.", start });
    if (code === "attente") return Object.assign(ctx, { key: "off", tag: "À venir", title: "Séance à venir", sub: e.detail || (start ? "Ouverture prévue à " + hm(start) : ""), start });
    if (start && now < start) return Object.assign(ctx, { key: "off", tag: "À venir", title: "Séance à venir", sub: `Ouverture prévue à ${hm(start)}${e.libelle ? " · " + e.libelle : ""}`, start });
    if (!livesKnown()) return Object.assign(ctx, { key: "off", tag: "État inconnu", title: e.libelle || "Séance du jour", sub: "Le direct vidéo du Sénat ne répond pas : l'état en direct est indisponible.", start });
    return Object.assign(ctx, { key: "off", tag: "Hors séance", title: "Pas de séance en cours", sub: e.libelle ? "Prochain point : " + e.libelle : "Aucune séance publique n'est retransmise.", start });
  }
  const P = (key, title, sub, step) => Object.assign(ctx, { key, tag: "En direct", title, sub, step, start, live });
  // L'amendement « courant » reste affiché par le Sénat après la fin de l'examen : on ne s'y fie que s'il est récent.
  const am = S.amendement;
  const curFresh = cur && (code === "articles" || !am || !am.quand || now - am.quand < 45 * 60000 || J.sorts && Object.values(J.sorts).some(x => x.t && now - x.t < 30 * 60000));
  const dgSub = () => (S.texte && S.texte.detail ? S.texte.detail.replace(/^Seconde partie · /, "") + " · " : "") + plural(dg.length || (e.orateurs || []).length, "orateur inscrit", "orateurs inscrits");
  // 1) Étape déduite par le script (ordre du jour, scrutins publics, orateurs inscrits)
  if (/suspen/i.test(etxt)) return P("pause", "Suspension de séance", e.detail || "");
  if (code === "qag") return P("qag", "Questions d'actualité au Gouvernement", e.detail || "Questions des sénateurs, réponses des ministres");
  if (code === "questions") return P("qo", e.libelle && !/^questions$/i.test(e.libelle) ? e.libelle : "Questions orales", point || e.detail || "");
  if (code === "debat") return P("debat", "Débat", point || e.detail || "");
  if (code === "vote") return P("scrutin", "Vote sur l'ensemble", (e.vote && (e.vote.conclusion || e.vote.resultat)) || e.libelle || "", "scrutin");
  if (code === "ev") return P("ev", "Explications de vote", e.libelle && e.libelle !== "Explications de vote" ? e.libelle : (ev.length ? plural(ev.length, "orateur inscrit", "orateurs inscrits") : e.detail || ""), "ev");
  if (/scrutin public (en cours|ouvert)/i.test(etxt)) return P("scrutin", "Scrutin public", e.detail || "", "scrutin");
  // 2) Activité des amendements
  if (curFresh) return P("amdt", "Discussion des amendements", `Amendement n° ${cur.amdnum} en discussion · ${cur.sub}`, "amdt");
  if (code === "fin") return P("live", "Fin de l'examen du texte", e.libelle || "", "scrutin");
  if (code === "articles" || (stats.total && stats.examines && stats.restants && !code)) return P("amdt", code === "articles" && e.libelle ? e.libelle : "Discussion des articles", `${plural(stats.examines, "amendement examiné", "amendements examinés")} · ${stats.restants} à examiner`, "amdt");
  if (code === "dg") return P("dg", "Discussion générale", e.detail && /^Probable/.test(e.detail) ? dgSub() + " · déduit de l'ordre du jour" : dgSub(), "dg");
  const lib = String(e.libelle || "").replace(/\s*\(durée maximale prévisionnelle : [^)]*\)/i, "");
  // Budget : chaque mission s'ouvre par les interventions des orateurs inscrits, avant les amendements.
  if (code === "texte" && !stats.examines && dg.length) return P("dg", "Discussion générale", (lib ? lib + " · " : "") + plural(dg.length, "orateur inscrit", "orateurs inscrits"), "dg");
  if (code === "texte" && lib) return P("live", lib, e.detail || "");
  if (code === "autre" && e.libelle) return P("live", e.libelle, e.detail || "");
  // 3) Sans étape du script : déduction à partir du flux du texte
  if (stats.total && stats.examines && stats.restants) return P("amdt", "Discussion des articles", `${plural(stats.examines, "amendement examiné", "amendements examinés")} · ${stats.restants} à examiner`, "amdt");
  if (stats.total && !stats.restants && ev.length) return P("ev", "Explications de vote", plural(ev.length, "orateur inscrit", "orateurs inscrits"), "ev");
  if (/questions?\s+d.actualit/i.test(etxt)) return P("qag", "Questions d'actualité au Gouvernement", e.detail || e.libelle || "");
  if (/questions?\s+orales?/i.test(etxt)) return P("qo", "Questions orales", e.detail || e.libelle || "");
  if (/explications?\s+de\s+vote/i.test(etxt)) return P("ev", "Explications de vote", e.detail || "", "ev");
  if (dg.length && !stats.examines) return P("dg", "Discussion générale", dgSub(), "dg");
  if (/d[ée]bat/i.test(etxt)) return P("debat", "Débat", e.libelle || "");
  return P("live", "En séance", e.libelle || "");
}
function trackPhase(ph) {
  const now = Date.now(), live = !!hemicycle();
  if (livesKnown()) {
    if (live && !J.liveSeen) { J.liveSeen = true; }
    if (live && J.liveEnd) { addEvent("live", "Reprise de la séance"); J.liveEnd = null; }
    if (!live && J.liveSeen && !J.liveEnd) { J.liveEnd = now; addEvent("live", "Direct interrompu (suspension ou levée)"); }
  }
  const sig = ph.key + "|" + ph.title;
  if (!J.phase || J.phase.sig !== sig) {
    const last = J.events[J.events.length - 1];
    const dup = last && last.type === "live" && now - last.t < 60000 && (ph.key === "pause" || (J.phase && /suspen/i.test(J.phase.sig)));
    if (!dup && (J.phase || ph.key !== "off")) addEvent("phase", ph.title, ph.key === "amdt" && ph.cur ? "" : ph.sub);
    J.phase = { sig, since: now, first: !J.phase };
  }
  saveJ();
}

// ===================== Rendu : commun =====================
function renderCommon() {
  const S = st.S || {}, b = S.bandeau || {}, t = S.texte || {};
  const [jour, sujet] = String(b.titre || "").split(/\s*:\s*/);
  $("hero-date").textContent = "Séance publique" + (sujet ? " · " + jour : "");
  $("hero-titre").textContent = t.titre || sujet || "Séance du Sénat";
  $("hero-sub").textContent = [t.lecture, t.detail].filter(Boolean).join(" · ") + (t.lecture || t.detail ? " ·" : "");
  const dossier = b.dossier || (S.liens || {}).dossier;
  $("btn-dossier").hidden = !dossier; if (dossier) $("btn-dossier").href = dossier;
  // suivis : badge
  const n = suivisData().hot;
  $("badge-suivis").hidden = !n; $("badge-suivis").textContent = n; $("badge-suivis-m").hidden = !n;
}
function setHeaderStatus(ph) {
  const el = $("status");
  if (ph.key === "pause") { el.className = "lp-status lp-status--paused"; $("status-txt").textContent = "Suspendue"; }
  else if (ph.live) { el.className = "lp-status lp-status--live"; $("status-txt").textContent = "En séance"; }
  else { el.className = "lp-status lp-status--closed"; $("status-txt").textContent = ph.key === "off" && ph.start && Date.now() < ph.start ? "À " + hm(ph.start) : "Hors séance"; }
}
function counter(label, value, ratio, sub) {
  const pct = Math.max(0, Math.min(100, (ratio || 0) * 100)).toFixed(1);
  return `<div class="lp-card lp-counter"><span class="label lp-label">${esc(label)}</span><span class="figure lp-num">${esc(value)}</span>${ratio == null ? "" : `<div class="lp-counter__track" role="img" aria-label="${esc(label)} : ${pct} %"><div class="lp-counter__fill" style="width:${pct}%"></div></div>`}<span class="small lp-muted">${esc(sub)}</span></div>`;
}
function amdtRow(a, opts = {}) {
  const cur = opts.cur;
  const tags = [a.amdtypid === "S" ? "Sous-amdt" : "", +a.discomid > 0 ? "Discussion commune" : "", +a.ideid > 0 ? "Identique" : ""].filter(Boolean).map(x => `<span class="lp-tag">${x}</span>`).join("");
  const meta = [unent(a.premierSignataire), a.alinea && "alinéa " + a.alinea, opts.showSub && a.sub, opts.extra].filter(Boolean).join(" · ");
  const badge = cur ? `<span class="lp-vote lp-vote--en-cours">En discussion</span>` : voteBadge(a.kind, a.libirrecevabilite ? "Irrecevable" : a.libsort);
  const cls = [cur ? "lp-amdt--current" : a.kind ? "lp-amdt--done" : "", a.amdtypid === "S" ? "lp-amdt--sub" : ""].join(" ");
  return `<li class="lp-amdt ${cls}" data-amdid="${esc(a.amdid)}"><div class="lp-amdt__main"><span><a class="body-strong lp-amdt__title" href="${esc(a.href)}" target="_blank" rel="noopener">${a.amdtypid === "S" ? "S/" : ""}Amdt n° ${esc(a.amdnum)}</a>${tags}</span><span class="small lp-amdt__meta">${esc(meta)}</span></div>${badge}</li>`;
}
const shortTxt = t => String((t && (t.detail || t.titre)) || "").replace(/^Seconde partie · /, "").replace(/^Mission\s+/, "");

// ===================== Onglet Séance =====================
function renderSeance(ph) {
  const S = st.S || {}, e = S.etape || {};
  const box = $("phase");
  box.className = "lp-phase" + (ph.key === "off" ? " lp-phase--off" : ph.key === "pause" ? " lp-phase--pause" : "");
  $("phase-tag-txt").textContent = ph.tag;
  $("phase-title").textContent = ph.title;
  $("phase-sub").textContent = ph.sub || "";
  const facts = [];
  if (J.phase && ph.key !== "off") facts.push(["Depuis", J.phase.first ? "l'ouverture de la page" : hm(J.phase.since), J.phase.first ? "" : dur(Date.now() - J.phase.since)]);
  if (ph.live) facts.push(["Direct hémicycle", "depuis " + hm(+ph.live.date * 1000), dur(Date.now() - ph.live.date * 1000) + " de séance"]);
  else if (ph.start) facts.push(["Ouverture", hm(ph.start), ""]);
  if (ph.stats && ph.stats.total) facts.push(["Amendements", `${ph.stats.examines} / ${ph.stats.total}`, "examinés sur ce texte"]);
  if (e.prochain) facts.push(["Ensuite", e.prochain.replace(/\s*\(durée maximale prévisionnelle : ([^)]*)\)/i, " ($1)"), ""]);
  $("phase-facts").innerHTML = facts.map(([l, v, s]) => `<div class="lp-fact"><span class="small lp-muted">${esc(l)}</span><span class="${l === "Ensuite" ? "body-strong" : "figure lp-num"}" style="max-width:${l === "Ensuite" ? "460px" : "none"}">${esc(v)}</span>${s ? `<span class="small lp-muted">${esc(s)}</span>` : ""}</div>`).join("");
  const showSteps = ph.stats && ph.stats.total && ["dg", "amdt", "ev", "scrutin"].includes(ph.step || "");
  $("phase-steps").hidden = !showSteps;
  $("phase-steps").innerHTML = STEPS.map(([k, l]) => `<span class="${k === ph.step ? "is-on" : ""}">${l}</span>`).join("");

  // Contexte : amendements
  const T = st.texts[ph.id] || {};
  const list = ph.list || [];
  const showAm = list.length && ["amdt", "live", "scrutin", "ev", "pause"].includes(ph.key);
  $("ctx-amdt").hidden = !showAm;
  if (showAm) {
    const curIdx = ph.cur ? list.indexOf(ph.cur) : -1;
    const lastDone = list.reduce((acc, a, i) => a.kind ? i : acc, -1);
    const pivot = curIdx >= 0 ? curIdx : lastDone + 1;
    const recent = list.slice(0, Math.max(0, pivot)).filter(a => a.kind).slice(-3);
    const next = list.slice(pivot + (curIdx >= 0 ? 1 : 0)).filter(a => !a.kind).slice(0, 3);
    $("ctx-amdt-list").innerHTML = recent.map(a => amdtRow(a, { showSub: true })).join("") + (ph.cur ? amdtRow(ph.cur, { cur: true, showSub: true }) : "") + next.map(a => amdtRow(a, { showSub: true })).join("") || `<li class="lp-empty">Aucun amendement appelé pour le moment.</li>`;
  }
  // Contexte : discussion générale / explications de vote
  const dgList = ph.key === "ev" ? ph.ev : ph.dg;
  const showDg = dgList && dgList.length && ["dg", "ev", "live", "off", "pause"].includes(ph.key);
  $("ctx-dg").hidden = !showDg;
  if (showDg) {
    $("ctx-dg-title").textContent = ph.key === "ev" ? "Explications de vote" : "Discussion générale";
    const tot = dgList[0] && (ph.key === "ev" ? dgList[0].tempsTotalEV : dgList[0].tempsTotalDG);
    $("ctx-dg-sub").textContent = plural(dgList.length, "orateur") + (tot ? " · " + String(tot).replace("'", " min") + " au total" : "");
    $("ctx-dg-list").innerHTML = dgList.slice().sort((a, b) => (+a.ordre) - (+b.ordre)).map(o => {
      const nom = [o.qualite, unent(o.entlib || (o.prenom + " " + o.nom))].filter(Boolean).join(" ");
      return `<li class="lp-amdt"><div class="lp-amdt__main"><a class="body-strong lp-amdt__title" href="https://www.senat.fr/senateur/${esc(o.urlAuteur)}" target="_blank" rel="noopener">${esc(nom)}</a><span class="small lp-amdt__meta">${esc([o.codeGroupe, o.role].filter(Boolean).join(" · "))}</span></div><span class="lp-vote lp-vote--a-venir lp-num">${o.temps ? esc(o.temps) + " min" : "—"}</span></li>`;
    }).join("");
  }
  // Scrutin : vote sur l'ensemble en cours d'affichage, sinon dernier scrutin public du jour
  const ds = (e.vote && e.vote.num) ? Object.assign({ objet: "Vote sur l'ensemble du texte" }, e.vote) : e.dernierScrutin;
  $("ctx-scrutin").hidden = !ds;
  if (ds) {
    if (!isObj(ds)) $("ctx-scrutin-txt").textContent = String(ds);
    else {
      const v = ds.vote || (ds.pour != null ? ds : null);
      const res = ds.conclusion || ds.resultat || "";
      const kind = /pas adopt|rejet/i.test(res) ? "rejete" : /adopt/i.test(res) ? "adopte" : "";
      $("ctx-scrutin-txt").innerHTML = `<a class="body-strong" href="${esc(ds.url)}" target="_blank" rel="noopener">Scrutin n° ${esc(ds.num)}</a>${res ? " " + (kind ? voteBadge(kind, res) : `<strong>${esc(res)}</strong>`) : ""}`
        + (ds.objet ? `<br><span class="small lp-muted">${esc(ds.objet)}</span>` : "")
        + (v && v.pour != null ? `<br><span class="small lp-num">Pour ${v.pour} · Contre ${v.contre}${v.abstention != null ? " · Abstentions " + v.abstention : ""}${v.votants ? " · " + v.votants + " votants" : ""}</span>` : "");
    }
  }

  // Fil de la séance : événements vus par la page + coupures et reprises du direct relevées par le script
  const own = J.events.filter(x => x.type === "live");
  const srv = serverLive().events.filter(x => !own.some(o => Math.abs(o.t - x.t) < 3 * 60000))
    .map((x, i, a) => ({ t: x.t, type: "live", label: x.on ? (a.slice(0, i).some(y => y.on) ? "Reprise de la séance" : "Ouverture du direct de l'hémicycle") : "Direct interrompu (suspension ou levée)", detail: "relevé par le script" }));
  const ev = J.events.concat(srv).sort((a, b) => a.t - b.t).reverse().slice(0, 14);
  $("fil").innerHTML = ev.length ? ev.map((x, i) => `<li class="lp-schedule__item ${i === 0 ? "lp-schedule__item--now" : "lp-schedule__item--done"}"><span class="lp-schedule__time small lp-num">${hm(x.t)}</span><span class="lp-schedule__rail"><span class="lp-schedule__mark"></span></span><span class="lp-schedule__what"><span class="${x.type === "phase" || x.type === "live" ? "body-strong" : "body"}">${esc(x.label)}</span>${x.detail ? `<span class="small lp-muted">${esc(x.detail)}</span>` : ""}</span></li>`).join("")
    : `<li class="lp-empty small" style="padding:4px 0">Les événements (changements de phase, votes, suspensions) s'inscriront ici, avec leur heure, tant que la page est ouverte.</li>`;

  // Ordre du jour
  const textes = S.textes || [];
  const ai = textes.findIndex(x => x.actif);
  $("odj").innerHTML = textes.map((x, i) => {
    const inf = textInfo(x) || {}; const s = statsOf(amdts(inf.id));
    const state = i === ai ? "now" : (ai >= 0 && i < ai ? "done" : "");
    const sub = [s.total ? `${s.examines}/${s.total} amdts` : "", x.lecture].filter(Boolean).join(" · ");
    return `<li class="lp-schedule__item ${state ? "lp-schedule__item--" + state : ""}"><span class="lp-schedule__time small lp-num">${i === ai ? (ph.live ? "en cours" : esc(String(e.bandeau || "").replace(/^à\s*/i, ""))) : ""}</span><span class="lp-schedule__rail"><span class="lp-schedule__mark"></span></span><span class="lp-schedule__what"><a class="${state === "now" ? "body-strong" : "body"} lp-amdt__title" href="#derouleur" data-open-txt="${esc(inf.id)}">${esc(shortTxt(x))}</a><span class="small lp-muted">${esc(sub)}</span></span></li>`;
  }).join("") || `<li class="lp-empty small">Aucun texte inscrit.</li>`;

  const s = ph.stats || statsOf([]);
  const R = st.Ract;
  const srvRate = R && R.enDirect && R.stats ? (R.stats.derniereHeure != null ? R.stats.derniereHeure : R.stats.parHeure) : null;
  const rate = srvRate != null ? srvRate : rateLastHour();
  $("seance-counters").innerHTML =
    counter("Restants", String(s.restants), s.total ? s.restants / s.total : 0, "sur ce texte") +
    counter("Rythme", rate == null ? "—" : `${fr1(rate)}/h`, null, srvRate != null && R.stats.derniereHeure == null ? "moyenne du jour" : "dernière heure");

  // Mes suivis à venir sur le texte en séance
  const sv = suivisData().next.slice(0, 4);
  $("seance-suivis").hidden = !sv.length;
  $("seance-suivis-list").innerHTML = sv.map(x => suiviRow(x, "next")).join("");
}

// ===================== Onglet Dérouleur =====================
// Mélange des deux versions : carte de l'amendement en cours, couleurs des sorts, discussions communes (Le Plateau)
// + filtres article / groupe / statut, fiches (avis, cosignataires, objet), heures de passage et sections (Suivi de séance).
function updateDerFilters(list, grpOf) {
  const arts = [...new Set(list.map(a => a.sub))];
  const grps = {}; list.forEach(a => { const g = grpOf(a) || "Sans groupe"; grps[g] = (grps[g] || 0) + 1; });
  const sig = ui.derTxt + "|" + arts.join("¤") + "|" + Object.keys(grps).sort().map(g => g + grps[g]).join(",");
  if (sig === ui.derSig) return;
  ui.derSig = sig;
  if (ui.f.art && !arts.includes(ui.f.art)) ui.f.art = "";
  if (ui.f.grp && !grps[ui.f.grp]) ui.f.grp = "";
  $("f-art").innerHTML = `<option value="">Tous les articles</option>` + arts.map(a => `<option value="${esc(a)}"${a === ui.f.art ? " selected" : ""}>${esc(a)}</option>`).join("");
  $("f-grp").innerHTML = `<option value="">Tous les groupes</option>` + Object.keys(grps).sort((a, b) => grps[b] - grps[a] || a.localeCompare(b)).map(g => `<option value="${esc(g)}"${g === ui.f.grp ? " selected" : ""}>${esc(g)} (${grps[g]})</option>`).join("");
  $("f-st").value = ui.f.statut;
}
const avisCls = v => { const s = nrm(v); return s.startsWith("fav") ? "lp-av--fav" : s.startsWith("def") ? "lp-av--def" : ""; };
function renderDerouleur() {
  const S = st.S || {}, textes = S.textes || [];
  const ids = textes.map(x => (textInfo(x) || {}).id).filter(Boolean);
  if (!ui.derTxt || !ids.includes(ui.derTxt)) ui.derTxt = activeId() || ids[0];
  const aid = activeId();
  $("der-chips").innerHTML = textes.length > 1 ? textes.map(x => { const id = (textInfo(x) || {}).id; return `<button type="button" class="lp-chip" data-txt="${esc(id)}" aria-pressed="${id === ui.derTxt}">${id === aid ? '<span class="lp-chip__dot" title="En séance"></span>' : ""}${esc(shortTxt(x))}</button>`; }).join("") : "";
  const T = st.texts[ui.derTxt] || {}, isActive = ui.derTxt === aid;
  const url = T.meta && T.meta.url;
  if (url) loadListe(url);
  const L = url && st.lists[url], F = (url && st.F[url]) || {};
  $("der-src").href = url || "https://www.senat.fr/enseance/textes/accueil.html";
  const list = amdts(ui.derTxt), s = statsOf(list);
  const { cur, curIdx, pivot } = positionOf(list, T, isActive);
  const grpOf = a => (L && L.grp && L.grp[normNum(a.amdnum)]) || "";
  const ficheOf = a => F[normNum(a.amdnum)];
  // Avis : fiches du relais ; à défaut, avis des prochains amendements donnés par le relais
  const avis = {};
  if (isActive) {
    (S.suivants || []).forEach(x => { if (x.avisC || x.avisG) avis[normNum(x.numero)] = [x.avisC, x.avisG]; });
    const am = S.amendement; const short = v => String(v || "").split(/[.,;(]/)[0].trim().slice(0, 24);
    if (am && (am.avisCommission || am.avisGouvernement)) avis[normNum(am.numero)] = [short(am.avisCommission), short(am.avisGouvernement)];
  }
  const byId = {}; list.forEach(a => { byId[a.amdid] = a; });
  const etaOn = isActive && etaActive();
  const eta = etaOn ? etas(list, curIdx >= 0 ? curIdx + 1 : pivot) : {};
  const ctx = { list, grpOf, ficheOf, avis, byId, eta };
  updateDerFilters(list, grpOf);

  // Amendement en cours, mis en avant ; à défaut, le prochain à examiner
  const focus = cur || list.slice(pivot).find(a => !a.kind) || list.find(a => !a.kind);
  const am = S.amendement;
  const since = cur && am && normNum(am.numero) === normNum(cur.amdnum) && am.depuis ? am.depuis : "";
  $("der-current").innerHTML = focus ? (() => {
    const g = grpOf(focus), fi = ficheOf(focus), av = fi && (fi.c || fi.g) ? [fi.c, fi.g] : avis[normNum(focus.amdnum)];
    const n = list.filter(a => +a.discomid > 0 && a.discomid === focus.discomid && a.sub === focus.sub).length;
    const after = list.slice(list.indexOf(focus) + 1).filter(a => !a.kind).length;
    const bits = [focus.sub, focus.alinea && "alinéa " + focus.alinea, +focus.discomid > 0 && n > 1 ? `discussion commune (${n} amendements)` : "", +focus.ideid > 0 ? "identiques" : "", focus.amdtypid === "S" ? "sous-amendement" : "", fi && fi.groupe ? "amendement de groupe" : ""].filter(Boolean);
    const e = eta[focus.amdid];
    return `<div class="lp-focus ${cur ? "lp-focus--live" : ""}" role="button" tabindex="0" data-goto="${esc(focus.amdid)}" aria-label="Aller à l'amendement n° ${esc(focus.amdnum)} dans le dérouleur">
      <span class="lp-focus__tag">${cur ? `<i></i>En discussion${since ? " · " + esc(since) : ""}` : isActive ? "Prochain amendement à examiner" + (e && typeof e === "number" ? " · " + esc(etaTxt(e)) : "") : "Premier amendement à examiner sur ce texte"}</span>
      <div class="lp-focus__body">
        <span class="lp-focus__num">${focus.amdtypid === "S" ? "Sous-amdt" : "Amdt"} n° ${esc(focus.amdnum)}</span>
        <span class="body-strong">${esc(unent(focus.premierSignataire))}${fi && fi.cosign ? `<span class="lp-cos" title="${esc(fi.signataires || "")}"> +${fi.cosign}</span>` : ""}${g ? `<span class="lp-grp">${esc(g)}</span>` : ""}</span>
        <span class="small lp-muted">${esc(bits.join(" · "))}</span>
        ${av ? `<span class="small lp-avis">Avis commission : <b class="${avisCls(av[0])}">${esc(av[0] || "à venir")}</b> · Gouvernement : <b class="${avisCls(av[1])}">${esc(av[1] || "à venir")}</b></span>` : ""}
        <span class="small lp-muted">${after ? plural(after, "amendement restant", "amendements restants") + " après celui-ci" : "dernier amendement à examiner"} · <a href="${esc(focus.href)}" target="_blank" rel="noopener">Ouvrir la fiche</a></span>
      </div>
      <span class="lp-focus__go">Voir dans le dérouleur <svg class="lp-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12l7 7 7-7"/></svg></span>
    </div>`;
  })() : "";

  $("der-counters").innerHTML =
    counter("Examinés", `${s.examines} / ${s.total}`, s.total ? s.examines / s.total : 0, "amendements") +
    counter("Adoptés", String(s.adopte), s.examines ? s.adopte / s.examines : 0, "des amendements examinés") +
    counter("Rejetés", String(s.rejete), s.examines ? s.rejete / s.examines : 0, "des amendements examinés") +
    counter("Restants", String(s.restants), s.total ? s.restants / s.total : 0, etaOn && s.restants && lastEta(eta) ? "fin estimée " + etaTxt(lastEta(eta) + 3600000 / Math.max(1, rateInfo().r)) : "à examiner");

  // Filtres
  const f = ui.f, q = nrm(f.q);
  const pass = a => {
    if (f.art && a.sub !== f.art) return false;
    if (f.grp && (grpOf(a) || "Sans groupe") !== f.grp) return false;
    if (f.statut === "restants" && a.kind) return false;
    if (f.statut === "examines" && !a.kind) return false;
    if (f.statut === "adoptes" && a.kind !== "adopte") return false;
    if (f.statut === "rejetes" && a.kind !== "rejete") return false;
    if (f.statut === "suivis" && !estSuivi(a, grpOf(a))) return false;
    if (q && !nrm([a.amdnum, unent(a.premierSignataire), grpOf(a), a.sub].join(" ")).includes(q)) return false;
    return true;
  };
  const plain = !f.art && !f.grp && !q && f.statut === "tous";
  const examView = ["examines", "adoptes", "rejetes"].includes(f.statut);
  const avant = [], courant = [], apres = [];
  list.forEach((a, i) => { if (pass(a)) (i === curIdx ? courant : i < pivot ? avant : apres).push(i); });
  const collapse = isActive && !ui.showAll && !examView && avant.length > 8;
  const sections = [];
  if (avant.length && (courant.length || apres.length)) sections.push({ title: "Déjà examinés", n: avant.length, items: collapse ? avant.slice(-8) : avant, more: isActive && !examView && avant.length > 8 });
  else if (avant.length) sections.push({ items: avant });
  if (courant.length) sections.push({ title: "En discussion", items: courant });
  if (apres.length) sections.push({ title: avant.length || courant.length ? "À examiner" : "", n: apres.length, items: apres });

  const speakers = (arr, label, totKey) => {
    if (!arr || !arr.length) return "";
    const tot = arr[0][totKey];
    return `<li class="lp-artinfo"><details><summary>${label} · ${plural(arr.length, "orateur inscrit", "orateurs inscrits")}${tot ? " · " + esc(String(tot).replace("'", " min")) : ""}</summary><ol>${arr.slice().sort((x, y) => (+x.ordre) - (+y.ordre)).map(o => `<li>${esc([o.qualite, unent(o.entlib || ((o.prenom || "") + " " + (o.nom || "")))].filter(Boolean).join(" "))}${o.codeGroupe ? ` <span class="lp-grp">${esc(o.codeGroupe)}</span>` : ""}${o.temps ? ` <span class="small lp-muted">${esc(o.temps)} min</span>` : ""}</li>`).join("")}</ol></details></li>`;
  };
  const pasH = 3600000 / Math.max(1, rateInfo().r);
  let html = plain ? speakers(T.live && T.live.Interventions_DG, "Discussion générale", "tempsTotalDG") : "";
  const seenArt = new Set(), shown = [];
  for (const sec of sections) {
    if (sec.title) html += `<li class="lp-sect"><span>${esc(sec.title)}${sec.n != null ? ` · <span class="lp-num">${sec.n}</span>` : ""}</span>${sec.more ? `<button type="button" class="lp-linkbtn" data-showall>${ui.showAll ? "Ne garder que les 8 derniers" : "Tout afficher"}</button>` : ""}</li>`;
    let lastSub = null;
    const items = sec.items;
    for (let k = 0; k < items.length; k++) {
      const a = list[items[k]], prev = k ? list[items[k - 1]] : null, next = k + 1 < items.length ? list[items[k + 1]] : null;
      shown.push(a);
      if (a.sub !== lastSub) {
        const subList = list.filter(x => x.sub === a.sub), ss = statsOf(subList);
        let finA = null; if (etaOn) subList.forEach(x => { const v = eta[x.amdid]; if (typeof v === "number") finA = v; });
        html += `<li class="lp-subhead"><span class="label lp-label">${esc(a.sub)}</span><span class="small lp-muted lp-num">${ss.examines}/${ss.total}${ss.restants && finA ? " · fin vers " + hm5(finA + pasH) : ss.total && !ss.restants ? " · terminé" : ""}</span></li>`;
        if (plain && !seenArt.has(a.sub)) {
          seenArt.add(a.sub);
          const art = articleInfo(L, a.sub);
          if (art && (art.texteUrl || (art.orateurs || []).length)) html += `<li class="lp-artinfo">${art.texteUrl ? `<a href="${esc(art.texteUrl)}" target="_blank" rel="noopener">Texte de l'article</a>` : ""}${(art.orateurs || []).length ? `<details><summary>${plural(art.orateurs.length, "orateur inscrit", "orateurs inscrits")} sur l'article</summary><ol>${art.orateurs.map(o => `<li>${esc(o)}</li>`).join("")}</ol></details>` : ""}</li>`;
        }
        lastSub = a.sub;
      }
      const inDc = x => x && +a.discomid > 0 && x.discomid === a.discomid && x.sub === a.sub;
      const dcSize = +a.discomid > 0 ? list.filter(x => x.discomid === a.discomid && x.sub === a.sub).length : 0;
      if (dcSize > 1 && !inDc(prev)) {
        const members = list.filter(x => x.discomid === a.discomid && x.sub === a.sub);
        const idSets = new Set(members.filter(x => +x.ideid > 0).map(x => x.ideid));
        const nId = members.filter(x => +x.ideid > 0).length;
        html += `<li class="lp-dc-head">Discussion commune <span>${plural(members.length, "amendement")}${nId ? ` · dont ${nId} identiques${idSets.size > 1 ? " (" + idSets.size + " séries)" : ""}` : ""}</span></li>`;
      }
      html += derRow(a, ctx, { cur: a === cur, dc: dcSize > 1, dcLast: !inDc(next) });
    }
  }
  if (plain) html += speakers(T.live && T.live.Interventions_EV, "Explications de vote", "tempsTotalEV");
  $("der-list").innerHTML = html || `<li class="lp-empty">${!T.live && !T.structure ? "Chargement du dérouleur…" : list.length ? "Aucun amendement ne correspond aux filtres." : "Aucun amendement en discussion sur ce texte."}</li>`;

  // Heures de passage : explication
  const ri = rateInfo();
  $("der-estim").hidden = !etaOn || !s.restants;
  $("der-estim").innerHTML = `Heures de passage estimées à partir de maintenant, au rythme de <b>${fr1(ri.r)} amendements par heure</b> (${esc(ri.src)}), hors suspensions habituelles (${C.suspensions.map(([a, b]) => "de " + hDec(a) + " à " + hDec(b)).join(" et ")}). Estimation indicative.`;

  // Fiches à charger : autour de l'amendement en cours, ce qui est affiché, mes suivis
  if (url) {
    const want = [];
    for (let i = Math.max(0, pivot - 5); i < list.length && want.length < 45; i++) want.push(list[i].amdnum);
    shown.slice(0, 60).forEach(a => want.push(a.amdnum));
    list.forEach(a => { if (!a.kind && estSuivi(a, grpOf(a))) want.push(a.amdnum); });
    loadFiches(url, want);
  }
  ui.curAmdid = cur ? cur.amdid : null;
  majAller();
  if (ui.pendingGoto) { const g = ui.pendingGoto; ui.pendingGoto = null; setTimeout(() => gotoAmdt(g), 60); return; }
  if (cur && $("der-follow").checked && ui.view === "derouleur" && ui.lastScrolled !== cur.amdid) {
    ui.lastScrolled = cur.amdid;
    const el = document.querySelector(`#der-list [data-amdid="${cur.amdid}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}
// Ligne du dérouleur : couleur du sort, groupe, cosignataires, avis, identiques, sous-amendement, objet, heure de passage
function derRow(a, ctx, o) {
  const g = ctx.grpOf(a), fi = ctx.ficheOf(a);
  const av = fi && (fi.c || fi.g) ? [fi.c, fi.g] : ctx.avis[normNum(a.amdnum)];
  const suivi = estSuivi(a, g);
  const twin = +a.ideid > 0 ? ctx.list.filter(x => x !== a && x.ideid === a.ideid && x.sub === a.sub).map(x => x.amdnum) : [];
  const parent = a.amdtypid === "S" && ctx.byId[String(a.amdperid)];
  const tags = [
    suivi ? `<span class="lp-tag lp-tag--suivi" title="Correspond à l'un de mes suivis">★ Suivi</span>` : "",
    a.amdtypid === "S" ? `<span class="lp-tag">Sous-amdt${parent ? " au n° " + esc(parent.amdnum) : ""}</span>` : "",
    twin.length ? `<span class="lp-tag lp-tag--ident" title="Identique${twin.length > 1 ? "s" : ""} : ${esc(twin.join(", "))}">Identique${twin.length === 1 ? " au n° " + esc(twin[0]) : " (" + (twin.length + 1) + ")"}</span>` : "",
    fi && fi.groupe ? `<span class="lp-tag lp-tag--grp">Amdt de groupe</span>` : "",
  ].join("");
  const avTxt = av && (av[0] || av[1]) ? "avis : " + [av[0] && `commission <b class="${avisCls(av[0])}">${esc(av[0])}</b>`, av[1] && `Gvt <b class="${avisCls(av[1])}">${esc(av[1])}</b>`].filter(Boolean).join(", ") : "";
  const meta = [
    esc(unent(a.premierSignataire)) + (fi && fi.cosign ? `<span class="lp-cos" title="${esc(fi.signataires || "")}">+${fi.cosign}</span>` : "") + (g ? `<span class="lp-grp">${esc(g)}</span>` : ""),
    a.alinea ? esc("alinéa " + a.alinea) : "", avTxt,
  ].filter(Boolean).join(" · ");
  let badge;
  if (o.cur) badge = `<span class="lp-vote lp-vote--en-cours">En discussion</span>`;
  else if (a.kind) badge = voteBadge(a.kind, a.libirrecevabilite ? "Irrecevable" : a.libsort);
  else if (a.amdid in ctx.eta) badge = `<span class="lp-vote lp-vote--a-venir lp-num">${esc(etaTxt(ctx.eta[a.amdid]))}</span>`;
  else badge = voteBadge("");
  const open = !!ui.open[a.amdid];
  const objBtn = fi && fi.objet ? ` <button type="button" class="lp-linkbtn" data-obj="${esc(a.amdid)}" aria-expanded="${open}">${open ? "Masquer l'objet" : "Objet"}</button>` : "";
  const obj = open && fi && fi.objet ? `<p class="lp-objet small">${esc(fi.objet)}${fi.signataires ? `<br><span class="lp-muted">Signataires : ${esc(fi.signataires)}</span>` : ""}</p>` : "";
  const cls = ["lp-amdt", o.cur ? "lp-amdt--current" : a.kind === "adopte" ? "lp-amdt--adopte" : a.kind === "rejete" ? "lp-amdt--rejete" : a.kind ? "lp-amdt--done" : "",
    a.amdtypid === "S" ? "lp-amdt--sub" : "", o.dc ? "lp-amdt--dc" : "", o.dc && o.dcLast ? "lp-amdt--dc-last" : ""].filter(Boolean).join(" ");
  return `<li class="${cls}" data-amdid="${esc(a.amdid)}"><div class="lp-amdt__main"><span><a class="body-strong lp-amdt__title" href="${esc(a.href)}" target="_blank" rel="noopener">${a.amdtypid === "S" ? "S/" : ""}Amdt n° ${esc(a.amdnum)}</a>${tags}</span><span class="small lp-amdt__meta">${meta}${objBtn}</span>${obj}</div>${badge}</li>`;
}
// Bouton « Amendement en cours » : seulement quand la ligne de l'amendement en discussion n'est pas à l'écran
function majAller() {
  const b = $("aller");
  if (ui.view !== "derouleur" || !ui.curAmdid) { b.hidden = true; return; }
  const el = document.querySelector(`#der-list [data-amdid="${ui.curAmdid}"]`);
  const r = el && el.getBoundingClientRect();
  b.hidden = !!r && r.bottom > 60 && r.top < innerHeight - 90;
}
let allerRaf = 0;
window.addEventListener("scroll", () => { if (!allerRaf) allerRaf = requestAnimationFrame(() => { allerRaf = 0; majAller(); }); }, { passive: true });
function gotoAmdt(amdid) {
  const sel = `#der-list [data-amdid="${String(amdid).replace(/"/g, "")}"]`;
  let el = document.querySelector(sel);
  if (!el) { // masqué par un filtre, la recherche ou le repli des amendements examinés : on les réinitialise
    ui.f = { art: "", grp: "", statut: "tous", q: "" }; ui.showAll = true; ui.derSig = null; $("f-q").value = "";
    renderDerouleur(); el = document.querySelector(sel);
  }
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("lp-amdt--flash"); void el.offsetWidth; el.classList.add("lp-amdt--flash");
}

// ===================== Onglet Textes =====================
function renderTextes() {
  const S = st.S || {}, textes = S.textes || [], aid = activeId();
  $("textes-grid").innerHTML = textes.map((x, i) => {
    const inf = textInfo(x) || {}, T = st.texts[inf.id] || {}, s = statsOf(amdts(inf.id));
    const ig = (T.structure && T.structure.info_generales) || {};
    const now = inf.id === aid;
    const etat = now ? `<span class="lp-vote lp-vote--en-cours">En séance</span>` : s.total && !s.restants ? `<span class="lp-vote lp-vote--adopte">${ICON.check}Examiné</span>` : `<span class="lp-vote lp-vote--a-venir">À venir</span>`;
    const libsortxt = T.live && T.live.texte && String(T.live.texte.libsortxt || "").trim();
    const pct = s.total ? (s.examines / s.total * 100).toFixed(1) : 0;
    return `<article class="lp-card lp-textcard ${now ? "lp-textcard--now" : ""}">
      <div style="display:flex; justify-content:space-between; gap:12px; align-items:flex-start"><span class="label lp-label">${i + 1}. ${esc([x.lecture, x.titre !== x.detail ? x.titre : ""].filter(Boolean).join(" · "))}</span>${etat}</div>
      <h3 class="heading">${esc(String(x.detail || x.titre).replace(/^Seconde partie · /, ""))}</h3>
      ${libsortxt ? `<p class="body-strong">${esc(libsortxt)}</p>` : ""}
      <div class="lp-counter" style="padding:0"><div style="display:flex; justify-content:space-between"><span class="small lp-muted">Amendements examinés</span><span class="small lp-num" style="font-weight:600">${s.examines} / ${s.total || ig.nbAmdtsAExaminer || "—"}</span></div><div class="lp-counter__track"><div class="lp-counter__fill" style="width:${pct}%"></div></div>
      <span class="small lp-muted lp-num">${ig.nbAmdtsDeposes ? plural(+ig.nbAmdtsDeposes, "déposé") + " · " : ""}${s.adopte} adopté${s.adopte > 1 ? "s" : ""} · ${s.rejete} rejeté${s.rejete > 1 ? "s" : ""} · ${s.autres} autre${s.autres > 1 ? "s" : ""}</span></div>
      <div style="display:flex; gap:8px; flex-wrap:wrap"><button class="lp-btn lp-btn--primary lp-btn--sm" type="button" data-open-txt="${esc(inf.id)}">Dérouleur</button><a class="lp-btn lp-btn--secondary lp-btn--sm" href="${esc(x.url)}" target="_blank" rel="noopener">Sur senat.fr</a>${ig.doslegsignet ? `<a class="lp-btn lp-btn--secondary lp-btn--sm" href="https://www.senat.fr/dossierleg/${esc(ig.doslegsignet)}.html" target="_blank" rel="noopener">Dossier</a>` : ""}</div>
    </article>`;
  }).join("") || `<p class="lp-note">Aucun texte inscrit aujourd'hui.</p>`;
}

// ===================== Onglet Mes suivis =====================
// Suivis par sénateur (premier signataire), groupe, amendement ou article, gardés sur l'appareil ;
// alertes locales (application ouverte) et alertes par e-mail envoyées par le relais (profil propre à l'appareil).
function suivisData() {
  const res = { next: [], other: [], done: [], hot: 0 };
  if (!P.suivis.length) return res;
  const aid = activeId();
  for (const id of Object.keys(st.texts)) {
    const T = st.texts[id], grpOf = grpFn(id), list = amdts(id);
    if (!list.length) continue;
    if (id === aid) {
      const { curIdx, pivot } = positionOf(list, T, true);
      const eta = etaActive() ? etas(list, curIdx >= 0 ? curIdx + 1 : pivot) : {};
      let dist = 0;
      for (let i = pivot; i < list.length; i++) {
        const a = list[i], now = i === curIdx;
        if (a.kind && !now) continue;
        if (estSuivi(a, grpOf(a))) {
          const hot = now || dist <= P.seuil;
          if (hot) res.hot++;
          res.next.push({ a, g: grpOf(a), id, now, dist, eta: eta[a.amdid], hot });
        }
        if (!now) dist++;
      }
    } else list.forEach(a => { if (!a.kind && estSuivi(a, grpOf(a))) res.other.push({ a, g: grpOf(a), id }); });
    list.forEach(a => { if (a.kind && estSuivi(a, grpOf(a))) res.done.push({ a, g: grpOf(a), id }); });
  }
  return res;
}
function suiviRow(x, kind) {
  const a = x.a;
  let badge;
  if (kind === "next") badge = x.now ? `<span class="lp-vote lp-vote--en-cours">En discussion</span>`
    : `<span class="lp-vote ${x.hot ? "lp-vote--en-cours" : "lp-vote--a-venir"} lp-num">${x.dist === 0 ? "Le prochain" : "Dans " + plural(x.dist, "amendement")}</span>`;
  else if (kind === "other") badge = `<span class="lp-vote lp-vote--a-venir">À venir</span>`;
  else badge = voteBadge(a.kind, a.libirrecevabilite ? "Irrecevable" : a.libsort);
  const meta = [esc(unent(a.premierSignataire)) + (x.g ? `<span class="lp-grp">${esc(x.g)}</span>` : ""), esc(a.sub),
    kind === "other" ? esc(shortTxt((st.texts[x.id] || {}).meta)) : "",
    kind === "next" && !x.now && x.eta !== undefined && etaActive() ? esc(etaTxt(x.eta)) : ""].filter(Boolean).join(" · ");
  const cls = kind === "next" && x.hot ? "lp-amdt--current" : a.kind === "adopte" ? "lp-amdt--adopte" : a.kind === "rejete" ? "lp-amdt--rejete" : a.kind ? "lp-amdt--done" : "";
  return `<li class="lp-amdt ${cls}"><div class="lp-amdt__main"><span><a class="body-strong lp-amdt__title" href="${esc(a.href)}" target="_blank" rel="noopener">Amdt n° ${esc(a.amdnum)}</a> <button type="button" class="lp-linkbtn" data-goto-txt="${esc(x.id)}" data-goto-amd="${esc(a.amdid)}" style="margin-left:6px">Voir dans le dérouleur</button></span><span class="small lp-amdt__meta">${meta}</span></div>${badge}</li>`;
}
function renderSuivis() {
  const S = st.S || {}, d = suivisData();
  // Mes suivis (étiquettes)
  $("s-chips").innerHTML = P.suivis.length ? P.suivis.map((s, k) => `<span class="lp-chip lp-chip--static">${SUIVI_LIB[s.t] ? `<span class="lp-chip__kind">${SUIVI_LIB[s.t]}</span>` : ""}${esc(s.v)}<button type="button" class="lp-chip__x" data-suppr="${k}" aria-label="Retirer le suivi ${esc(s.v)}">×</button></span>`).join("")
    : `<span class="small lp-muted">Aucun suivi pour l'instant.</span>`;
  // Propositions de saisie : auteurs, groupes et articles des textes du jour
  const auteurs = new Set(), grps = new Set(Object.keys(GROUPES)), arts = new Set();
  Object.keys(st.texts).forEach(id => { const L = listeOf(id); amdts(id).forEach(a => { const nom = unent(a.premierSignataire).replace(/^(M\.|Mme|MM\.|Mmes)\s+/, "").trim(); if (nom) auteurs.add(nom); if (a.sub) arts.add(a.sub); }); if (L && L.grp) Object.values(L.grp).forEach(g => grps.add(g)); });
  const opts = [...auteurs].sort().concat([...grps].sort(), [...arts]);
  const sig = opts.join("|");
  if (sig !== ui.dlSig) { ui.dlSig = sig; $("s-liste").innerHTML = opts.map(x => `<option value="${esc(x)}"></option>`).join(""); }
  if (!ui.sInit) { ui.sInit = true; $("s-mail").value = P.mail || ""; $("s-seuil").value = P.seuil; }
  // Listes
  const aid = activeId();
  $("s-next-sub").textContent = aid ? shortTxt((st.texts[aid] || {}).meta) || "texte en séance" : "";
  $("s-next").innerHTML = d.next.map(x => suiviRow(x, "next")).join("")
    || `<li class="lp-empty">${P.suivis.length ? "Aucun amendement suivi à venir sur le texte en séance." : "Ajoutez un sénateur, un groupe, un amendement ou un article pour le suivre."}</li>`;
  $("s-other-card").hidden = !d.other.length; $("s-other").innerHTML = d.other.slice(0, 40).map(x => suiviRow(x, "other")).join("");
  $("s-done-card").hidden = !d.done.length; $("s-done").innerHTML = d.done.slice(-30).reverse().map(x => suiviRow(x, "done")).join("");
  // Notifications
  if (!ui.sEtat) $("s-etat").textContent = !("Notification" in window) ? "" : Notification.permission === "granted" ? "Notifications activées sur cet appareil." : Notification.permission === "denied" ? "Notifications refusées pour ce site : à réautoriser dans les réglages du navigateur." : "";
  $("s-notif").hidden = !("Notification" in window) || Notification.permission === "granted";
  // Profil commun du relais (alertes du script, réglées dans le script)
  const cfg = S.suivi, cibles = (cfg && cfg.cibles) || [];
  $("s-script").innerHTML = cibles.length
    ? `Le script surveille aussi ${plural(cibles.length, "cible")} pour tous : <b>${cibles.map(esc).join(", ")}</b>${cfg.seuil ? `, avec alerte par e-mail à ${esc(cfg.seuil)} amendements` : ""}.`
    : "Le profil commun du script ne surveille rien en ce moment. Les suivis de cette page, eux, sont propres à cet appareil.";
}
// Alertes locales, une fois par amendement et par niveau (à l'approche, puis en discussion)
function notify(title, body, tag) {
  const opt = { body, tag, icon: "icones/icone-192.png", badge: "icones/icone-192.png" };
  const plain = () => { try { new Notification(title, opt); } catch (e) {} };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(plain);
  else plain();
}
function notifier() {
  if (!("Notification" in window) || Notification.permission !== "granted" || !P.suivis.length) return;
  let deja = {}; try { deja = JSON.parse(localStorage.getItem("seance-notifs") || "{}") || {}; } catch (e) {}
  const day = todayKey(); let changed = false;
  suivisData().next.forEach(x => {
    if (!x.hot) return;
    const niv = x.now ? 2 : 1, key = day + "|" + x.id + "|" + x.a.amdnum;
    if ((deja[key] || 0) >= niv) return;
    deja[key] = niv; changed = true;
    const title = x.now ? `En discussion : amdt n° ${x.a.amdnum}` : x.dist === 0 ? `Amdt n° ${x.a.amdnum} : c'est le prochain` : `Amdt n° ${x.a.amdnum} dans ${plural(x.dist, "amendement")}`;
    notify(title, [unent(x.a.premierSignataire), x.a.sub, !x.now && typeof x.eta === "number" ? "vers " + hm5(x.eta) : ""].filter(Boolean).join(" · "), key);
  });
  if (changed) { Object.keys(deja).forEach(k => { if (!k.startsWith(day + "|")) delete deja[k]; }); try { localStorage.setItem("seance-notifs", JSON.stringify(deja)); } catch (e) {} }
}

// ===================== Onglet Rythme =====================
function timedSorts() { return Object.values(J.sorts).filter(x => x.t); }
function rateLastHour() { const t = timedSorts(); if (!t.length) return null; const since = Date.now() - 3600000; return t.filter(x => x.t >= since).length; }
function renderRythme() {
  const step = ui.step * 60000, now = Date.now();
  const S = st.S || {}, textes = S.textes || [];
  const activeUrl = (textes.find(x => x.actif) || {}).url || "";
  $("rythme-chips").innerHTML = textes.length > 1 ? textes.map(x => {
    const sel = ui.rTxt ? x.url === ui.rTxt : x.url === activeUrl;
    return `<button type="button" class="lp-chip" data-rtxt="${esc(x.url === activeUrl ? "" : x.url)}" aria-pressed="${sel}">${x.url === activeUrl ? '<span class="lp-chip__dot" title="En séance"></span>' : ""}${esc(shortTxt(x))}</button>`;
  }).join("") : "";
  const timed = timedSorts(), untimed = Object.values(J.sorts).filter(x => !x.t).length;
  const R = rythmeOk();
  // Jours de séance relevés pour ce texte
  const days = (R && R.jours) || [];
  $("rythme-days").innerHTML = days.length > 1 || ui.rJour ? `<span class="small lp-muted" style="align-self:center">Jour de séance :</span>` + days.map(j => `<button type="button" class="lp-chip" data-rjour="${esc(j.jour)}" aria-pressed="${j.jour === R.jour}">${esc(j.libelle)}</button>`).join("") : "";
  // Source : relevé du script (chaque minute, même page fermée) ; à défaut, relevé de cette page.
  const choisi = ui.rTxt || ui.rJour;
  const srv = !!(R && (R.serie.length || !timed.length || choisi));
  if (!srv && choisi) { renderRythmeAttente(); return; }
  const live = hemicycle();
  // Points de la courbe : un point par vote relevé, avec le cumul des amendements examinés
  const pts = srv ? R.serie.map(p => ({ t: mToT(p.m), n: +p.n, num: p.num || p.numero || "" }))
    : timed.slice().sort((a, b) => a.t - b.t).map((x, i) => ({ t: x.t, n: i + 1, num: x.n || "" }));
  const times = []; pts.forEach((p, i) => { const k = i ? p.n - pts[i - 1].n : 1; for (let j = 0; j < Math.max(1, k); j++) times.push(p.t); });
  const susp = srv ? (R.suspensions || []).map(s => ({ a: mToT(s.debut), b: mToT(s.fin), src: s.source })) : [];
  const enDirect = srv ? !!R.enDirect : true;
  let startT = srv ? Math.min(...times, R.stats.premier != null ? mToT(R.stats.premier) : Infinity, enDirect ? now : Infinity)
    : Math.min(...times, live ? live.date * 1000 : Infinity, J.events.length ? J.events[0].t : Infinity, now);
  if (!isFinite(startT)) startT = now;
  const endT = enDirect ? now : Math.max(startT, ...times);

  // Courbe amendement par amendement
  const subOf = {}; Object.keys(st.texts).forEach(id => amdts(id).forEach(a => { subOf[normNum(a.amdnum)] = a.sub; }));
  const effMs = (a, b) => (b - a) - susp.reduce((acc, z) => acc + Math.max(0, Math.min(b, z.b) - Math.max(a, z.a)), 0);
  $("rythme-line-susp").hidden = !susp.length;
  drawLine($("rythme-line"), { pts, susp, t0: startT, t1: endT, enDirect, tip: i => {
    const p = pts[i], prev = pts[i - 1], k = Math.max(0, i - 10), q = pts[k];
    const nb = prev ? p.n - prev.n : 1;
    const gap = prev ? effMs(prev.t, p.t) : null;
    const span = i - k >= 3 ? effMs(q.t, p.t) : 0;
    const rate = span > 60000 ? (p.n - q.n) / (span / 3600000) : null;
    const sub = p.num && subOf[normNum(p.num)];
    return `<b>${hm(p.t)}</b> · ${p.n}<sup>e</sup> amendement examiné`
      + (p.num ? `<br>Amdt n° ${esc(p.num)}${sub ? " · " + esc(sub) : ""}` : "")
      + `<br><span class="lp-tip__sub">${gap == null ? "premier vote relevé" : nb > 1 ? `${nb} votes dans la même minute` : (gap < 60000 ? "moins d'une minute" : dur(gap)) + " après le précédent"}`
      + (rate != null ? `<br>rythme sur les ${p.n - q.n} derniers : ${fr1(rate)} / h` : "") + `</span>`;
  } });

  // Barres par heure ou par quart d'heure
  const d0 = new Date(startT); d0.setMinutes(ui.step === 60 ? 0 : Math.floor(d0.getMinutes() / 15) * 15, 0, 0);
  const buckets = [];
  for (let t = d0.getTime(); t <= endT; t += step) buckets.push({ t, n: 0, susp: false });
  if (!buckets.length) buckets.push({ t: d0.getTime(), n: 0 });
  times.forEach(t => { const i = Math.floor((t - d0.getTime()) / step); if (buckets[i]) buckets[i].n++; });
  buckets.forEach(b => { const o = susp.reduce((acc, s) => acc + Math.max(0, Math.min(b.t + step, s.b) - Math.max(b.t, s.a)), 0); b.susp = !b.n && o >= step / 2; });
  const shown = buckets.slice(-(ui.step === 60 ? 16 : 24));
  const max = Math.max(4, ...shown.map(b => b.n));
  const top = Math.ceil(max / 4) * 4;
  $("rythme-unit").textContent = ui.step === 60 ? "heure" : "quart d'heure";
  $("rythme-leg-susp").hidden = !shown.some(b => b.susp);
  const lbl = t => { const d = new Date(t); return ui.step === 60 ? d.getHours() + " h" : d.getHours() + "h" + String(d.getMinutes()).padStart(2, "0"); };
  $("rythme-chart").setAttribute("aria-label", "Amendements examinés : " + shown.map(b => lbl(b.t) + " " + (b.susp ? "suspension" : b.n)).join(", "));
  $("rythme-chart").innerHTML = `<div class="lp-chart__y lp-num">${[4, 3, 2, 1, 0].map(k => `<span>${top * k / 4}</span>`).join("")}</div>
    <div class="lp-chart__plot"><div class="lp-chart__grid"><span></span><span></span><span></span><span></span><span></span></div>
    <div class="lp-chart__bars">${shown.map((b, i) => b.susp ? `<div class="lp-chart__bar lp-chart__bar--susp" style="height:100%" title="${lbl(b.t)} : suspension"></div>`
      : `<div class="lp-chart__bar ${enDirect && i === shown.length - 1 ? "lp-chart__bar--now" : ""}" style="height:${(b.n / top * 100).toFixed(1)}%" title="${lbl(b.t)} : ${b.n}">${b.n ? `<span class="lp-num">${b.n}</span>` : ""}</div>`).join("")}</div></div>
    <div class="lp-chart__x lp-num">${shown.map((b, i) => `<span>${shown.length > 12 && i % 2 ? "" : lbl(b.t)}</span>`).join("")}</div>`;
  if (srv) { renderRythmeScript(R, times); return; }
  $("rythme-faits").hidden = true;
  // Indicateurs (relevé de la page)
  const aid = activeId(), s = statsOf(amdts(aid));
  const rate = rateLastHour();
  const span = timed.length ? (now - Math.min(...timed.map(x => x.t))) / 3600000 : 0;
  const avg = timed.length && span > 0.25 ? Math.round(timed.length / span) : null;
  const r = rate || avg;
  const eta = r && s.restants ? hm(now + s.restants / r * 3600000) : null;
  $("rythme-counters").innerHTML =
    counter("Dernière heure", rate == null ? "—" : String(rate), null, "amendements examinés") +
    counter("Moyenne", avg == null ? "—" : avg + " / h", null, "depuis le premier vote relevé") +
    counter("Relevés", String(timed.length), null, "votes horodatés aujourd'hui") +
    counter("Fin du texte estimée", eta ? "vers " + eta : "—", null, s.restants ? plural(s.restants, "amendement restant", "amendements restants") + " au rythme actuel" : "aucun amendement restant");
  $("rythme-note").textContent = `Le Sénat ne publie pas l'heure de chaque vote. Cette page note l'heure à laquelle elle voit chaque sort apparaître (contrôle toutes les ${TICK_SECONDS} s) et garde cet historique dans ce navigateur pour la journée. Laissez-la ouverte pendant la séance pour un graphique complet.` + (untimed ? ` ${plural(untimed, "amendement examiné")} quand la page était fermée ${untimed > 1 ? "ne sont" : "n'est"} pas daté${untimed > 1 ? "s" : ""} et n'apparai${untimed > 1 ? "ssent" : "t"} pas dans les graphiques.` : "")
    + (st.R && st.R.erreur ? ` (Rythme du script indisponible : ${st.R.erreur})` : st.Rbusy && !st.R ? " Chargement du relevé du script…" : "");
}
// Pas « rond » pour les graduations (entier, au moins 1)
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, x)))); for (const m of [1, 2, 5, 10]) if (m * p >= x) return Math.max(1, m * p); return 10 * p; }
// Courbe en marches : chaque marche est un amendement examiné ; survol, toucher ou flèches pour lire chaque vote.
function drawLine(box, D) {
  const pts = D.pts;
  if (!pts.length) { box.innerHTML = `<p class="lp-empty">Aucun amendement examiné pour l'instant : la courbe démarrera au premier vote.</p>`; box.removeAttribute("tabindex"); return; }
  const W = Math.max(300, Math.round(box.clientWidth || 640)), H = W < 560 ? 240 : 300;
  const pl = 44, pr = 30, pt = 20, pb = 30;
  const t1 = Math.max(D.t1, pts[pts.length - 1].t);
  let t0 = Math.min(D.t0, pts[0].t);
  if (ui.win !== "all") t0 = Math.max(t0, t1 - +ui.win * 60000);
  if (t1 - t0 < 20 * 60000) t0 = t1 - 20 * 60000;
  const x0 = t0, x1 = t1 + (t1 - t0) * 0.015;
  let bi = -1; for (let i = 0; i < pts.length && pts[i].t < t0; i++) bi = i;
  const base = bi >= 0 ? pts[bi].n : 0;
  const vis = []; for (let i = bi + 1; i < pts.length; i++) if (pts[i].t <= x1) vis.push(i);
  const nMax = vis.length ? pts[vis[vis.length - 1]].n : base;
  const stepY = niceStep(Math.max(4, nMax - (ui.win === "all" ? 0 : base)) / 4);
  const yMin = ui.win === "all" ? 0 : Math.floor(base / stepY) * stepY;
  const yTop = yMin + Math.max(1, Math.ceil((nMax - yMin) / stepY)) * stepY;
  const X = t => pl + (t - x0) / (x1 - x0) * (W - pl - pr);
  const Y = n => pt + (1 - (n - yMin) / (yTop - yMin)) * (H - pt - pb);
  const f1 = v => Math.round(v * 10) / 10;
  const lastT = vis.length ? pts[vis[vis.length - 1]].t : t0;
  const endT = D.enDirect ? Math.min(x1, Math.max(Date.now(), lastT)) : lastT;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Cumul des amendements examinés : ${nMax} à ${hm(endT)}">`;
  s += `<defs><pattern id="lp-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" class="hatch-ln"/></pattern></defs>`;
  D.susp.forEach(z => {
    const a = Math.max(z.a, x0), b = Math.min(z.b, x1); if (b <= a) return;
    const xa = f1(X(a)), xb = f1(X(b));
    s += `<rect x="${xa}" y="${pt}" width="${f1(xb - xa)}" height="${H - pt - pb}" fill="url(#lp-hatch)"><title>Suspension ${hm(z.a)} – ${hm(z.b)}${z.src ? " (" + esc(z.src) + ")" : ""}</title></rect>`;
    if (xb - xa > 74) s += `<text x="${f1((xa + xb) / 2)}" y="${pt + 14}" text-anchor="middle" class="susp-lbl">Suspension</text>`;
  });
  for (let v = yMin; v <= yTop + 1e-9; v += stepY) { const y = f1(Y(v)); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" class="${v === yMin ? "base" : "grid"}"/><text x="${pl - 8}" y="${y + 4}" text-anchor="end" class="ax">${v}</text>`; }
  const spanMin = (x1 - x0) / 60000, stepX = (spanMin <= 45 ? 5 : spanMin <= 100 ? 15 : spanMin <= 240 ? 30 : spanMin <= 600 ? 60 : 120) * 60000;
  let lastLx = -1e9;
  for (let t = Math.ceil(x0 / stepX) * stepX; t <= x1; t += stepX) { const x = f1(X(t)); if (x - lastLx < 48) continue; s += `<line x1="${x}" x2="${x}" y1="${H - pb}" y2="${H - pb + 4}" class="base"/><text x="${x}" y="${H - 10}" text-anchor="middle" class="ax">${hmc(t)}</text>`; lastLx = x; }
  let d = `M${f1(X(t0))},${f1(Y(base))}`;
  vis.forEach(i => { d += ` H${f1(X(pts[i].t))} V${f1(Y(pts[i].n))}`; });
  d += ` H${f1(X(endT))}`;
  s += `<path d="${d} V${f1(Y(yMin))} H${f1(X(t0))} Z" class="area"/><path d="${d}" class="trace"/>`;
  if (vis.length && (W - pl - pr) / vis.length >= 7) vis.forEach(i => { s += `<circle cx="${f1(X(pts[i].t))}" cy="${f1(Y(pts[i].n))}" r="2.6" class="dot"/>`; });
  if (vis.length) { const p = pts[vis[vis.length - 1]], lx = X(p.t), right = lx > W - 70; s += `<circle cx="${f1(lx)}" cy="${f1(Y(p.n))}" r="5" class="last"/><text x="${f1(right ? lx - 9 : lx + 9)}" y="${f1(Y(p.n) - 9)}" text-anchor="${right ? "end" : "start"}" class="val">${p.n}</text>`; }
  s += `<line class="guide" x1="0" x2="0" y1="${pt}" y2="${H - pb}" visibility="hidden"/><circle class="seldot" r="5.5" visibility="hidden"/>`;
  s += `<rect class="hit" x="${pl}" y="0" width="${W - pl - pr}" height="${H - pb}" fill="transparent"/></svg><div class="lp-tip" hidden></div>`;
  box.innerHTML = s;
  const svg = box.querySelector("svg"), guide = svg.querySelector(".guide"), sd = svg.querySelector(".seldot"), tip = box.querySelector(".lp-tip");
  const show = i => {
    if (i == null || !pts[i] || pts[i].t < x0 || pts[i].t > x1) { guide.setAttribute("visibility", "hidden"); sd.setAttribute("visibility", "hidden"); tip.hidden = true; return; }
    const p = pts[i], x = X(p.t), y = Y(p.n);
    guide.setAttribute("x1", x); guide.setAttribute("x2", x); guide.setAttribute("visibility", "visible");
    sd.setAttribute("cx", x); sd.setAttribute("cy", y); sd.setAttribute("visibility", "visible");
    tip.innerHTML = D.tip(i); tip.hidden = false;
    const k = box.clientWidth / W, px = x * k, py = y * k, tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.max(0, Math.min(box.clientWidth - tw, px - tw / 2)) + "px";
    tip.style.top = (py - th - 14 >= 0 ? py - th - 14 : py + 16) + "px";
  };
  const pick = ev => {
    const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) * W / r.width;
    let best = null, bd = Infinity;
    vis.forEach(i => { const dd = Math.abs(X(pts[i].t) - px); if (dd <= bd) { bd = dd; best = i; } });
    ui.sel = best; show(best);
  };
  svg.addEventListener("pointermove", pick);
  svg.addEventListener("pointerdown", pick);
  svg.addEventListener("pointerleave", ev => { if (ev.pointerType === "mouse" && document.activeElement !== box) { ui.sel = null; show(null); } });
  box.tabIndex = 0;
  box.setAttribute("aria-label", "Courbe des amendements examinés. Flèches gauche et droite pour passer d'un amendement à l'autre.");
  box.onkeydown = ev => {
    if (!vis.length) return;
    let k = vis.indexOf(ui.sel);
    if (ev.key === "ArrowLeft") k = k < 0 ? vis.length - 1 : Math.max(0, k - 1);
    else if (ev.key === "ArrowRight") k = k < 0 ? vis.length - 1 : Math.min(vis.length - 1, k + 1);
    else if (ev.key === "Home") k = 0;
    else if (ev.key === "End") k = vis.length - 1;
    else if (ev.key === "Escape") { ui.sel = null; show(null); return; }
    else return;
    ev.preventDefault(); ui.sel = vis[k]; show(ui.sel);
  };
  box.onblur = () => { ui.sel = null; show(null); };
  if (ui.sel != null && vis.includes(ui.sel)) show(ui.sel);
}
function renderRythmeAttente() {
  $("rythme-chart").innerHTML = `<p class="lp-empty">${st.R && st.R.erreur ? "Rythme indisponible pour ce texte : " + esc(st.R.erreur) : "Chargement du rythme de ce texte…"}</p>`;
  $("rythme-counters").innerHTML = ""; $("rythme-faits").hidden = true; $("rythme-note").textContent = "";
}
// Indicateurs et points marquants calculés par le script (?api=rythme)
function renderRythmeScript(R, times) {
  const now = Date.now(), s = R.stats || {};
  const hmM = m => m == null ? "" : hm(mToT(m));
  const lastHour = s.derniereHeure != null ? s.derniereHeure : (R.enDirect ? times.filter(t => t >= now - 3600000).length : null);
  const P = R.projection;
  $("rythme-counters").innerHTML =
    counter("Dernière heure", lastHour == null ? "—" : fr1(lastHour) + " / h", null, s.derniereHeure != null ? "hors suspensions" : "amendements examinés") +
    counter("Moyenne", s.parHeure == null ? "—" : fr1(s.parHeure) + " / h", null, s.minutesEffectives ? "sur " + dur(s.minutesEffectives * 60000) + " de séance effective" : "pas encore assez de recul") +
    counter("Examinés", String(s.examines || 0), R.total ? (R.total - R.restants) / R.total : null, R.enDirect ? "aujourd'hui, heures relevées par le script" : "le " + ((R.jours || []).find(j => j.jour === R.jour) || {}).libelle) +
    counter("Restant à examiner", P && R.restants ? "≈ " + fr1(P.heures) + " h" : "—", null, R.restants ? plural(R.restants, "amendement", "amendements") + (P ? " · au " + P.source : "") : "aucun amendement restant");
  // Points marquants
  const items = [];
  const fe = R.finEtat;
  if (fe && s.examines) items.push({ t: fe.type === "levee" ? "Séance levée" : fe.type === "fin probable" ? "Fin probable des travaux sur ce texte" : fe.type === "suspension probable" ? "Suspension probable" : "Aucun vote depuis " + fe.depuis + " min",
    m: (fe.type === "levee" ? "à " : "dernier vote à ") + hmM(fe.m) + " · " + fe.source, b: "" });
  (R.suspensions || []).forEach(x => items.push({ t: `Suspension ${hmM(x.debut)} – ${hmM(x.fin)}`, m: x.source, b: dur((x.fin - x.debut) * 60000) }));
  (R.lents || []).slice(0, 4).forEach(x => items.push({ t: "Amdt n° " + x.nums[0] + (x.nums.length > 1 ? ` et ${x.nums.length - 1} autre${x.nums.length > 2 ? "s" : ""}` : ""), m: [x.article, x.auteur + (x.groupe ? " (" + x.groupe + ")" : ""), x.commune ? "discussion commune" : "", "voté à " + hmM(x.fin)].filter(Boolean).join(" · "), b: dur(x.duree * 60000) }));
  (R.rapides || []).slice(0, 2).forEach(x => items.push({ t: `Série rapide : ${x.n} amendements`, m: (x.articles || []).join(", ") + " · " + hmM(x.debut != null ? x.debut : x.fin) + " – " + hmM(x.fin), b: dur(((x.fin - (x.debut != null ? x.debut : x.fin)) || 1) * 60000) }));
  if (R.cumul && (R.jours || []).length > 1 && R.cumul.parHeure) items.push({ t: "Sur tout l'examen du texte", m: `${R.cumul.examines} amendements en ${(R.jours || []).length} jours de séance relevés`, b: fr1(R.cumul.parHeure) + " / h" });
  $("rythme-faits").hidden = !items.length;
  $("rythme-faits-sub").textContent = shortTxt(R.texte);
  $("rythme-faits-list").innerHTML = items.map(x => `<li class="lp-amdt"><div class="lp-amdt__main"><span class="body-strong">${esc(x.t)}</span><span class="small lp-amdt__meta">${esc(x.m)}</span></div>${x.b ? `<span class="lp-vote lp-vote--a-venir lp-num">${esc(x.b)}</span>` : ""}</li>`).join("");
  $("rythme-note").textContent = `Heures relevées chaque minute par votre script Google, même quand cette page est fermée (tant que son déclencheur tourne).`
    + ` Texte : ${shortTxt(R.texte) || "texte en séance"}.`
    + (R.debutObservation != null && R.enDirect ? ` Relevé du jour commencé à ${hmM(R.debutObservation)}.` : "")
    + ` Suspensions : ${R.cra ? "heures exactes du compte rendu du Sénat" : "déduites des pauses sans vote, de l'ordre du jour et des heures de repas (remplacées par les heures du compte rendu dès sa publication)"}.`
    + (st.Rat ? ` Mis à jour à ${hm(st.Rat)}.` : "");
}

// ===================== Onglet Bilan =====================
function renderBilan() {
  const S = st.S || {}, B = bilanOk();
  // Choix du texte : tous les textes du jour (bilan du script, ?api=bilan) ou un seul
  const activeUrl = (S.texte && S.texte.url) || "";
  let bil, scope, nTextes = 1, detail = !!B;
  if (B) {
    if (ui.bTxt && !B.textes.some(t => t.url === ui.bTxt)) ui.bTxt = "";
    $("bilan-chips").innerHTML = `<button type="button" class="lp-chip" data-btxt="" aria-pressed="${!ui.bTxt}">Tous les textes du jour</button>`
      + B.textes.map(t => `<button type="button" class="lp-chip" data-btxt="${esc(t.url)}" aria-pressed="${t.url === ui.bTxt}">${t.url === activeUrl ? '<span class="lp-chip__dot" title="En séance"></span>' : ""}${esc(shortTxt(t))}</button>`).join("");
    const T = ui.bTxt && B.textes.find(t => t.url === ui.bTxt);
    bil = T ? T.groupes : B.groupes;
    nTextes = T ? 1 : B.textes.length;
    scope = (T ? shortTxt(T) + (T.sort ? " · " + T.sort : "") : plural(B.textes.length, "texte inscrit", "textes inscrits") + " aujourd'hui") + " · mis à jour à " + hm(B.maj || st.Bat) + (st.Bbusy ? " · actualisation…" : "");
  } else {
    // Script pas encore à jour, ou bilan en cours de calcul : bilan du texte en séance seulement
    $("bilan-chips").innerHTML = "";
    bil = S.bilan || [];
    scope = (shortTxt(S.texte) ? "Texte en séance : " + shortTxt(S.texte) : "")
      + (st.Bbusy ? " · calcul du bilan de tous les textes du jour…" : st.B && st.B.erreur ? " · bilan de tous les textes indisponible (" + st.B.erreur + ")" : "");
  }
  const sum = k => bil.reduce((a, r) => a + (+r[k] || 0), 0);
  const tot = { total: sum("total"), adoptes: sum("adoptes"), rejetes: sum("rejetes"), retires: sum("retires"), tombes: sum("tombes"), autres: sum("autres"), restants: sum("restants") };
  const ex = tot.total - tot.restants;
  $("bilan-counters").innerHTML =
    counter("Déposés", String(tot.total), null, nTextes > 1 ? "sur " + nTextes + " textes, en séance" : "sur ce texte, en séance") +
    counter("Adoptés", String(tot.adoptes), ex ? tot.adoptes / ex : 0, ex ? Math.round(tot.adoptes / ex * 100) + " % des examinés" : "aucun examiné") +
    counter("Rejetés", String(tot.rejetes), ex ? tot.rejetes / ex : 0, ex ? Math.round(tot.rejetes / ex * 100) + " % des examinés" : "aucun examiné") +
    counter("Restants", String(tot.restants), tot.total ? tot.restants / tot.total : 0, "à examiner");
  $("bilan-scope").textContent = scope;
  const max = Math.max(1, ...bil.map(r => +r.total || 0));
  const w = (v) => ((+v || 0) / max * 100).toFixed(2) + "%";
  const rate = r => { const e = (+r.total || 0) - (+r.restants || 0); return e ? Math.round((+r.adoptes || 0) / e * 100) + " %" : "—"; };
  const autresDetail = r => detail ? (+r.autres || 0) - (+r.retires || 0) - (+r.tombes || 0) : (+r.autres || 0);
  const cols = detail ? ["Déposés", "Adoptés", "Rejetés", "Retirés", "Tombés", "Autres", "Restants"] : ["Déposés", "Adoptés", "Rejetés", "Autres", "Restants"];
  const vals = r => detail ? [r.total, r.adoptes, r.rejetes, r.retires, r.tombes, autresDetail(r), r.restants] : [r.total, r.adoptes, r.rejetes, r.autres, r.restants];
  const row = (r, foot) => `<tr><td${foot ? "" : ` title="${esc(GROUPES[r.groupe] || "")}"`}><strong>${esc(r.groupe)}</strong>${!foot && GROUPES[r.groupe] ? `<div class="small lp-muted" style="white-space:normal">${esc(GROUPES[r.groupe])}</div>` : ""}</td>
    ${vals(r).map(v => `<td class="lp-num">${+v || 0}</td>`).join("")}<td class="lp-num">${rate(r)}</td>
    <td class="bar">${foot ? "" : `<div class="lp-stack" role="img" aria-label="${esc(r.groupe)} : ${r.adoptes} adoptés, ${r.rejetes} rejetés, ${r.autres} autres, ${r.restants} restants"><span class="lp-s-adopte" style="width:${w(r.adoptes)}"></span><span class="lp-s-rejete" style="width:${w(r.rejetes)}"></span><span class="lp-s-autre" style="width:${w(r.autres)}"></span><span class="lp-s-restant" style="width:${w(r.restants)}"></span></div>`}</td></tr>`;
  $("bilan-table").innerHTML = bil.length ? `<thead><tr><th>Groupe</th>${cols.map(c => `<th>${c}</th>`).join("")}<th>Taux d'adoption</th><th></th></tr></thead>
    <tbody>${bil.slice().sort((a, b) => b.total - a.total).map(r => row(r)).join("")}</tbody><tfoot>${row(Object.assign({ groupe: "Total" }, tot), true)}</tfoot>`
    : `<tbody><tr><td class="lp-muted">${st.Bbusy ? "Calcul du bilan en cours (jusqu'à une minute la première fois)…" : "Le script n'a pas renvoyé de bilan par groupe."}</td></tr></tbody>`;
  // Par sort, pour chaque texte du jour
  const rows = (S.textes || []).map(x => { const id = (textInfo(x) || {}).id; const list = amdts(id); const c = k => list.filter(a => a.kind === k).length; return { x, id, n: list.length, ad: c("adopte"), rj: c("rejete"), rt: c("retire"), tb: c("tombe"), ns: c("nonsoutenu"), ir: c("irrecevable") + c("autre"), re: list.filter(a => !a.kind).length }; });
  const T0 = k => rows.reduce((a, r) => a + r[k], 0);
  // Tableaux prêts à coller dans Excel (bouton « Copier pour Excel »)
  const sk = ["n", "ad", "rj", "rt", "tb", "ns", "ir", "re"];
  ui.copie = {
    groupes: [["Groupe", ...cols, "Taux d'adoption"], ...bil.slice().sort((a, b) => b.total - a.total).map(r => [r.groupe, ...vals(r).map(v => +v || 0), rate(r)]), ["Total", ...vals(tot).map(v => +v || 0), rate(tot)]],
    sorts: [["Texte", "En séance", "Adoptés", "Rejetés", "Retirés", "Tombés", "Non soutenus", "Irrecevables / autres", "Restants"], ...rows.map(r => [shortTxt(r.x), ...sk.map(k => r[k])]), ["Total du jour", ...sk.map(T0)]],
  };
  $("bilan-sorts").innerHTML = `<thead><tr><th>Texte</th><th>En séance</th><th>Adoptés</th><th>Rejetés</th><th>Retirés</th><th>Tombés</th><th>Non soutenus</th><th>Irrecevables / autres</th><th>Restants</th></tr></thead><tbody>${rows.map(r => `<tr><td>${r.id === activeId() ? "<strong>" : ""}${esc(shortTxt(r.x))}${r.id === activeId() ? "</strong>" : ""}</td>${["n", "ad", "rj", "rt", "tb", "ns", "ir", "re"].map(k => `<td class="lp-num">${st.texts[r.id] && st.texts[r.id].live ? r[k] : "…"}</td>`).join("")}</tr>`).join("")}</tbody><tfoot><tr><td>Total du jour</td>${["n", "ad", "rj", "rt", "tb", "ns", "ir", "re"].map(k => `<td class="lp-num">${T0(k)}</td>`).join("")}</tr></tfoot>`;
}

// ===================== Onglet Calendrier =====================
function renderCalendrier() {
  const cal = st.CAL;
  if (!cal || cal.erreur || !cal.aujourdhui) {
    $("cal-grid").innerHTML = `<p class="lp-empty" style="grid-column:1 / -1">${cal && cal.erreur ? "Calendrier indisponible : " + esc(cal.erreur) : "Chargement du calendrier…"}</p>`;
    $("cal-title").textContent = ""; $("cal-day-title").textContent = ""; $("cal-day").innerHTML = ""; return;
  }
  const auj = cal.aujourdhui, seances = {}, enreg = new Set(cal.enregistres || []);
  (cal.aVenir || []).forEach(j => { seances[j.jour] = j; });
  if (!ui.calMois) ui.calMois = auj.slice(0, 6);
  const sel = ui.calSel || auj;
  const an = +ui.calMois.slice(0, 4), mo = +ui.calMois.slice(4, 6) - 1;
  const premier = new Date(an, mo, 1), decal = (premier.getDay() + 6) % 7, nbj = new Date(an, mo + 1, 0).getDate();
  $("cal-title").textContent = premier.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  let h = ["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map(d => `<span class="lp-cal__dow" aria-hidden="true">${d}</span>`).join("");
  for (let k = 0; k < decal; k++) h += "<span></span>";
  for (let d = 1; d <= nbj; d++) {
    const j = an + String(mo + 1).padStart(2, "0") + String(d).padStart(2, "0");
    const cls = [seances[j] && "is-seance", enreg.has(j) && "is-enreg", j === auj && "is-today", j < auj && "is-past"].filter(Boolean).join(" ");
    const lab = jourLib(j) + (seances[j] ? ", séance prévue" : "") + (enreg.has(j) ? ", rythme enregistré" : "");
    h += `<button type="button" class="${cls}" data-jour="${j}" aria-pressed="${sel === j}" aria-label="${esc(lab)}">${d}</button>`;
  }
  $("cal-grid").innerHTML = h;
  const jl = jourLib(sel);
  $("cal-day-title").textContent = jl.charAt(0).toUpperCase() + jl.slice(1) + (sel === auj ? " (aujourd'hui)" : "");
  let dh = "";
  if (seances[sel]) dh += seances[sel].creneaux.map(c => `<div class="lp-creneau"><span class="body-strong">${esc(c.titre)}</span><ul class="small">${c.points.map(p => `<li>${esc(p)}</li>`).join("")}</ul></div>`).join("");
  else dh += `<p class="small lp-muted">${sel < auj ? "Jour passé : l'ordre du jour n'est plus affiché ici." : "Pas de séance prévue à l'ordre du jour publié."}</p>`;
  if (enreg.has(sel)) dh += `<div style="margin-top:14px"><button type="button" class="lp-btn lp-btn--primary lp-btn--sm" data-rythme-jour="${sel}">Voir le rythme de ce jour</button></div>`;
  if (sel === auj) dh += `<div style="margin-top:10px"><a class="lp-btn lp-btn--secondary lp-btn--sm" href="#seance">Suivre la séance</a></div>`;
  $("cal-day").innerHTML = dh;
}

// ===================== Onglets =====================
const VIEWS = ["seance", "derouleur", "textes", "rythme", "bilan", "calendrier", "suivis"];
function showView(v) {
  if (!VIEWS.includes(v)) v = "seance";
  ui.view = v;
  document.querySelectorAll(".lp-view").forEach(el => el.hidden = el.dataset.view !== v);
  document.querySelectorAll('.lp-tabs a, .lp-bottomnav a').forEach(a => { if (a.getAttribute("href") === "#" + v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  $("aller").hidden = true;
  renderAll();
  if (st.S) refreshExtras(false);
  if (v === "calendrier" && !st.CAL) loadCal();
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", () => showView(location.hash.slice(1)));
const copyText = (rows, btn) => {
  const txt = rows.map(r => r.join("\t")).join("\n");
  const ok = () => { const t = btn.textContent; btn.textContent = "Copié"; setTimeout(() => { btn.textContent = t; }, 1600); };
  if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, () => {});
};
document.addEventListener("click", ev => {
  const o = ev.target.closest("[data-open-txt]"); if (o) { ev.preventDefault(); ui.derTxt = o.dataset.openTxt; ui.lastScrolled = null; if (location.hash !== "#derouleur") location.hash = "#derouleur"; else renderAll(); return; }
  const ga = ev.target.closest("[data-goto-amd]"); if (ga) { ui.derTxt = ga.dataset.gotoTxt; ui.pendingGoto = ga.dataset.gotoAmd; ui.lastScrolled = null; if (location.hash !== "#derouleur") location.hash = "#derouleur"; else renderAll(); return; }
  const gt = ev.target.closest("[data-goto]"); if (gt && !ev.target.closest("a")) { gotoAmdt(gt.dataset.goto); return; }
  if (ev.target.closest("#aller")) { if (ui.curAmdid) gotoAmdt(ui.curAmdid); return; }
  const ob = ev.target.closest("[data-obj]"); if (ob) { ui.open[ob.dataset.obj] = !ui.open[ob.dataset.obj]; renderDerouleur(); return; }
  if (ev.target.closest("[data-showall]")) { ui.showAll = !ui.showAll; renderDerouleur(); return; }
  const c = ev.target.closest("#der-chips [data-txt]"); if (c) { ui.derTxt = c.dataset.txt; ui.lastScrolled = null; ui.showAll = false; renderAll(); return; }
  const rt = ev.target.closest("#rythme-chips [data-rtxt]"); if (rt) { if (ui.rTxt !== rt.dataset.rtxt) { ui.rTxt = rt.dataset.rtxt; ui.rJour = ""; ui.sel = null; st.R = null; st.Rat = 0; st.Rbusy = false; loadRythme(false); } renderAll(); return; }
  const rj = ev.target.closest("#rythme-days [data-rjour]"); if (rj) { ui.rJour = rj.dataset.rjour; ui.sel = null; st.R = null; st.Rat = 0; st.Rbusy = false; loadRythme(false); renderAll(); return; }
  const rw = ev.target.closest("#rythme-win [data-win]"); if (rw) { ui.win = rw.dataset.win; ui.sel = null; document.querySelectorAll("#rythme-win button").forEach(b => b.setAttribute("aria-pressed", b === rw)); renderAll(); return; }
  const bt = ev.target.closest("#bilan-chips [data-btxt]"); if (bt) { ui.bTxt = bt.dataset.btxt; renderAll(); return; }
  const r = ev.target.closest("#rythme-step [data-step]"); if (r) { ui.step = +r.dataset.step; document.querySelectorAll("#rythme-step button").forEach(b => b.setAttribute("aria-pressed", b === r)); renderAll(); return; }
  const cp = ev.target.closest("[data-copie]"); if (cp) { copyText((ui.copie && ui.copie[cp.dataset.copie]) || [], cp); return; }
  const cj = ev.target.closest("[data-jour]"); if (cj) { ui.calSel = cj.dataset.jour; renderCalendrier(); return; }
  const cm = ev.target.closest("[data-mois]"); if (cm) { const d = new Date(+ui.calMois.slice(0, 4), +ui.calMois.slice(4, 6) - 1 + (+cm.dataset.mois), 1); ui.calMois = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0"); renderCalendrier(); return; }
  const cr = ev.target.closest("[data-rythme-jour]"); if (cr) { const j = cr.dataset.rythmeJour; ui.rTxt = ""; ui.rJour = st.CAL && j === st.CAL.aujourdhui ? "" : j; ui.sel = null; st.R = null; st.Rat = 0; st.Rbusy = false; location.hash = "#rythme"; loadRythme(false); return; }
  const sp = ev.target.closest("[data-suppr]"); if (sp) { P.suivis.splice(+sp.dataset.suppr, 1); savePrefs(); renderAll(); return; }
});
// Filtres du dérouleur
["f-art", "f-grp", "f-st"].forEach(id => $(id).addEventListener("change", () => { ui.f.art = $("f-art").value; ui.f.grp = $("f-grp").value; ui.f.statut = $("f-st").value; renderDerouleur(); }));
let fqTimer; $("f-q").addEventListener("input", () => { clearTimeout(fqTimer); fqTimer = setTimeout(() => { ui.f.q = $("f-q").value; renderDerouleur(); }, 200); });
$("der-current").addEventListener("keydown", ev => { const gt = ev.target.closest("[data-goto]"); if (gt && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); gotoAmdt(gt.dataset.goto); } });
$("der-follow").addEventListener("change", () => { ui.lastScrolled = null; renderAll(); });
// Mes suivis
$("s-form").addEventListener("submit", ev => {
  ev.preventDefault();
  const t = $("s-type").value; let v = $("s-val").value.trim(); if (!v) return;
  if (t === "senateur") v = v.replace(/^(M\.|Mme|MM\.|Mmes)\s+/i, "").toUpperCase();
  if (t === "amdt") v = v.toUpperCase();
  if (!P.suivis.some(s => s.t === t && s.v === v)) P.suivis.push({ t, v });
  $("s-val").value = ""; savePrefs(); renderAll();
});
$("s-notif").addEventListener("click", () => {
  if (!("Notification" in window)) { ui.sEtat = true; $("s-etat").textContent = "Les notifications ne sont pas disponibles sur ce navigateur. Sur iPhone, installez d'abord l'application sur l'écran d'accueil."; return; }
  Notification.requestPermission().then(() => { ui.sEtat = false; renderAll(); notifier(); });
});
$("s-enr").addEventListener("click", () => {
  P.mail = $("s-mail").value.trim(); P.seuil = Math.max(1, Math.min(100, +$("s-seuil").value || 10)); $("s-seuil").value = P.seuil;
  if (!P.profil) P.profil = "app-" + Math.random().toString(36).slice(2, 10);
  savePrefs();
  const cibles = P.suivis.map(s => s.t === "article" ? s.v.replace(/^Article/i, "article") : s.v).join("\n");
  ui.sEtat = true; $("s-etat").textContent = "Enregistrement…";
  postJSON({ action: "suivi", profil: P.profil, src: "", cibles, seuil: P.seuil, mail: P.mail }).then(r => {
    $("s-etat").textContent = r && r.erreur ? "Échec : " + r.erreur : P.mail ? `Alertes e-mail enregistrées pour ${P.mail} (${plural(P.suivis.length, "suivi")}, à ${P.seuil} amendements).` : "Suivis enregistrés sur le relais, sans e-mail.";
  }).catch(e => { $("s-etat").textContent = "Échec de l'enregistrement : " + e.message; });
});
let rsTimer; window.addEventListener("resize", () => { clearTimeout(rsTimer); rsTimer = setTimeout(() => { if (ui.view === "rythme") renderAll(); }, 150); });

function renderAll() {
  if (!st.S) return;
  const ph = detectPhase(); st.ph = ph;
  renderCommon(); setHeaderStatus(ph);
  if (ui.view === "seance") renderSeance(ph);
  if (ui.view === "derouleur") renderDerouleur();
  if (ui.view === "textes") renderTextes();
  if (ui.view === "suivis") renderSuivis();
  if (ui.view === "rythme") renderRythme();
  if (ui.view === "bilan") renderBilan();
  if (ui.view === "calendrier") renderCalendrier();
}

// ===================== Boucle d'actualisation =====================
let tickN = 0, busy = false;
async function cycle(force) {
  if (busy) return; busy = true; $("btn-refresh").classList.add("is-spinning");
  const slow = force || tickN % SLOW_EVERY === 0; tickN++;
  const errs = [];
  try {
    if (slow || !st.S) await loadScript().catch(e => errs.push("script Google (" + e.message + ")"));
    const aid = activeId();
    const jobs = [];
    if (slow) jobs.push(loadLives().catch(e => { st.lives = null; errs.push("direct vidéo"); }));
    for (const id of Object.keys(st.texts)) if (id === aid || slow || !st.texts[id].live) jobs.push(loadText(id, id === aid).catch(e => { if (id === aid) errs.push("flux du Sénat"); }));
    await Promise.all(jobs);
    if (st.S) refreshExtras(force);
    if (st.S) {
      recordSorts();
      trackPhase(detectPhase());
      st.lastOk = Date.now();
    }
    $("alert").hidden = !errs.length;
    if (errs.length) $("alert-txt").textContent = "Sans réponse : " + errs.join(", ") + ". Nouvel essai automatique.";
    renderAll();
    notifier();
  } finally { busy = false; $("btn-refresh").classList.remove("is-spinning"); tick(); }
}
// Page cachée : on continue à suivre la séance seulement si des alertes de suivis sont attendues.
const veille = () => P.suivis.length > 0 && "Notification" in window && Notification.permission === "granted";
function tick() {
  if (!st.lastOk) return;
  const s = Math.round((Date.now() - st.lastOk) / 1000);
  $("updated").textContent = s < 5 ? "mis à jour à l'instant" : s < 60 ? `mis à jour il y a ${s} s` : `mis à jour il y a ${Math.floor(s / 60)} min`;
}
$("btn-refresh").onclick = () => cycle(true);
setInterval(tick, 1000);
setInterval(() => { if (!document.hidden || veille()) cycle(false); }, TICK_SECONDS * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - st.lastOk > TICK_SECONDS * 1000) cycle(true); });
showView(location.hash.slice(1) || "seance");
cycle(true);
// Installation comme application (GitHub Pages, en https) : fonctionnement hors ligne et mises à jour automatiques
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
