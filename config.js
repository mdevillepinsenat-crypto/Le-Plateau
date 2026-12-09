// Réglages de l'application Le Plateau. Seule l'adresse du relais est à adapter.
window.CONFIG = {
  // Adresse du relais (Google Apps Script aujourd'hui, Cloudflare ou Scaleway demain).
  relais: "https://script.google.com/macros/s/AKfycbxA2mH5wvd7J5pYaXadXoNTtFsY1c4k-YHz18N6E47XrQKY-iSQEe4hfxVaZjG8Cbx6YA/exec",
  // Rafraîchissement du flux de la séance (secondes).
  rafraichissement: 20,
  // Rythme utilisé pour les heures de passage quand aucune mesure n'est disponible (amendements par heure).
  rythmeParDefaut: 25,
  // Suspensions habituelles (heures décimales) et fin de séance supposée, pour les heures de passage.
  suspensions: [[13, 14.5], [20, 21.5]],
  finDeSeance: 24.5,
};
