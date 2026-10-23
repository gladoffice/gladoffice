// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Fournisseur d’IA et paramètres de clé locale',
  byokTitle: 'Utilisez votre propre clé',
  byokNote:
    'GladOffice n’a ni serveur d’IA, ni compte, ni crédits. Seul un clic sur Envoyer contacte le fournisseur choisi, ce qui peut entraîner des frais d’API.',
  provider: 'Fournisseur',
  customProvider: 'Personnalisé compatible OpenAI',
  customBaseUrl: 'URL de base de l’API personnalisée',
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
  savedRemembered: 'Enregistré dans ce navigateur. Aucune requête réseau n’a été effectuée.',
  savedSession: 'Prêt pour cette session. Aucune requête réseau n’a été effectuée.',
  sessionNotStored:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester dans le stockage du navigateur et revenir après un rechargement. Effacez les données de ce site dans les paramètres du navigateur pour la supprimer.',
  saveFailed: 'Impossible d’enregistrer les paramètres.',
  forgotten: 'La clé a été effacée.',
  forgetPartial:
    'La clé est désactivée pour cette page, mais une clé enregistrée précédemment peut rester dans le stockage du navigateur. Effacez les données de ce site dans les paramètres du navigateur pour la supprimer.',
  forgetFailed:
    'Le stockage du navigateur n’a pas pu être effacé. Effacez les données de ce site dans les paramètres du navigateur.',
  help_anthropic:
    'Les requêtes directes incluent l’en-tête direct-browser-access exigé par Anthropic. Votre clé et le texte choisi ne sont envoyés qu’à api.anthropic.com.',
  help_openai:
    'Les requêtes directes sont envoyées à api.openai.com. OpenAI recommande de garder les clés côté serveur ; utiliser votre propre clé dans un navigateur l’expose aux scripts et aux extensions. La prise en charge de CORS peut varier selon le point de terminaison ou le compte.',
  help_gemini:
    'Les requêtes directes sont envoyées à generativelanguage.googleapis.com, avec la clé dans un en-tête, jamais dans l’URL. Google recommande de garder les clés de production côté serveur.',
  help_custom:
    'Utilisez un point de terminaison de confiance. Il doit prendre en charge POST /chat/completions et les requêtes préliminaires OPTIONS autorisant votre origine, Content-Type et Authorization. GladOffice ne peut pas contourner CORS. HTTP n’est autorisé que pour localhost ou 127.0.0.1, sous réserve des autorisations de réseau local du navigateur.',
  error_provider: 'Choisissez un fournisseur d’IA pris en charge.',
  error_key: 'Saisissez votre propre clé d’API.',
  error_model: 'Saisissez un ID de modèle de votre fournisseur.',
  error_modelSpaces: 'Un ID de modèle ne peut pas contenir d’espaces.',
  error_baseUrl: 'Saisissez l’URL de base complète de l’API personnalisée.',
  error_ipv6:
    'Pour les points de terminaison HTTP locaux, utilisez http://localhost ou http://127.0.0.1. Le HTTP en IPv6 est bloqué par la politique de sécurité du navigateur.',
  error_https:
    'Les points de terminaison personnalisés doivent utiliser HTTPS (ou HTTP sur localhost).',
  error_endpointParts:
    'Le point de terminaison ne peut pas contenir d’identifiants, de paramètres de requête ni de fragment.',
  decisionsTitle: 'Décisions',
  decisionsNote:
    'Certaines étapes consistent à choisir plutôt qu’à rédiger, par exemple la mise en page adaptée. Votre modèle de conversation s’en charge, sauf si vous choisissez Jev, un modèle de décision, via OpenRouter.',
  decisionsChatModel: 'Utiliser le modèle de conversation',
  decisionsJev: 'Jev via OpenRouter',
  openRouterKey: 'Clé d’API OpenRouter',
  help_jev:
    'Les demandes de décision sont alors envoyées à openrouter.ai avec cette clé, uniquement lorsqu’une étape en a besoin. L’option de mémorisation ci-dessus s’applique aussi à cette clé.',
  error_decisionsKey: 'Saisissez votre clé d’API OpenRouter pour Jev.',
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
  error_decisionsKeyRejected:
    'OpenRouter a refusé la clé pour les décisions de Jev. Vérifiez la clé dans les paramètres d’IA.',
  rememberDesktop: 'Mémoriser mes clés dans le trousseau du système',
  rememberNoteDesktop:
    'Décoché : en mémoire uniquement, effacée à la fermeture de GladOffice ou au rechargement de cette fenêtre. Coché : stockée dans le trousseau du système (Keychain sur macOS, Gestionnaire d’informations d’identification sous Windows, Secret Service sous Linux) jusqu’à ce que vous l’oubliiez. N’utilisez jamais une clé partagée.',
  storageUnavailableDesktop:
    'Le trousseau du système n’est pas disponible. Les clés peuvent toujours être utilisées en mémoire.',
  savedRememberedDesktop:
    'Enregistré dans le trousseau du système. Aucune requête réseau n’a été effectuée.',
  sessionNotStoredDesktop:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester dans le trousseau du système et revenir après un redémarrage. Supprimez l’entrée GladOffice dans votre application de trousseau pour l’effacer.',
  forgetPartialDesktop:
    'La clé est désactivée dans cette fenêtre, mais une clé enregistrée précédemment peut rester dans le trousseau du système. Supprimez l’entrée GladOffice dans votre application de trousseau pour l’effacer.',
  forgetFailedDesktop:
    'Le trousseau du système n’a pas pu être effacé. Supprimez l’entrée GladOffice dans votre application de trousseau.',
  help_customDesktop:
    'Utilisez un point de terminaison de confiance. Il doit prendre en charge POST /chat/completions. L’application de bureau envoie elle-même les requêtes, donc CORS ne s’applique pas. HTTP n’est autorisé que pour localhost ou 127.0.0.1.',
  decisionsNoteDesktop:
    'Certaines étapes consistent à choisir plutôt qu’à rédiger, par exemple la mise en page adaptée. Votre modèle de conversation s’en charge, sauf si vous choisissez Jev, un modèle de décision, via OpenRouter ou TypeSafe.',
  decisionsJevTypeSafe: 'Jev via TypeSafe',
  typeSafeKey: 'Clé d’API TypeSafe',
  help_jevTypeSafe:
    'Les demandes de décision sont alors envoyées à api.typesafe.ai avec cette clé, uniquement lorsqu’une étape en a besoin. L’option de mémorisation ci-dessus s’applique aussi à cette clé.',
  error_decisionsKeyTypeSafe: 'Saisissez votre clé d’API TypeSafe pour Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe a refusé la clé pour les décisions de Jev. Vérifiez la clé dans les paramètres d’IA.',
  instructionsNoteApp:
    'Instructions permanentes que l’IA suit dans un éditeur, comme les formats de nombres ou les règles de marque. Elles sont conservées dans GladOffice sur cet appareil et envoyées avec chaque demande de cet éditeur.',
  instructionsSavedApp: 'Enregistré sur cet appareil.',
  rememberMobile: 'Mémoriser mes clés sur cet appareil',
  rememberNoteMobile:
    'Décoché : en mémoire uniquement, effacée à la fermeture de GladOffice. Coché : stockée dans le stockage sécurisé de cet appareil (Android Keystore ou iOS Keychain) jusqu’à ce que vous l’oubliiez. N’utilisez jamais une clé partagée.',
  storageUnavailableMobile:
    'Le stockage sécurisé de cet appareil n’est pas disponible. Les clés peuvent toujours être utilisées en mémoire.',
  savedRememberedMobile:
    'Enregistré dans le stockage sécurisé de cet appareil. Aucune requête réseau n’a été effectuée.',
  sessionNotStoredMobile:
    'Prêt pour cette session. La nouvelle clé n’a pas été stockée, mais une clé enregistrée précédemment peut rester sur cet appareil et revenir après un redémarrage. Effacez le stockage de GladOffice dans les réglages de l’appareil pour la supprimer.',
  forgetPartialMobile:
    'La clé est désactivée pour l’instant, mais une clé enregistrée précédemment peut rester sur cet appareil. Effacez le stockage de GladOffice dans les réglages de l’appareil pour la supprimer.',
  forgetFailedMobile:
    'Le stockage sécurisé de cet appareil n’a pas pu être effacé. Effacez le stockage de GladOffice dans les réglages de l’appareil.',
  help_customMobile:
    'Utilisez un point de terminaison de confiance. Il doit prendre en charge POST /chat/completions. L’application envoie elle-même les requêtes, donc CORS ne s’applique pas. HTTP n’est autorisé que pour localhost ou 127.0.0.1.',
} satisfies AiPanelStrings
