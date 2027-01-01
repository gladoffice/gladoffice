// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Ouvrir {brand}',
  navAbout: 'À propos',
  navPrivacy: 'Confidentialité',
  navLicenses: 'Licences',
  navStyles: 'Styles',
  navHelp: 'Aide',
  navDocs: 'Documentation technique',
  opensInNewTab: 's’ouvre dans un nouvel onglet',

  // Not found (404.html)
  notFoundTitle: 'Page introuvable',
  notFoundText: 'Il n’y a rien à cette adresse. Le lien est peut-être périmé ou mal saisi.',

  // About
  aboutTitle: 'À propos de {brand}',
  aboutDescription:
    'Ce qu’est cette application et ce qu’elle fait, la version en ligne, où trouver son code source et ses licences, et comment nous contacter.',
  aboutIntro:
    '{brand} est une suite bureautique libre et gratuite pour votre navigateur et votre ordinateur.',
  aboutApps:
    'Elle permet de créer des documents, des feuilles de calcul, des présentations, des PDF, des créations graphiques et des maquettes de sites et d’applications, mais aussi de travailler sur des vidéos, des images, des dessins vectoriels, de la musique, du son, du code et du texte.',
  aboutNoAccount: 'Aucun compte requis, aucun suivi.',
  aboutOffline: 'Fonctionne hors ligne.',
  aboutLocal: 'Vos fichiers restent sur votre appareil.',
  aboutFormats: 'Ouvre et enregistre les fichiers Word, Excel, PowerPoint et PDF.',
  aboutAi:
    'L’IA est facultative et utilise le fournisseur de votre choix. La reconnaissance de texte, la suppression d’arrière-plans et d’objets ainsi que la synthèse vocale s’effectuent sur votre appareil.',
  versionHeading: 'Version',
  version: 'Version {version}',
  licensesPointer: 'Code source, licences et autorisations : {licenses}.',
  footerLicence: 'Texte {text} · Images {pictures} · Code {code}',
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
    'GladOffice est un logiciel open source distribué sous l’Apache License 2.0 ({license}). Le code source est disponible sur {github}. Les composants tiers conservent leurs propres licences.',
  ownershipHeading: 'Vos fichiers vous appartiennent',
  ownershipText:
    'Les documents et autres créations que vous réalisez vous appartiennent. Nous ne revendiquons aucun droit sur eux.',
  permissionHeading: 'Autorisation supplémentaire pour vos créations',
  permissionText:
    'Par ailleurs, les documents, diapositives, sites, vidéos, morceaux de musique et autres créations que vous réalisez avec les modèles, les images, les icônes, la musique et les sons de GladOffice peuvent être utilisés à toutes fins, y compris commerciales, sans attribution ni mention de licence.',
  permissionScope:
    'Cette autorisation concerne vos créations. Les polices et les composants tiers conservent leurs propres licences.',
  templatesHeading: 'Modèles',
  templatesText:
    'Les modèles de GladOffice sont réalisés par ses contributeurs avec l’aide de l’IA.',
  websiteTextHeading: 'Textes des sites web et instructions pour l’IA',
  websiteText:
    'Les textes publiés uniquement sur les sites de GladOffice, à savoir les descriptions de styles du site Styles et les articles du site d’aide, sont sous licence {ccBySa}. Les textes également fournis avec l’application ou l’outil en ligne de commande, comme les guides pour l’IA et l’aide intégrée, relèvent de la licence Apache 2.0, au même titre que le code.',
  promptsText:
    'Les instructions que le site de styles et l’application vous proposent de copier sont dédiées au domaine public sous {cc0}.',
  promptsCheck:
    'Vérifiez ce que l’IA génère à partir d’une instruction avant d’utiliser le résultat. Assurez-vous notamment qu’il respecte les droits d’autrui.',
  picturesHeading: 'Images',
  picturesText:
    'Les images de GladOffice sont réalisées par ses contributeurs avec l’aide de l’IA et dédiées au domaine public sous CC0 1.0 Universal.',
  illustrationsText:
    'Certains personnages de la bibliothèque de ressources SVG sont des dessins issus de quatre collections dédiées au domaine public sous CC0 1.0. Il s’agit de Humaaans et d’Open Peeps, créées par Pablo Stanley, et de Toon Characters 1 et de Shape Characters, créées par Kenney. Merci à leurs auteurs. Les dessins ont été redécoupés en éléments distincts et dotés d’un squelette d’animation pour GladOffice. Les personnages d’Open Peeps ont été colorés avec la palette officielle de cette collection. La source de chaque dessin figure dans {assets}.',
  iconsHeading: 'Icônes',
  iconLibrariesText:
    'Les icônes proviennent de bibliothèques d’icônes tierces : Phosphor Icons, Octicons et Fluent UI System Icons sous licence MIT, et Lucide sous licence ISC. Le texte intégral de leurs licences figure dans {notices}.',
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
    'Le son est généré dans votre navigateur par le synthétiseur de GladOffice (code Apache-2.0). Les sons d’instruments sont définis dans des fichiers de paramètres du synthétiseur qui font partie du logiciel sous licence Apache-2.0. Ces paramètres ont été ajustés à partir d’enregistrements sous CC0 ou dans le domaine public, qui ne sont pas distribués avec le logiciel. Les sources figurent dans {notice} et {assets}.',
  musicEffects:
    'Les effets sonores sont générés par le synthétiseur à partir de paramètres de synthèse définis dans le code (Apache-2.0). Certains de ces paramètres ont été obtenus en analysant des enregistrements de référence qui ne sont pas distribués avec le logiciel. Consultez la section « Sound effects analysed from recordings » dans {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract et QuickJS (PDF ; Tesseract reconnaît aussi le texte dans les images) ;',
  builtOnCode: 'CodeMirror, marked, KaTeX et Mermaid (Code & Text) ;',
  builtOnMusic: 'VexFlow et tonal (Music) ;',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz et Mediabunny (mise en page, polices et vidéo) ;',
  builtOn3d: 'three.js (modèles et scènes 3D) ;',
  builtOnPictures:
    'ONNX Runtime, U²-Net (suppression de l’arrière-plan des images) et MI-GAN (suppression d’objets et d’imperfections ; entraîné sur le jeu de données Places2, que ses auteurs mettent à disposition pour la recherche universitaire et l’enseignement) ;',
  builtOnUpscale:
    'Real-ESRGAN (agrandissement d’images ; ses auteurs l’ont entraîné sur les jeux d’images DF2K et OST. DIV2K, qui fait partie de DF2K, est « mis à disposition uniquement à des fins de recherche universitaire ») ;',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba et pypinyin (synthèse vocale hors ligne ; les données d’entraînement des voix chinoises de Kokoro ont été concédées sous licence par LongMaoData) ;',
  builtOnSpeechToText: 'Whisper, Silero VAD et OpenCC (reconnaissance vocale hors ligne) ;',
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
    'Aucun cookie ni donnée similaire n’est envoyé à un serveur. GladOffice conserve dans votre navigateur uniquement ce qui est nécessaire à son fonctionnement : vos paramètres (langue, thème, nom utilisé pour les commentaires…), la liste de vos fichiers récents et vos copies de récupération. Ces données restent dans le navigateur, sans synchronisation entre appareils. Elles sont supprimées lorsque vous effacez les données du site dans votre navigateur. Depuis les Paramètres, vous pouvez exporter vos paramètres dans un fichier, y inclure si vous le souhaitez les documents stockés dans votre navigateur, puis les réimporter. Ce fichier reste là où vous l’enregistrez. Les clés des fournisseurs d’IA ne sont jamais exportées. Le site est statique et l’application s’exécute localement dans votre navigateur.',
  noneFonts:
    'Aucune police externe. Toutes les polices sont hébergées sur notre propre domaine ; nous n’utilisons ni Google Fonts ni aucun autre service de polices.',
  noneResources:
    'Aucune ressource externe. Les modèles et autres fichiers sont hébergés sur notre propre domaine ; nous ne chargeons ni n’intégrons de contenu provenant d’autres sites.',
  documentsHeading: 'Vos documents',
  documentsText:
    'Les documents que vous ouvrez, créez ou modifiez ne quittent jamais votre appareil. En dehors de ce qui est envoyé à un fournisseur d’IA (voir ci-dessous), il y a trois exceptions, et c’est vous qui les déclenchez toutes. Lorsqu’un autre site web envoie un fichier à GladOffice et que vous acceptez de l’ouvrir, l’enregistrement renvoie le fichier modifié à ce site. La télécommande mobile de l’application de bureau envoie les diapositives et vos notes du présentateur au téléphone via le réseau local, sans chiffrement. Lorsque vous publiez un site web, ses fichiers sont envoyés au service que vous avez choisi (voir ci-dessous).La liste des fichiers récents et les copies de récupération de votre travail non enregistré sont conservées dans le stockage du navigateur (IndexedDB). Le cache hors ligne contient uniquement l’application et les fichiers qu’elle télécharge depuis nos sites : modèles de documents, images, musique, polices et, après leur première utilisation, convertisseur, données de reconnaissance de texte, modèles d’IA et voix. Il ne contient jamais vos documents.',
  aiHeading: 'IA',
  aiText:
    'L’IA est désactivée par défaut. Une fois votre fournisseur d’IA configuré, du contenu ne lui est transmis, directement depuis votre navigateur, que lorsque vous appuyez sur Envoyer ou lancez une commande d’IA, comme Traduire le document, Vérifier l’orthographe ou Générer une image. Tester la connexion et Utiliser ces paramètres envoient un court test. Aucun de nos serveurs ne sert d’intermédiaire et vos clés restent sur votre appareil. La reconnaissance de texte, la reconnaissance vocale, la suppression d’arrière-plans, la suppression d’objets par IA, l’agrandissement et l’amélioration intelligents, le débruitage intelligent et la synthèse vocale ne nécessitent aucun fournisseur : ils s’exécutent sur votre appareil, avec des modèles et des données téléchargés depuis notre site à la première utilisation, et le contenu qu’ils traitent reste sur votre appareil.',
  externalHeading: 'Contenu externe dans les documents',
  externalText:
    'Les images qu’un document référence sur d’autres sites ne sont pas chargées : GladOffice affiche à la place un emplacement réservé ou un lien. L’ouverture d’un document ne déclenche donc aucune requête vers un autre site. Si vous intégrez vous-même une vidéo, une carte ou un autre contenu dans Design, Website & App ou Slides, ce contenu n’est chargé depuis son site qu’après un clic sur Aperçu. Un site que vous exportez le charge normalement. Si vous signez un document avec horodatage, seule une empreinte de la signature est envoyée au serveur d’horodatage que vous indiquez.',
  publishHeading: 'Publication d’un site web',
  publishText:
    'Lorsque vous appuyez sur Publier, GladOffice envoie les fichiers du site web et votre jeton d’accès ou votre connexion directement de votre appareil au service que vous avez choisi, Cloudflare ou GitHub, et à personne d’autre. Lorsque vous appuyez sur « Se connecter », ou que vous ouvrez ou enregistrez les articles d’un site publié, GladOffice communique aussi directement avec ce service. En dehors de cela, rien n’est envoyé avant que vous appuyiez sur Publier. N’importe qui peut ouvrir le site publié, et tout le monde peut voir les fichiers d’un dépôt public.',
  publishToken:
    'Le jeton ou la connexion ne fait jamais partie d’un document ni d’une sauvegarde des paramètres. Dans l’application de bureau, l’un comme l’autre est conservé dans le trousseau de votre système ou, à défaut, seulement jusqu’à la fermeture de l’application ; la ligne de commande conserve sa connexion dans un fichier que vous seul pouvez lire. Dans l’application web, qui ne publie que sur GitHub, le jeton est conservé en mémoire jusqu’à ce que vous fermiez ou rechargiez la page ou, si vous choisissez de le mémoriser, sans chiffrement dans ce navigateur jusqu’à ce que vous effaciez les données du site. « Oublier le jeton » ou « Se déconnecter » supprime l’un ou l’autre à tout moment.',
  publishKept:
    'Le document retient où se trouve le site web : pour Cloudflare, le compte, le nom et l’adresse ; pour GitHub, le dépôt, la branche et le dossier. Le dépôt contient aussi l’identifiant interne du document et la liste des fichiers du site web.',
  logsHeading: 'Journaux du serveur',
  logsText:
    'Le site se compose de pages statiques hébergées sur Cloudflare ; nous n’exploitons aucun serveur et ne conservons aucun journal d’accès. Pour fournir les pages et bloquer les attaques, Cloudflare traite les données techniques de chaque visite (comme l’adresse IP, les informations du navigateur et, si nécessaire, un cookie de sécurité) conformément à {cloudflarePolicy}, sans que nous contrôlions ce traitement. Nous avons désactivé toutes les fonctions statistiques facultatives de Cloudflare (comme Web Analytics et les mesures de performances du navigateur) et nos pages ne contiennent aucun script d’analyse ; le tableau de bord affiche uniquement les totaux intégrés à la plateforme, jamais les visiteurs individuels.',
  cloudflarePolicy: 'sa propre politique de confidentialité',
  logsOtherSites:
    'Nos autres sites sur gladoffice.com (modèles : tmpl… ; polices : font… ; images : img… ; illustrations du site de styles : thumb… et preview… ; dépôt de paquets de l’application de bureau : apt…) et les fichiers du convertisseur de documents sont hébergés de la même manière.',
  extensionHeading: 'Extension du navigateur et outils d’IA sur votre ordinateur',
  extensionText:
    'L’extension de navigateur GladOffice est facultative. Elle fonctionne uniquement sur gladoffice.com, demande deux autorisations (communiquer avec un programme sur votre ordinateur et enregistrer ses propres réglages), ne collecte rien et n’envoie rien sur Internet. Elle se contente de transmettre des messages entre la page GladOffice et l’outil en ligne de commande GladOffice sur votre ordinateur. Un outil d’IA que vous exécutez vous-même peut alors, via l’outil en ligne de commande, lire et modifier les documents ouverts dans la page. Aucune connexion ne s’établit tant que vous ne l’autorisez pas sur la page ; celle-ci indique quand un outil est connecté, et vous pouvez le déconnecter à tout moment. L’application de bureau accepte les mêmes connexions, uniquement depuis votre propre ordinateur. Ce qu’un tel outil transmet à son fournisseur d’IA dépend de cet outil et de ce fournisseur.',
  extensionSees:
    'Une fois un tel outil autorisé, il lit sans vous le redemander. Cela comprend deux listes. Vos onglets ouverts dans GladOffice : le nom et le type de chacun, la présence de modifications non enregistrées, les formats dans lesquels il peut être enregistré et ce qu’il est en train de lire. Vos fichiers récents : le nom, le type, la taille et la date de dernière modification de chacun, s’il porte une étoile et s’il est ouvert. Ces listes ne contiennent rien de ce que renferment les fichiers.',
  extensionOpenCheck:
    'Un programme de votre ordinateur qui désigne un fichier par son chemin complet peut savoir, sans vous le demander, si ce fichier est ouvert dans GladOffice et contient des modifications non enregistrées. Cela l’empêche d’écraser votre travail.',
  extensionLimitedUse:
    'L’utilisation des informations par GladOffice Bridge est conforme au règlement du Chrome Web Store sur les données utilisateur, y compris aux exigences d’utilisation limitée (Limited Use).',
  desktopHeading: 'Applications de bureau et mobiles, ligne de commande',
  desktopText:
    'Les applications de bureau et mobiles ainsi que l’outil en ligne de commande ne collectent rien. Dans les applications, l’IA fonctionne comme indiqué ci-dessus, mais les requêtes partent de l’application plutôt que du navigateur. Si vous choisissez de mémoriser vos clés, elles sont conservées dans le stockage sécurisé du système. Environ une fois par jour, l’application de bureau recherche une nouvelle version sur GitHub, où sont publiées ses versions. Elle n’envoie aucun identifiant hormis son numéro de version. Dans Mises à jour et stockage, vous pouvez demander à être prévenu avant la vérification ou la désactiver. L’outil en ligne de commande télécharge uniquement les images dont vous lui donnez l’adresse, ainsi que des modèles, de la musique, des images et des fichiers de reconnaissance de texte depuis nos propres sites quand une commande en a besoin ; sa commande verify-site lit aussi le site que vous désignez et la liste des versions sur GitHub. Ses commandes publish et content se connectent à Cloudflare ou GitHub avec votre jeton d’accès lorsque vous les exécutez, pour publier un site web ou pour lire et enregistrer ses articles.',
  changesHeading: 'Modifications',
  changesText: 'Quand cette page change, nous mettons à jour la date qui figure à la fin.',
  questionsHeading: 'Suggestions et questions',
  questionsText:
    'Vous pouvez proposer des suggestions et poser des questions dans les tickets et les discussions sur GitHub ({github}) ou par e-mail à {email}.',
  updated: 'Dernière mise à jour : {date}',
} satisfies SiteStrings
