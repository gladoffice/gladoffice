<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Une suite bureautique dans le navigateur, conçue pour travailler en local, pour les documents, feuilles de calcul, présentations, PDF, Markdown et HTML. La page d'accueil ouvre directement l'espace de travail. Ni compte, ni serveur applicatif, ni publicité, ni outil d'analyse ne sont nécessaires. L'IA est facultative et utilise une clé que vous fournissez directement au fournisseur de votre choix.

Basée sur GenOffice de Mainfunc, Inc., sous licence Apache-2.0. L'historique d'origine est conservé via le dépôt distant `upstream` ; consultez UPSTREAM.md pour connaître la version de référence exacte.

## Préparation de l'environnement de développement

Pour un clone rapide, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` ne télécharge les fichiers des commits plus anciens que lorsqu'une commande en a besoin.

Après le clonage, puis de nouveau après chaque pull, exécutez les deux commandes à la racine du dépôt :

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git ne contient pas les images des modèles ni les polices hébergées (packs.json les associe à des paquets des versions `assets-*` du dépôt [gladoffice/assets](https://github.com/gladoffice/assets)) ; `bun install` seul les laisse donc manquantes et la compilation s'arrête sur une erreur. Le premier téléchargement représente environ 8,5 Go ; les autres clones et worktrees de la même machine réutilisent les paquets téléchargés. Ensuite, `bun run dev` démarre le serveur de développement.

## Compilation sur Ubuntu

Utilisez Node 22.12+ (24 recommandé), Bun 1.4+, Rust stable, la cible wasm32 et wasm-bindgen-cli 0.2.114 :

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Le site statique est généré dans `dist/`. Servez-le via un serveur HTTP ; ouvrir index.html comme un fichier ne fournit pas les API de modules et de service workers nécessaires. La production nécessite HTTPS. Consultez apps/web/STATIC-HOSTING.md pour la configuration du cache, des types MIME et des en-têtes. Aucun site web n'a été déployé dans le cadre de cette tâche de projet.

## Fichiers et confidentialité

Ouvrez des fichiers locaux ou déposez-les dans la suite. L'API File System Access du navigateur est utilisée lorsqu'elle est prise en charge ; Firefox/Safari utilisent sinon la sélection de fichiers et le téléchargement explicite. Les documents récents, les paramètres et les instantanés de récupération sont stockés dans IndexedDB, localement dans le navigateur. Le stockage du navigateur peut être effacé ou limité par un quota : conservez donc des copies téléchargées des documents importants. L'utilisation hors ligne nécessite que les ressources aient déjà été chargées et mises en cache ; la première ouverture d'un éditeur nécessite ses ressources.

Par défaut, les clés IA restent uniquement en mémoire et peuvent être mémorisées localement sur choix explicite. Elles ne sont jamais envoyées à un serveur GladOffice. Le fournisseur sélectionné reçoit le contenu que vous soumettez et peut facturer l'utilisation de son API. Les politiques CORS du navigateur ou du fournisseur peuvent bloquer certains points d'accès personnalisés. N'exposez pas votre clé sur un hébergement non fiable.

## Vérification et limites

Il s'agit d'un portage en cours, sans garantie d'une équivalence complète dans le navigateur. Consultez docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md et le README web de chaque éditeur pour les mesures et les fonctionnalités natives explicitement non prises en charge. Le rapport final de transmission distingue les vérifications réussies, échouées et non exécutées. Les sources et tests natifs existants peuvent être conservés à des fins de comparaison en dehors du graphe de compilation imposé pour le navigateur ; Electron, la CLI native, les services de mise à jour et le code entreprise ne sont pas des dépendances web.

    bun run check:web
    bun run test:e2e:web

Les navigateurs pris en charge par Playwright et les dépendances système Linux doivent être installés sur la machine de test. Exécutez `bunx playwright install --with-deps chromium firefox webkit` avant la suite couvrant les trois navigateurs. Ne considérez pas l'absence d'un navigateur comme un test réussi.

## Licences

Le code de GladOffice, y compris le code source dérivé du projet amont, est sous licence Apache-2.0 (LICENSE), et les fichiers amont modifiés sont signalés. Les modèles (`packages/templates`) sont sous licence MIT ; les images et les partitions de la bibliothèque musicale sont sous licence CC0-1.0 ; les textes qui paraissent uniquement sur les sites web sont sous licence CC BY-SA 4.0, et les instructions pour IA que l'on peut copier sont sous licence CC0-1.0. Les polices, bibliothèques et copies intégrées de code tiers conservent leurs propres droits d'auteur et licences. NOTICE.md et les mentions tierces générées accompagnent la distribution statique. Le répertoire entreprise `ee/` est supprimé. Les attributions légales et la provenance amont exacte sont conservées, même lorsqu'elles nomment le projet d'origine.
