// Service worker : l'application s'ouvre même sans réseau ; les données viennent toujours du relais et du Sénat.
var VERSION = "plateau-v1";
var FICHIERS = ["./", "index.html", "styles.css", "config.js", "app.js", "manifest.webmanifest", "icones/icone.svg", "icones/icone-180.png", "icones/icone-192.png", "icones/icone-512.png", "icones/icone-maskable-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FICHIERS); }).then(function () { return self.skipWaiting(); }));
});
// Les caches des versions précédentes (dont l'ancienne application « seance-v1 ») sont supprimés.
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
// Fichiers de l'application : réseau d'abord (pour avoir la dernière version), cache en secours.
// Requêtes vers d'autres sites (relais, Sénat, polices) : jamais interceptées.
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) {
    var copie = r.clone();
    caches.open(VERSION).then(function (c) { c.put(e.request, copie); });
    return r;
  }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match("index.html"); }); }));
});
// Un clic sur une alerte ramène l'application au premier plan, sur l'onglet Mes suivis.
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) if ("focus" in cs[i]) return cs[i].focus();
    return self.clients.openWindow("./#suivis");
  }));
});
