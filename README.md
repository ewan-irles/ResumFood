# ResumFood

Journal alimentaire perso à montrer à son médecin : petit-déjeuner, déjeuner, goûter, dîner, avec le ressenti (symptômes et stress de 0 à 5) **après chaque repas**, et export du compte rendu en **PDF** ou en **JPG**.

## Nouveautés v3

- **Repas sauté** : bouton « Pas mangé » sur chaque repas, avec un motif (pas faim, pas le temps, nausée, volontaire, oubli). Il apparaît dans l'historique, les pistes et le PDF.
- **Nouveau logo** : assiette, ligne de pouls et feuille, icônes Android adaptatives régénérées.
- **Interface 2026** : grand titre, carte bento avec anneau de progression, dock flottant en verre dépoli, thème sombre automatique.
- **Rappel de sauvegarde** : bandeau si aucune sauvegarde depuis 14 jours.
- **Données conservées** : même adresse, même base IndexedDB ; les anciennes entrées sont migrées sans perte.

## Nouveautés v2

- **Saisie rapide par cartes** : l'appli apprend vos aliments habituels pour chaque moment de la journée. Un tap sur une carte ajoute l'aliment. Les cartes « Comme hier » et « Habituel » ajoutent un repas entier d'un coup.
- **Ressenti par repas** : symptômes en étiquettes (ballonnements, reflux…), stress de 0 à 5, et une carte « En dehors des repas » pour la nuit.
- **Pistes** : les aliments le plus souvent suivis de symptômes, les aliments bien tolérés, les symptômes fréquents, le moment de la journée et le lien avec le stress. Un aliment « à surveiller » est signalé dès qu'on l'ajoute.
- **Motion** : accordéons, cartes qui « volent » jusqu'à l'assiette, transitions entre onglets, barres animées, vibrations légères, balayage pour changer de jour. Désactivé si le téléphone demande de réduire les animations.
- Les données de la v1 sont converties automatiquement (« café, tartines » devient deux aliments).

- **Confidentialité** : les données restent sur le téléphone (IndexedDB). Rien n'est envoyé sur Internet et rien n'est stocké dans ce dépôt.
- **Hors ligne** : service worker dédié (caches `resumfood-*`, séparés de ceux de Tarpin Faim).
- **Installation (Android)** : ouvrir https://ewan-irles.github.io/ResumFood/ dans Chrome, puis menu ⋮ > **Installer l'application**.
- **Sauvegarde** : Réglages > Exporter une sauvegarde (.json). À faire régulièrement.
- **Zéro dépendance** : le PDF est construit à la main (pages dessinées sur canvas, intégrées en JPEG).

Application personnelle et non officielle. Elle ne remplace pas un avis médical.

## Droits d'auteur

© 2026 Ewan Irles. Tous droits réservés. Voir le fichier [LICENSE](LICENSE).
