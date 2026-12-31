// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'À propos de {topic}',
  notReady:
    'Les paramètres ont été enregistrés, mais l’assistant IA reste désactivé tant que le test de connexion n’a pas réussi.',
  byokNote:
    'GladOffice ne propose ni serveur d’IA, ni compte, ni crédits. Seuls les boutons « Utiliser ces paramètres », « Tester la connexion » et « Envoyer », ainsi que les commandes d’IA que vous lancez, contactent le fournisseur que vous avez choisi, qui peut facturer l’utilisation de son service.',
  provider: 'Fournisseur',
  customProvider: 'Personnalisé compatible OpenAI',
  customBaseUrl: 'URL de base de l’API personnalisée',
  hostsLabel: 'Autres hôtes auxquels l’application peut se connecter (un par ligne)',
  hostsNote: 'Les hôtes ajoutés prennent effet après le rechargement de la page.',
  hostNotAllowed:
    'Cette page n’est pas autorisée à se connecter à {host}. Ajoutez-le sous “Autres hôtes auxquels l’application peut se connecter”, puis rechargez la page.',
  modelId: 'ID du modèle',
  modelPlaceholder: 'Utilisez un ID de modèle de votre fournisseur',
  apiKey: 'Clé d’API',
  remember: 'Mémoriser ma clé dans ce navigateur',
  rememberNote:
    'Décoché : en mémoire uniquement, effacée à la fermeture ou au rechargement de la page. Coché : stockée sans chiffrement dans ce profil de navigateur jusqu’à ce que vous utilisiez Oublier la clé ou effaciez les données du site. Les scripts de cette origine et les extensions du navigateur peuvent y accéder. N’utilisez jamais une clé partagée.',
  useSettings: 'Utiliser ces paramètres',
  forgetKey: 'Oublier la clé',
  askTitle: 'Demander à l’IA',
  storageUnavailable:
    'Le stockage du navigateur n’est pas disponible. Les clés peuvent toujours être utilisées en mémoire lorsque c’est permis.',
  savedRemembered:
    'Enregistré dans ce navigateur. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer ou Tester la connexion, ou ne lancez pas de commande d’IA.',
  savedSession:
    'Prêt. La clé est conservée jusqu’à la fermeture ou au rechargement de cette page. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer ou Tester la connexion, ou ne lancez pas de commande d’IA.',
  sessionNotStored:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester dans le stockage du navigateur et revenir après un rechargement. Effacez les données de ce site dans les paramètres du navigateur pour la supprimer.',
  saveFailed: 'Impossible d’enregistrer les paramètres.',
  forgotten: 'La clé a été effacée.',
  forgetPartial:
    'La clé est désactivée pour cette page, mais une clé enregistrée précédemment peut rester dans le stockage du navigateur. Effacez les données de ce site dans les paramètres du navigateur pour la supprimer.',
  forgetFailed:
    'Le stockage du navigateur n’a pas pu être effacé. Effacez les données de ce site dans les paramètres du navigateur.',
  help_anthropic:
    'Les requêtes vont directement à api.anthropic.com. Votre clé et le texte que vous envoyez ne vont que là.',
  help_openai:
    'Les requêtes vont directement à api.openai.com. La clé reste dans ce navigateur, où d’autres scripts et extensions de ce site pourraient la lire ; utilisez donc une clé que vous pouvez révoquer.',
  help_gemini:
    'Les requêtes vont directement à generativelanguage.googleapis.com. La clé voyage dans un en-tête, jamais dans l’adresse.',
  help_custom:
    'Pour tout service qui fonctionne comme l’API de chat d’OpenAI. Saisissez son URL de base, qui se termine généralement par /v1. Le service doit accepter les requêtes venant de pages web ; Tester la connexion vous indique s’il ne le fait pas. Le simple http:// ne fonctionne que pour localhost.',
  error_provider: 'Choisissez un fournisseur d’IA pris en charge.',
  error_key: 'Saisissez votre propre clé d’API.',
  error_model: 'Saisissez un ID de modèle de votre fournisseur.',
  error_modelSpaces: 'Un ID de modèle ne peut pas contenir d’espaces.',
  error_baseUrl:
    'Saisissez l’URL de base complète du service, par exemple https://api.example.com/v1.',
  error_ipv6:
    'Pour les points de terminaison HTTP locaux, utilisez http://localhost ou http://127.0.0.1. Le HTTP en IPv6 est bloqué par la politique de sécurité du navigateur.',
  error_https:
    'Les points de terminaison personnalisés doivent utiliser HTTPS (ou HTTP sur localhost).',
  error_endpointParts:
    'Le point de terminaison ne peut pas contenir d’identifiants, de paramètres de requête ni de fragment.',
  instructionsTitle: 'Instructions',
  instructionsNote:
    'Instructions permanentes que l’IA suit dans un éditeur, comme les formats de nombres ou les règles de marque. Elles sont conservées dans ce navigateur et envoyées avec chaque demande de cet éditeur.',
  instructionsEditor: 'Éditeur',
  instructionsText: 'Instructions pour cet éditeur',
  instructionsPlaceholder: 'Par exemple : utilisez des dates ISO et deux décimales.',
  saveInstructions: 'Enregistrer les instructions',
  instructionsSaved: 'Enregistré dans ce navigateur.',
  instructionsFailed: 'Les instructions n’ont pas pu être enregistrées.',
  editor_docs: 'Documents',
  editor_sheets: 'Feuilles de calcul',
  editor_slides: 'Présentations',
  editor_pdf: 'PDF',
  editor_design: 'Designs, sites web et applications',
  editor_code: 'Code et texte',
  editor_music: 'Musique',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Mémoriser mes clés dans le trousseau du système',
  rememberNoteDesktop:
    'Décoché : en mémoire uniquement, effacée à la fermeture de GladOffice ou au rechargement de cette fenêtre. Coché : stockée dans le trousseau du système (Keychain sur macOS, Gestionnaire d’informations d’identification sous Windows, Secret Service sous Linux) jusqu’à ce que vous l’oubliiez. N’utilisez jamais une clé partagée.',
  storageUnavailableDesktop:
    'Le trousseau du système n’est pas disponible. Les clés peuvent toujours être utilisées en mémoire.',
  savedRememberedDesktop:
    'Enregistré dans le trousseau du système. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer ou Tester la connexion, ou ne lancez pas de commande d’IA.',
  sessionNotStoredDesktop:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester dans le trousseau du système et revenir après un redémarrage. Supprimez l’entrée GladOffice dans votre application de trousseau pour l’effacer.',
  forgetPartialDesktop:
    'La clé est désactivée dans cette fenêtre, mais une clé enregistrée précédemment peut rester dans le trousseau du système. Supprimez l’entrée GladOffice dans votre application de trousseau pour l’effacer.',
  forgetFailedDesktop:
    'Le trousseau du système n’a pas pu être effacé. Supprimez l’entrée GladOffice dans votre application de trousseau.',
  help_customDesktop:
    'Pour tout service qui fonctionne comme l’API de chat d’OpenAI. Saisissez son URL de base, qui se termine généralement par /v1. Le simple http:// ne fonctionne que pour localhost.',
  instructionsNoteApp:
    'Instructions permanentes que l’IA suit dans un éditeur, comme les formats de nombres ou les règles de marque. Elles sont conservées dans GladOffice sur cet appareil et envoyées avec chaque demande de cet éditeur.',
  instructionsSavedApp: 'Enregistré sur cet appareil.',
  rememberMobile: 'Mémoriser mes clés sur cet appareil',
  rememberNoteMobile:
    'Décoché : en mémoire uniquement, effacée à la fermeture de GladOffice. Coché : stockée dans le stockage sécurisé de cet appareil (Android Keystore ou iOS Keychain) jusqu’à ce que vous l’oubliiez. N’utilisez jamais une clé partagée.',
  storageUnavailableMobile:
    'Le stockage sécurisé de cet appareil n’est pas disponible. Les clés peuvent toujours être utilisées en mémoire.',
  savedRememberedMobile:
    'Enregistré dans le stockage sécurisé de cet appareil. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer ou Tester la connexion, ou ne lancez pas de commande d’IA.',
  sessionNotStoredMobile:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester sur cet appareil et revenir après un redémarrage. Effacez le stockage de GladOffice dans les réglages de l’appareil pour la supprimer.',
  forgetPartialMobile:
    'La clé est désactivée pour l’instant, mais une clé enregistrée précédemment peut rester sur cet appareil. Effacez le stockage de GladOffice dans les réglages de l’appareil pour la supprimer.',
  forgetFailedMobile:
    'Le stockage sécurisé de cet appareil n’a pas pu être effacé. Effacez le stockage de GladOffice dans les réglages de l’appareil.',
  help_customMobile:
    'Pour tout service qui fonctionne comme l’API de chat d’OpenAI. Saisissez son URL de base, qui se termine généralement par /v1. Le simple http:// ne fonctionne que pour localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Les requêtes vont directement à api.deepseek.com. Créez une clé sur platform.deepseek.com. deepseek-flash sait lire les images, il peut donc regarder les pages affichées ; deepseek-v4-pro ne lit que le texte.',
  help_openrouter:
    'Les requêtes vont directement à openrouter.ai, qui les transmet au modèle que vous choisissez. Créez une clé sur openrouter.ai ; Tester la connexion liste ses ID de modèle.',
  thinkingMode: 'Réflexion',
  thinkingAuto: 'Automatique (selon l’éditeur)',
  thinkingOn: 'Toujours activée',
  thinkingOff: 'Toujours désactivée',
  thinkingModeNote:
    'La réflexion est plus lente, mais fait moins d’erreurs. En mode automatique, le modèle réfléchit dans les documents, les feuilles de calcul, les PDF et le code, là où la précision compte, et répond plus vite dans les designs, les sites web, les applications, les présentations et la musique.',
  pictures: 'Ce modèle sait lire les images',
  picturesNote:
    'Cochez cette option si le modèle accepte les images (pages affichées, images jointes, annotations). Tester la connexion la coche lorsque le fournisseur l’indique.',
  modelReadsPictures: 'lit les images',
  modelTextOnly: 'texte seul',
  testConnection: 'Tester la connexion',
  testing: 'Test de la connexion…',
  testOk: 'Connecté. La clé fonctionne et le modèle “{model}” est disponible.',
  testPictures: 'Il sait lire les images, il peut donc regarder les pages affichées.',
  testNoPictures:
    'Il ne sait pas lire les images, il ne peut donc pas regarder les pages affichées.',
  testModelMissing:
    'Connecté et la clé fonctionne, mais ce fournisseur ne propose pas le modèle “{model}”. Choisissez l’un de ses ID de modèle.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Le fournisseur a refusé la clé d’API. Vérifiez que vous avez copié la clé en entier et qu’elle est toujours active.',
  problem_rateLimit:
    'La limite de requêtes ou le quota du fournisseur est atteint. Patientez un instant, ou vérifiez votre forfait et votre solde auprès du fournisseur.',
  problem_notFound:
    'Rien n’a été trouvé à cette adresse. Vérifiez l’URL de base : elle se termine généralement par /v1, sans /chat/completions.',
  problem_model:
    'Le fournisseur ne connaît pas cet ID de modèle. Vérifiez l’ID du modèle dans les paramètres de l’IA.',
  problem_tooLarge:
    'La requête était trop volumineuse pour le modèle. Démarrez une nouvelle conversation, ou joignez moins de fichiers ou des fichiers plus petits.',
  problem_badRequest:
    'Le fournisseur a refusé la requête. Vérifiez l’ID du modèle dans les paramètres de l’IA ; certains modèles n’acceptent ni images ni outils.',
  problem_server: 'Le fournisseur a rencontré un problème de son côté. Réessayez dans un instant.',
  problem_unreachable:
    'Le fournisseur est injoignable. Vérifiez votre connexion et l’adresse. Certains services n’acceptent pas les requêtes venant de pages web.',
  problem_unreachableDesktop:
    'Le fournisseur est injoignable. Vérifiez votre connexion et l’adresse dans les paramètres de l’IA.',
  problem_connectionLost:
    'La connexion au fournisseur a été perdue avant la fin de la réponse. Réessayez.',
  problem_invalidResponse:
    'Le fournisseur a envoyé une réponse que GladOffice n’a pas pu lire. Réessayez ; si cela continue, essayez un autre modèle.',
  localAgent: 'Agent local (ACP)',
  help_acp:
    'GladOffice utilise un agent de programmation que vous avez installé sur cet ordinateur et dans lequel vous avez ouvert une session. Votre abonnement à l’agent couvre son utilisation. GladOffice ne le lance que lorsque vous appuyez sur Envoyer.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Agent personnalisé',
  acpCommand: 'Commande',
  acpTermsNote: 'Les conditions d’utilisation du fournisseur de l’agent s’appliquent ici.',
  acpChecking: 'Recherche de l’agent…',
  acpFound: 'Agent trouvé : {path}',
  acpNotFound: 'Agent introuvable sur cet ordinateur. Installez-le :',
  acpLogin: 'Connectez-vous ensuite :',
  acpNeedsExtension:
    'L’extension GladOffice pour le navigateur et le connecteur GladOffice sont nécessaires.',
  acpConnectorLink: 'Obtenir l’extension et le connecteur',
  acpSetup: 'Configurez ensuite le connecteur :',
  acpNeedsConnector: 'Le connecteur GladOffice est nécessaire. Configurez-le :',
  copyCommand: 'Copier',
  commandCopied: 'Copié',
  error_agent: 'Choisissez un agent local.',
  acpProblem_noHost:
    'Les agents locaux nécessitent l’extension GladOffice pour le navigateur et le connecteur GladOffice, ou l’application de bureau. Consultez les paramètres de l’IA.',
  acpProblem_notFound:
    'La commande de l’agent est introuvable sur cet ordinateur. Consultez les paramètres de l’IA.',
  acpProblem_noConnector:
    'L’agent ne peut pas se connecter à GladOffice. Le connecteur n’est pas configuré. Consultez les paramètres de l’IA.',
  acpProblem_start: 'L’agent n’a pas démarré ou n’a pas répondu.',
  acpProblem_login: 'Pour utiliser l’agent, connectez-vous dans un terminal, puis réessayez :',
  acpProblem_exited: 'L’agent s’est arrêté de façon inattendue. Réessayez.',
  acpProblem_refused: 'L’agent a refusé la demande.',
  acpProblem_protocol: 'L’agent a envoyé une réponse que GladOffice n’a pas pu lire.',
  acpProblem_off:
    'Les agents locaux sont désactivés ou la case de cet agent n’est pas cochée. Activez la fonction et cochez cet agent dans les paramètres de l’extension GladOffice.',
  acpProblem_offDesktop:
    'Les agents locaux sont désactivés ou la case de cet agent n’est pas cochée. Activez la fonction et cochez cet agent dans la section « Agents locaux sur cet ordinateur » des paramètres de l’IA.',
  acpOff: 'Activez les agents locaux dans les paramètres de l’extension GladOffice.',
  acpOffDesktop:
    'Activez les agents locaux ci-dessous, dans la section « Agents locaux sur cet ordinateur ».',
  acpNoneTicked: 'Cochez un agent dans les paramètres de l’extension GladOffice.',
  acpNoneTickedDesktop: 'Cochez un agent ci-dessous.',
  acpOpenSettings: 'Ouvrir les paramètres de l’extension',
  acpLocalTitle: 'Agents locaux sur cet ordinateur',
  acpSwitch: 'Autoriser GladOffice à utiliser les agents d’IA locaux',
  acpNoticeLead:
    'Lorsque cette option est activée, les pages de GladOffice peuvent lancer sur cet ordinateur les agents d’IA que vous cochez ci-dessous. Ces agents utilisent votre compte et votre abonnement pour modifier vos documents.',
  acpNoticeTrust:
    'Vous devez faire confiance à gladoffice.com. Le code exécuté sur ce site peut lancer les agents que vous cochez et répondre à leurs demandes d’autorisation à votre place.',
  acpNoticeTerms:
    'Avant d’utiliser un agent, vérifiez que les conditions d’utilisation de son fournisseur permettent à une application tierce d’utiliser votre abonnement. Certains fournisseurs l’interdisent. Par exemple, les abonnements à Claude d’Anthropic ne peuvent pas être utilisés ici.',
  acpNoticeResponsible:
    'Vous êtes responsable des conséquences d’un manquement aux conditions d’utilisation d’un fournisseur (par exemple si votre compte est restreint ou fermé).',
  acpNoticeTurnOff: 'Désactivez cette option lorsque vous n’en avez pas besoin.',
  acpUnderstand: 'J’ai compris',
  acpAllowed: 'Agents que GladOffice est autorisé à lancer',
  acpSaveFailed: 'Impossible d’enregistrer le paramètre.',
  acpSaved: 'Paramètre enregistré.',
  acpSaveCancelled: 'Enregistrement annulé. Aucune modification.',
  copyPromptProvider: 'Copier le prompt vers mon outil d’IA (via MCP)',
  help_prompt:
    'Rien n’est envoyé d’ici. Chaque action d’IA copie une instruction. Collez-la dans votre propre outil d’IA connecté au serveur MCP de GladOffice. Cet outil modifiera le document ouvert. Configurez la connexion avec la commande « npx gladoffice setup ».',
  problem_offline:
    'L’option « Travailler entièrement hors ligne » est activée dans les paramètres. Rien n’a été envoyé. Désactivez-la pour utiliser ce fournisseur.',
  acpProblem_offline:
    'L’option « Travailler entièrement hors ligne » est activée dans les paramètres. Les agents locaux ne démarrent pas. Désactivez-la pour en utiliser un.',
  encryptKey: 'Chiffrer la clé d’API avec une phrase secrète',
  encryptKeyNote:
    'La clé est stockée sous forme chiffrée et l’application demande la phrase secrète une fois par page, avant la première requête. En cas d’oubli, la phrase secrète ne peut pas être récupérée : utilisez « Oublier la clé », puis saisissez de nouveau la clé.',
  passphrase: 'Phrase secrète',
  passphraseConfirm: 'Confirmer la phrase secrète',
  passphraseKeep: 'Laissez ce champ vide pour conserver la phrase secrète actuelle',
  error_passphrase: 'Saisissez la même phrase secrète dans les deux champs.',
  error_locked:
    'La clé est toujours verrouillée. Saisissez sa phrase secrète pour modifier ces paramètres.',
  unlockTitle: 'Déverrouiller la clé d’API',
  unlockText:
    'Saisissez la phrase secrète utilisée pour chiffrer votre clé d’API dans ce navigateur.',
  unlockWrong: 'La phrase secrète est incorrecte.',
  unlockButton: 'Déverrouiller',
  unlockCancel: 'Annuler',
  problem_quota:
    'Le compte chez ce fournisseur n’a plus de solde ni de quota. Vérifiez votre forfait et votre solde auprès du fournisseur.',
} satisfies AiPanelStrings
