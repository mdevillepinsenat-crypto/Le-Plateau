# Le Plateau

Application web, installable sur ordinateur et sur téléphone, pour suivre en direct la séance publique du Sénat.
Outil non officiel : les données viennent des pages publiques du Sénat et d'un relais Google Apps Script,
dont l'adresse se trouve dans `config.js`.

## Onglets

| Onglet | Contenu |
|---|---|
| Séance | étape en cours, amendements autour de celui en discussion, orateurs, dernier scrutin, fil de la séance, ordre du jour, mes suivis à venir |
| Dérouleur | amendement en cours mis en avant, filtres par article, groupe, statut et recherche, couleurs des sorts, discussions communes, identiques, sous-amendements, avis, cosignataires, objet, heures de passage estimées |
| Textes | textes inscrits ce jour, avec leur avancement |
| Rythme | courbe amendement par amendement (survol : heure, numéro, temps passé), barres par heure ou par quart d'heure, points marquants |
| Bilan | par groupe et par sort, pour un texte ou pour tous les textes du jour, avec un bouton « Copier pour Excel » |
| Calendrier | séances prévues, jours dont le rythme est enregistré |
| Mes suivis | suivis par sénateur, groupe, amendement ou article ; notifications sur l'appareil et alertes par e-mail envoyées par le relais |

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | page de l'application |
| `styles.css` | charte Le Plateau (thèmes jour et nuit) |
| `config.js` | **adresse du relais** et réglages (rythme par défaut, suspensions habituelles) |
| `app.js` | fonctionnement de l'application |
| `manifest.webmanifest`, `sw.js`, `icones/` | installation comme application et mises à jour automatiques |

## Mise à jour du dépôt

1. Sur github.com, ouvrir le dépôt, puis « Add file » → « Upload files ».
2. Glisser **le contenu** du dossier (les fichiers et le dossier `icones`), pas le dossier lui-même.
3. « Commit changes ». Après une à deux minutes, la nouvelle version est en ligne.

L'application installée se met à jour d'elle-même au chargement suivant.

## Changer de relais

Modifier la ligne `relais:` de `config.js`. Le reste de l'application ne change pas.
