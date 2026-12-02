// Service worker : l'application s'ouvre même sans réseau ; les données viennent toujours du relais.
var VERSION = "seance-v1";
var FICHIERS = ["./", "index.html", "styles.css", "config.js", "graphiques.js", "app.js", "manifest.webmanifest", "icones/icone.svg", "icones/icone-180.png", "icones/icone-192.png", "icones/icone-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FICHIERS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
// Fichiers de l'application : réseau d'abord (pour avoir la dernière version), cache en secours.
// Requêtes vers d'autres sites (relais, polices) : jamais interceptées.
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) {
    var copie = r.clone();
    caches.open(VERSION).then(function (c) { c.put(e.request, copie); });
    return r;
  }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match("index.html"); }); }));
});
