// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Se connecter avec {service}',
  useToken: 'Utiliser plutôt un jeton d’accès',
  signedInAs: 'Connecté en tant que {name}',
  signedIn: 'Connecté',
  signOut: 'Se déconnecter',
  enterCode: 'Saisissez ce code sur GitHub :',
  copy: 'Copier',
  copied: 'Copié',
  openService: 'Ouvrir {service}',
  waiting: 'En attente de {service}…',
  cancel: 'Annuler',
  goBack: 'Revenez à GladOffice. Vous pouvez fermer cette page.',
  session:
    'Le trousseau du système n’est pas disponible : la connexion est conservée jusqu’à la fermeture de GladOffice.',
  failedDenied: 'La connexion a été refusée.',
  failedExpired: 'Le délai de connexion est écoulé. Réessayez.',
  failedPort:
    'Un autre programme sur cet ordinateur bloque la connexion. Fermez-le ou utilisez un jeton d’accès.',
  failedOffline: 'Impossible de joindre {service}. Vérifiez votre connexion.',
  failedBusy: '{service} est surchargé. Réessayez plus tard.',
  failed: 'Échec de la connexion : {error}',
  signedOut: 'Votre session a expiré. Reconnectez-vous.',
  repository: 'Dépôt',
  chooseRepository: 'Choisir un dépôt',
  loading: 'Chargement…',
  createRepository: 'Créer un dépôt',
  allowRepository: 'Autoriser GladOffice à utiliser un dépôt',
  noRepository:
    'GladOffice n’est autorisé à utiliser aucun dépôt pour l’instant. Choisissez-en un sur GitHub ou créez-en un d’abord.',
  repositoryRefused:
    'GladOffice n’est pas autorisé à écrire dans ce dépôt. Choisissez-le avec « Autoriser GladOffice à utiliser un dépôt ».',
  account: 'Compte',
  chooseAccount: 'Choisir un compte',
  accountRefused:
    'Cloudflare n’a pas autorisé cette action. Déconnectez-vous, puis connectez-vous au bon compte.',
  tokenPage: 'Ouvrir la page des jetons sur GitHub',
  tokenRepository: 'Choisissez-y le dépôt et créez le jeton.',
  tokenPaste: 'Collez le jeton ici.',
  importSteps: 'Choisissez-y GitHub et {repository}, puis appuyez sur Save and Deploy.',
} satisfies Record<keyof typeof en, string>
