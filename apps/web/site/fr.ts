// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Ouvrir GladOffice',
  navAbout: 'À propos',
  navPrivacy: 'Confidentialité',
  navLicenses: 'Licences et crédits',
  navStyles: 'Styles',
  opensInNewTab: 's’ouvre dans un nouvel onglet',

  // Not found (404.html)
  notFoundTitle: 'Page introuvable',
  notFoundText: 'Il n’y a rien à cette adresse. Le lien est peut-être périmé ou mal saisi.',

  // About
  aboutTitle: 'À propos de GladOffice',
  aboutDescription:
    'GladOffice est une suite bureautique gratuite qui fonctionne dans votre navigateur, sans compte. Vos fichiers restent sur votre appareil.',
  aboutIntro: 'GladOffice est une suite bureautique gratuite qui fonctionne dans votre navigateur.',
  aboutApps:
    'Elle propose des documents, des feuilles de calcul, des présentations, des PDF, du design, des maquettes de sites et d’applications, ainsi que du code et du texte.',
  aboutNoAccount: 'Aucun compte nécessaire.',
  aboutOffline: 'Fonctionne hors ligne.',
  aboutLocal: 'Vos fichiers restent sur votre appareil.',
  aboutFormats: 'Ouvre et enregistre les fichiers Word, Excel, PowerPoint et PDF.',
  aboutAi: 'IA facultative avec le fournisseur de votre choix.',
  versionHeading: 'Version',
  version: 'Version {version}',
  licensesPointer: 'Code source, licences et autorisations : {licenses}.',
  connectorPointer:
    'Les outils d’IA de votre ordinateur, comme Claude Code ou Codex, peuvent travailler dans GladOffice grâce au {connector}.',
  licenseLink: 'Licence',
  thirdPartyNotices: 'Mentions des tiers',
  noticeLink: 'Mentions',
  converterText:
    'Le convertisseur facultatif ouvre et enregistre les anciens fichiers Office et les fichiers OpenDocument (doc, xls, ppt, odt, ods, odp et rtf) à l’aide de LibreOffice, compilé pour WebAssembly et distribué sous la Mozilla Public License 2.0. Son code source : {libreoffice}. Nos modifications et les scripts de compilation : {buildScripts}.',
  contactHeading: 'Contact',
  contactText: 'Vous pouvez envoyer vos questions et suggestions à {email}.',
  privacyPointer: 'Comment GladOffice traite vos données : {privacy}.',

  // Licences & credits
  licensesTitle: 'Licences et crédits',
  licensesDescription:
    'Licences, autorisations et crédits de GladOffice, de ses bibliothèques et des créations réalisées avec GladOffice.',
  openSourceHeading: 'Logiciel open source',
  openSourceText:
    'GladOffice est un logiciel open source sous licence Apache-2.0 : {license}. Code source : {github}. Les composants tiers conservent leurs propres licences.',
  ownershipHeading: 'Vos fichiers vous appartiennent',
  ownershipText:
    'Les documents et autres créations que vous réalisez vous appartiennent. Nous ne revendiquons aucun droit sur eux.',
  permissionHeading: 'Autorisation supplémentaire à la licence Apache-2.0',
  permissionText:
    'En complément de la licence MIT, les documents, diapositives, sites, vidéos, musiques et autres créations que vous réalisez avec les modèles, images, icônes, musiques et sons de GladOffice peuvent être utilisés à toute fin, y compris commerciale, sans attribution et sans joindre de mention de licence.',
  permissionScope:
    'Cette autorisation concerne vos créations. Les polices et les composants tiers conservent leurs propres licences.',
  templatesHeading: 'Modèles',
  templatesText:
    'Les modèles de GladOffice sont réalisés par ses contributeurs avec l’aide de l’IA.',
  templatesGallery:
    'Les modèles de sites de la collection TheGallery sont adaptés de TheGallery de Kyle Provost (licence MIT, copyright 2026 Kyle Provost), également réalisé avec l’aide de l’IA. Tous les modèles sont sous licence MIT, avec l’autorisation supplémentaire ci-dessus pour les créations que vous réalisez à partir de ces modèles.',
  picturesHeading: 'Images',
  picturesText:
    'Les images de GladOffice sont réalisées par ses contributeurs avec l’aide de l’IA et dédiées au domaine public sous CC0 1.0 Universal.',
  picturesGallery:
    'Les images des modèles de sites TheGallery proviennent du code même de ces sites et sont sous licence MIT : TheGallery, copyright 2026 Kyle Provost. Merci. L’attribution et la licence complètes figurent dans {notice}.',
  iconsHeading: 'Icônes',
  iconsText:
    'Phosphor Icons est une bibliothèque d’icônes tierce sous licence MIT. Sa licence complète figure dans {notices}.',
  fontsHeading: 'Polices',
  fontsText:
    'Toutes les familles de polices incluses dans GladOffice sont sous SIL Open Font License (OFL) ou Apache 2.0. Leur incorporation dans les documents est autorisée. Les noms de polices réservés (Reserved Font Names) et les éventuels renommages locaux sont documentés dans {notice} et dans les licences des polices dans {notices}. Les fichiers de polices OFL ne peuvent pas être vendus seuls.',
  musicHeading: 'Musique et sons',
  musicIntro:
    'La musique et les sons de GladOffice sont conservés sous forme de partitions ou de paramètres de synthèse dans le code, et non d’enregistrements.',
  musicScores:
    'Un fichier .gladmusic contient des données musicales : notes, rythme et choix des instruments. Les fichiers de partitions des morceaux originaux comme des morceaux classiques sont sous CC0 1.0 Universal ; voir {scoreLicense}.',
  musicSources:
    'Les partitions classiques proviennent d’éditions imprimées du domaine public et d’encodages sous CC0 ou dans le domaine public. Merci à OpenScore, PDMX, Mutopia et aux autres sources citées dans {notice}.',
  musicSynth:
    'Le son est généré dans votre navigateur par le synthétiseur de GladOffice (code Apache-2.0). Les sons d’instruments sont des fichiers de paramètres de ce synthétiseur, qui font partie du logiciel Apache-2.0 et sont ajustés à partir d’enregistrements sous CC0 ou dans le domaine public, non distribués avec le logiciel. Les sources figurent dans {notice} et {assets}.',
  musicEffects:
    'Les effets sonores sont générés par le synthétiseur à partir de paramètres de synthèse définis dans le code (Apache-2.0). Certains de ces paramètres ont été obtenus par l’analyse d’enregistrements de référence, non distribués avec le logiciel ; voir « Sound effects analysed from recordings » dans {assets}.',
  musicExports:
    'La musique et les sons que vous exportez ou ajoutez à vos présentations sont vos créations et bénéficient de l’autorisation supplémentaire ci-dessus. Cela comprend les fichiers MP3, WAV, FLAC, M4A, les partitions PDF/PNG/SVG et les vidéos.',
  builtOnHeading: 'Projets utilisés et code source',
  builtOnIntro:
    'GladOffice utilise principalement les moteurs et bibliothèques tiers suivants (entre autres) :',
  builtOnSvelte: 'Svelte (presque toute l’interface, sauf Sheets) ;',
  builtOnText:
    'GenOffice de Mainfunc, Inc. (Genspark), Apache-2.0 (l’éditeur de documents et les moteurs de lecture, d’écriture et de conversion des fichiers .docx, .xlsx et .pptx) ;',
  builtOnDocs: 'Tiptap et ProseMirror (Docs) ;',
  builtOnSheets: 'Univer, React, IronCalc et Calamine (Sheets) ;',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract et QuickJS (PDF) ;',
  builtOnCode: 'CodeMirror, marked, KaTeX et Mermaid (Code & Text) ;',
  builtOnMusic: 'VexFlow et tonal (Music) ;',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz et Mediabunny (mise en page, polices et vidéo) ;',
  enginesText:
    'Leurs licences et crédits figurent dans {notices} ; d’autres remerciements figurent dans {notice}.',
  mtxText:
    'Le décodeur MicroType Express (MTX) est sous MPL-2.0. Son code source se trouve dans le dépôt, à l’emplacement {mtx}.',
  trademarksHeading: 'Déclaration',
  trademarksText:
    'GladOffice est un projet indépendant. Il n’est affilié à aucune entreprise ni organisation, notamment Microsoft, Adobe ou Genspark. Word, Excel, PowerPoint, PDF et les autres noms cités sont des marques de leurs propriétaires respectifs, utilisées uniquement pour décrire la compatibilité des formats de fichiers.',
  sourceStatementText:
    'Ce projet n’a procédé au désassemblage ni à la rétro-ingénierie d’aucun logiciel propriétaire à code fermé. L’ensemble du code et des bibliothèques externes utilisés relève du logiciel libre et open source, sous des licences permissives (comme MIT, Apache 2.0 et BSD) ou à copyleft faible (MPL 2.0) ; aucun code sous licence à copyleft fort, comme GPL, AGPL ou LGPL, n’est utilisé.',
  copyrightHeading: 'Questions de droit d’auteur',
  copyrightText:
    'Pour toute question relative au droit d’auteur, contactez {email} en précisant l’élément concerné et les détails afin que nous puissions examiner la situation.',
  scoreLicenseLink: 'Licence des partitions (CC0 1.0)',
  assetModificationsLink: 'Modifications des ressources',

  // Connector (connector.html)
  connectorTitle: 'Connecteur GladOffice',
  connectorDescription:
    'Installez le connecteur GladOffice, un petit programme qui permet aux outils d’IA de votre ordinateur de travailler avec GladOffice.',
  connectorIntro:
    'Les outils d’IA de votre ordinateur, comme Claude Code, Codex ou Cursor, travaillent avec GladOffice grâce à un petit programme sur ce même ordinateur : le connecteur GladOffice. Une page web ou une extension de navigateur ne peut pas remplir ce rôle ; vous l’installez donc une seule fois, en dehors du navigateur.',
  connectorInstallHeading: 'Installer',
  connectorNode:
    'Le connecteur nécessite Node.js 22.12 ou une version ultérieure. Exécutez dans un terminal la commande correspondant à votre système : elle relie vos navigateurs et vos outils d’IA en une seule étape.',
  connectorMacLinux: 'macOS et Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Développeurs (npm)',
  connectorAfter:
    'Redémarrez ensuite les outils d’IA qui étaient déjà ouverts pour qu’ils détectent le connecteur, puis sélectionnez Réessayer dans l’extension de navigateur GladOffice.',
  connectorRemoveHeading: 'Supprimer',
  connectorRemove: 'Pour déconnecter vos navigateurs et vos outils d’IA, exécutez :',
  connectorReleases:
    'Les scripts d’installation font partie de chaque version de GladOffice ({releases}). Ils vérifient la présence de Node.js, puis exécutent la commande de configuration ci-dessus.',
  copy: 'Copier',
  copied: 'Copié',

  // Privacy
  privacyTitle: 'Confidentialité',
  privacyDescription:
    'GladOffice ne collecte aucune information vous concernant. Vos documents ne quittent jamais votre appareil.',
  privacyIntro:
    'GladOffice fonctionne dans votre navigateur. Nous ne collectons aucune information vous concernant et vos documents ne quittent jamais votre appareil.',
  noneHeading: 'Ce que nous n’avons pas',
  noneAnalytics: 'Aucune analyse ni statistique, sous quelque forme que ce soit.',
  noneTracking: 'Aucune publicité ni aucun suivi par des modules de réseaux sociaux.',
  noneAccounts: 'Aucun compte.',
  noneCookies:
    'Nous n’envoyons aucun cookie ni aucune donnée similaire à un serveur. Ce que GladOffice conserve dans votre navigateur (paramètres comme la langue et le thème, fichiers récents, copies de récupération) sert uniquement au fonctionnement de l’application : ces données restent dans votre navigateur, ne sont jamais synchronisées entre appareils et sont supprimées lorsque vous effacez les données de navigation de ce site. Le site lui-même est statique ; l’application fonctionne localement dans votre navigateur.',
  noneFonts:
    'Aucune police externe. Toutes les polices sont hébergées sur notre propre domaine ; nous n’utilisons ni Google Fonts ni aucun autre service de polices.',
  noneResources:
    'Aucune ressource externe. Les modèles et autres fichiers sont hébergés sur notre propre domaine ; nous ne chargeons ni n’intégrons de contenu provenant d’autres sites.',
  documentsHeading: 'Vos documents',
  documentsText:
    'Les documents que vous ouvrez, créez et modifiez ne quittent jamais votre appareil. La liste des fichiers récents et les copies de récupération qui protègent le travail non enregistré sont conservées dans le stockage de votre navigateur (IndexedDB). Le cache hors ligne contient uniquement l’application, les modèles et les polices, jamais vos documents.',
  aiHeading: 'IA',
  aiText:
    'L’IA est désactivée par défaut. Le contenu n’est envoyé, directement de votre navigateur à votre fournisseur d’IA et selon sa politique de confidentialité, qu’après avoir configuré ce fournisseur et cliqué sur Envoyer. Aucun de nos serveurs ne sert d’intermédiaire et vos clés restent sur votre appareil.',
  externalHeading: 'Contenu externe dans les documents',
  externalText:
    'Les images auxquelles un document renvoie sur d’autres sites ne sont pas chargées : GladOffice affiche un emplacement réservé ou un lien à la place. L’ouverture d’un document ne contacte donc jamais un autre site.',
  logsHeading: 'Journaux du serveur',
  logsText:
    'Le site se compose de pages statiques hébergées sur Cloudflare ; nous n’exploitons aucun serveur et ne conservons aucun journal d’accès. Pour fournir les pages et bloquer les attaques, Cloudflare traite les données techniques de chaque visite (comme l’adresse IP, les informations du navigateur et, si nécessaire, un cookie de sécurité) conformément à {cloudflarePolicy}, sans que nous contrôlions ce traitement. Nous avons désactivé toutes les fonctions statistiques facultatives de Cloudflare (comme Web Analytics et les mesures de performances du navigateur) et nos pages ne contiennent aucun script d’analyse ; le tableau de bord affiche uniquement les totaux intégrés à la plateforme, jamais les visiteurs individuels.',
  cloudflarePolicy: 'sa propre politique de confidentialité',
  logsOtherSites:
    'Nos autres sites sous gladoffice.com (les sites de modèles, tmpl… ; de polices, font… ; d’images, img…) et les fichiers du convertisseur de documents sont hébergés de la même manière.',
  extensionHeading: 'Extension du navigateur et outils d’IA sur votre ordinateur',
  extensionText:
    'L’extension de navigateur GladOffice est facultative. Elle fonctionne uniquement sur gladoffice.com, ne demande qu’une autorisation (communiquer avec un programme sur votre ordinateur), ne collecte rien et n’envoie rien sur Internet. Elle transmet uniquement des messages entre la page GladOffice et l’outil en ligne de commande GladOffice sur votre ordinateur, par lequel un outil d’IA que vous exécutez vous-même peut lire et modifier les documents ouverts dans la page. Aucune connexion n’est établie sans votre autorisation sur la page ; celle-ci signale toute connexion d’un outil et vous pouvez vous déconnecter à tout moment. L’application de bureau accepte les mêmes connexions, uniquement depuis votre propre ordinateur. Ce qu’un tel outil transmet à son fournisseur d’IA dépend de cet outil et de ce fournisseur.',
  desktopHeading: 'Applications de bureau et mobiles, ligne de commande',
  desktopText:
    'Les applications de bureau et mobiles et l’outil en ligne de commande ne collectent rien. Dans les applications, l’IA fonctionne comme décrit ci-dessus, à ceci près que les requêtes partent de l’application plutôt que du navigateur et que les clés que vous choisissez de mémoriser sont conservées dans le stockage sécurisé du système. L’outil en ligne de commande n’effectue aucune requête réseau par lui-même.',
  changesHeading: 'Modifications',
  changesText: 'Quand cette page change, nous mettons à jour la date qui figure à la fin.',
  questionsHeading: 'Suggestions et questions',
  questionsText:
    'Vous pouvez proposer des suggestions et poser des questions dans les tickets et les discussions sur GitHub ({github}) ou par e-mail à {email}.',
  updated: 'Dernière mise à jour : {date}',
} satisfies SiteStrings
