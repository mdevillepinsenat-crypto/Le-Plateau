# Suivi de séance

Application web (installable sur téléphone et ordinateur) pour suivre en direct la séance publique du Sénat :
étape en cours, amendement en discussion, dérouleur complet avec avis, cosignataires et heures de passage
estimées, rythme de la séance, bilans par groupe et par article, calendrier, suivis personnels et alertes.

Outil non officiel. Les données viennent des pages publiques du Sénat, lues par un relais
(Google Apps Script aujourd'hui) dont l'adresse se trouve dans `config.js`.

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | page de l'application |
| `styles.css` | mise en forme (thème clair et sombre) |
| `config.js` | **adresse du relais** et réglages (rythme par défaut, suspensions) |
| `app.js` | fonctionnement de l'application |
| `graphiques.js` | graphiques de l'onglet Rythme |
| `manifest.webmanifest`, `sw.js`, `icones/` | installation comme application |

## Mise en ligne sur GitHub Pages

1. Créer un dépôt public sur github.com (par exemple `suivi-seance`).
2. « Add file » → « Upload files » : glisser **le contenu** de ce dossier (pas le dossier lui-même), puis « Commit changes ».
3. « Settings » → « Pages » → « Build and deployment » : Source « Deploy from a branch », branche `main`, dossier `/ (root)`, « Save ».
4. Après une à deux minutes, l'application est en ligne à `https://<compte>.github.io/suivi-seance/`.

## Mise à jour

Déposer les fichiers modifiés de la même façon (« Upload files » remplace les fichiers existants).
L'application se met à jour d'elle-même au chargement suivant.

## Changer de relais

Modifier la ligne `relais:` de `config.js` (passage sur Cloudflare puis Scaleway, par exemple).
Le reste de l'application ne change pas.
