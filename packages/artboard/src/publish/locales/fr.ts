// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Nom du site',
  'API token': 'Jeton d’API',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Il lui faut ces autorisations : Workers Scripts, Edit, et Account Settings, Read.',
  'Create a token': 'Créer un jeton',
  'Anyone on the internet can open the site.': 'N’importe qui sur Internet peut ouvrir le site.',
  Publish: 'Publier',
  'Publishing…': 'Publication en cours…',
  'Preparing the files…': 'Préparation des fichiers…',
  '{done} of {total} files sent': 'Fichiers envoyés : {done} sur {total}',
  'Forget token': 'Oublier le jeton',
  'The token could not be removed: {error}': 'Impossible de supprimer le jeton : {error}',
  'Your website is online.': 'Votre site web est en ligne.',
  'A new address can take a minute to answer.':
    'Une nouvelle adresse peut mettre une minute à répondre.',
  Open: 'Ouvrir',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'Le trousseau du système n’est pas disponible : le jeton est conservé jusqu’à la fermeture de GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Pour le nom, utilisez des minuscules, des chiffres et des traits d’union, sans trait d’union au début ni à la fin.',
  'Cloudflare did not accept the token.': 'Cloudflare n’a pas accepté le jeton.',
  'The token lacks a permission.': 'Il manque une autorisation au jeton.',
  'The token reaches several accounts. Create one for a single account.':
    'Le jeton donne accès à plusieurs comptes. Créez-en un pour un seul compte.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Votre compte Cloudflare n’a pas encore d’adresse workers.dev. Ouvrez une fois Workers & Pages dans son tableau de bord, puis réessayez.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Votre compte contient déjà un Worker portant ce nom, et ce n’est pas ce document qui l’a publié. Choisissez un autre nom.',
  'Cloudflare takes files of up to 25 MB: {file}':
    'Cloudflare accepte les fichiers de 25 Mo au maximum : {file}',
  'The website has more than 20,000 files.': 'Le site web contient plus de 20 000 fichiers.',
  'Cloudflare is busy. Try again later.': 'Cloudflare est surchargé. Réessayez plus tard.',
  'Cloudflare could not be reached. Check your connection.':
    'Impossible de joindre Cloudflare. Vérifiez votre connexion.',
  'Publishing failed: {error}': 'Échec de la publication : {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Donnez-lui accès à ce seul dépôt, avec les autorisations Contents et Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Donnez-lui accès à ce seul dépôt, avec l’autorisation Contents, Read and write.',
  'Write the repository as owner/name.': 'Écrivez le dépôt sous la forme owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'Cette branche n’existe pas dans le dépôt. Laissez le champ vide pour utiliser sa branche par défaut.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Pour le dossier, utilisez des lettres, des chiffres, des points, des traits d’union et des barres obliques.',
  'GitHub did not accept the token.': 'GitHub n’a pas accepté le jeton.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub ne donne pas au jeton accès à ce dépôt. Vérifiez son nom et le jeton.',
  'The branch is protected. Choose another branch.':
    'La branche est protégée. Choisissez une autre branche.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'Le dépôt contient des fichiers qui ne viennent pas de ce site web ({file}) et rien n’a été modifié. Choisissez un autre dépôt ou un nouveau dossier dans celui-ci.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Le site web d’un autre document se trouve ici. Choisissez un autre dépôt ou un nouveau dossier dans celui-ci.',
  'GitHub takes files of up to 100 MB: {file}':
    'GitHub accepte les fichiers de 100 Mo au maximum : {file}',
  'The repository has too many files.': 'Le dépôt contient trop de fichiers.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub est surchargé ou demande une pause. Réessayez plus tard.',
  'GitHub could not be reached. Check your connection.':
    'Impossible de joindre GitHub. Vérifiez votre connexion.',
  'The website is in your GitHub repository.': 'Le site web est dans votre dépôt GitHub.',
  'The repository already has this version of the website.':
    'Le dépôt contient déjà cette version du site web.',
  Repository: 'Dépôt',
  'GitHub token': 'Jeton GitHub',
  'Remember the token in this browser, unencrypted':
    'Mémoriser le jeton dans ce navigateur, sans chiffrement',
  Options: 'Options',
  Branch: 'Branche',
  'Default branch': 'Branche par défaut',
  'Folder in the repository': 'Dossier dans le dépôt',
  'Publish as': 'Publier sous forme de',
  'Website files': 'Fichiers du site',
  'Astro project': 'Projet Astro',
  'Hugo project': 'Projet Hugo',
  'Publish with GitHub Actions': 'Publier avec GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Tout le monde peut voir les fichiers d’un dépôt public.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Une seule fois : ajoutez les secrets CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID au dépôt, puis relancez le workflow. Ensuite, chaque publication met le site web à jour.',
  'Add the secrets': 'Ajouter les secrets',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Une seule fois : dans Cloudflare, créez une application à partir de ce dépôt. Ensuite, chaque publication met le site web à jour.',
  'Project name': 'Nom du projet',
  'Build command': 'Commande de build',
  'Root directory': 'Répertoire racine',
  'Articles changed in the repository, left as they are: {count}':
    'Articles modifiés dans le dépôt, laissés tels quels : {count}',
  'Edit articles…': 'Modifier les articles…',
} satisfies Record<keyof typeof en, string>
