// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Assistant IA',
  close: 'Fermer le panneau IA',
  conversation: 'Conversation',
  you: 'Vous',
  assistant: 'Assistant',
  empty: 'Posez une question ou décrivez une modification de ce document.',
  prompt: 'Votre message',
  placeholder: 'Que souhaitez-vous faire ?',
  send: 'Envoyer',
  stop: 'Arrêter',
  preparing: 'Préparation de votre requête…',
  running: 'Traitement en cours…',
  stopping: 'Arrêt et vérification des modifications effectuées…',
  disposed: 'La session de ce document est fermée.',
  attach: 'Joindre des fichiers',
  attaching: 'Préparation des pièces jointes…',
  attachments: 'Pièces jointes',
  removeAttachment: 'Retirer {name}',
  selection: 'Contexte sélectionné',
  clearSelection: 'Effacer le contexte sélectionné',
  queue: 'File des sélections',
  useSelection: 'Utiliser {name}',
  removeSelection: 'Retirer la sélection {name} de la file',
  presets: 'Instructions suggérées',
  restorePrompt: 'Réutiliser la dernière instruction',
  changes: 'Modifications',
  changeCount: 'Modifications : {count}',
  undoRun: 'Annuler l’exécution',
  undoPending: 'Annulation en cours…',
  undone: 'Annulé',
  undoConflict:
    'Des modifications ultérieures ont été apportées après cette exécution. Rien n’a été annulé : utilisez d’abord Annuler dans l’éditeur pour les annuler, puis annulez l’étape IA.',
  undoExpired: 'Ces modifications ne peuvent plus être annulées.',
  requestFailed:
    'La requête n’a pas pu être menée à bien. Votre brouillon non envoyé est conservé.',
  attachmentFailed: 'Les pièces jointes n’ont pas pu être préparées.',
  actionFailed: 'L’action n’a pas pu être menée à bien.',
  providerUnauthorized:
    'Le fournisseur a rejeté la clé d’API. Vérifiez la clé et ses autorisations dans les paramètres d’IA.',
  providerRateLimited:
    'La limite de débit ou le quota du fournisseur a été atteint. Patientez un instant ou vérifiez votre forfait, puis réessayez.',
  providerUnreachable:
    'Le fournisseur est injoignable. Vérifiez votre connexion. Un point de terminaison personnalisé doit autoriser les requêtes depuis cette application (CORS).',
  providerError:
    'Le fournisseur a renvoyé une erreur. Vérifiez l’ID du modèle et le point de terminaison dans les paramètres d’IA.',
  providerUnavailable:
    'Configurez un fournisseur dans les paramètres pour envoyer une nouvelle requête.',
  tools: 'Activité des outils',
  toolRunning: 'Exécution de {name}…',
  toolProgress: 'Exécution de {name}… {done} sur {total}',
  toolFailed: 'Échec de l’outil',
  keyboardHint: 'Entrée pour envoyer · Shift+Enter pour un saut de ligne · Échap pour arrêter',
  noSaveNote: 'Les modifications de l’IA ne sont pas enregistrées automatiquement.',
  copyReply: 'Copier la réponse',
  copied: 'Copié',
  continue: 'Continuer',
  incomplete: 'La réponse s’est arrêtée avant d’être terminée.',
  trackRevisions: 'Enregistrer les modifications de l’IA dans le suivi des modifications',
} satisfies AgentPanelStrings
