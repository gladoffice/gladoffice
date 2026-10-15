// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Résumer',
    prompt:
      'Résume la sélection capturée, ou le PDF si aucune sélection n’a été capturée. Ne lis d’autres pages que si le périmètre l’autorise. Laisse le PDF inchangé.',
  },
  'pdf.key-points': {
    label: 'Points clés',
    prompt:
      'Liste les points clés de la sélection capturée, ou du PDF si aucune sélection n’a été capturée. Laisse le PDF inchangé.',
  },
  'pdf.review-summary': {
    label: 'Résumé de révision',
    prompt:
      'Résume les problèmes, les questions et les actions de suivi dans la sélection capturée. Sans sélection, lis le PDF et ses commentaires de révision. Laisse le PDF inchangé.',
  },
  'pdf.process-notes': {
    label: 'Traiter les commentaires',
    prompt:
      'Lis les commentaires de révision du PDF dans le périmètre actuel et propose les prochaines actions. Demande l’accord avant d’appliquer des modifications au document que l’utilisateur n’a pas demandées.',
  },
  'pdf.fill-form': {
    label: 'Remplir le formulaire',
    prompt:
      'Examine les champs modifiables du formulaire. Demande les réponses manquantes ; n’invente jamais de données personnelles. Renseigne uniquement les valeurs que l’utilisateur fournit explicitement. Ne signe jamais, n’enregistre jamais et n’exporte jamais.',
  },
  'pdf.explain': {
    label: 'Expliquer la sélection',
    prompt: 'Explique uniquement le texte sélectionné capturé. Laisse le PDF inchangé.',
  },
  'pdf.translate': {
    label: 'Traduire la sélection',
    prompt:
      'Traduis uniquement le texte sélectionné capturé dans la langue demandée par l’utilisateur. Demande la langue cible si elle n’est pas indiquée. Présente la traduction dans la conversation et laisse le PDF inchangé, sauf si l’utilisateur demande explicitement de remplacer le texte.',
  },
  'pdf.rewrite': {
    label: 'Reformuler la sélection',
    prompt:
      'Améliore la clarté du texte sélectionné capturé sans inventer de faits ni en changer le sens. Applique la reformulation uniquement dans cette sélection capturée avec l’outil de remplacement de sélection. N’enregistre jamais et n’exporte jamais.',
  },
  'pdf.redact': {
    label: 'Caviarder la sélection',
    prompt:
      'Applique un véritable caviardage avec suppression du contenu uniquement au texte sélectionné capturé, avec l’outil de caviardage de sélection. Ne caviarde aucun autre contenu. N’enregistre jamais et n’exporte jamais. Précise que cette opération ne peut être annulée que tant qu’elle est la modification la plus récente.',
  },
} satisfies AgentPanelPdfPresetStrings
