// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Sitenaam',
  'API token': 'API-token',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Het heeft deze machtigingen nodig: Workers Scripts, Edit, en Account Settings, Read.',
  'Create a token': 'Een token maken',
  'Anyone on the internet can open the site.': 'Iedereen op internet kan de site openen.',
  Publish: 'Publiceren',
  'Publishing…': 'Publiceren…',
  'Preparing the files…': 'Bestanden voorbereiden…',
  '{done} of {total} files sent': '{done} van {total} bestanden verzonden',
  'Forget token': 'Token vergeten',
  'The token could not be removed: {error}': 'Het token kon niet worden verwijderd: {error}',
  'Your website is online.': 'Je website staat online.',
  'A new address can take a minute to answer.':
    'Het kan een minuut duren voordat een nieuw adres reageert.',
  Open: 'Openen',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'De sleutelhanger van het systeem is niet beschikbaar: het token blijft bewaard tot je GladOffice sluit.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Gebruik voor de naam kleine letters, cijfers en koppeltekens, zonder koppelteken aan het begin of einde.',
  'Cloudflare did not accept the token.': 'Cloudflare heeft het token niet geaccepteerd.',
  'The token lacks a permission.': 'Het token mist een machtiging.',
  'The token reaches several accounts. Create one for a single account.':
    'Het token geeft toegang tot meerdere accounts. Maak er een voor één account.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Je Cloudflare-account heeft nog geen workers.dev-adres. Open één keer Workers & Pages in het dashboard en probeer het dan opnieuw.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Je account heeft al een Worker met deze naam die niet door dit document is gepubliceerd. Kies een andere naam.',
  'Cloudflare takes files of up to 25 MB: {file}':
    'Cloudflare accepteert bestanden tot 25 MB: {file}',
  'The website has more than 20,000 files.': 'De website heeft meer dan 20.000 bestanden.',
  'Cloudflare is busy. Try again later.': 'Cloudflare is bezet. Probeer het later opnieuw.',
  'Cloudflare could not be reached. Check your connection.':
    'Cloudflare is niet bereikbaar. Controleer je verbinding.',
  'Publishing failed: {error}': 'Publiceren mislukt: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Geef het alleen toegang tot deze repository, met de machtigingen Contents en Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Geef het alleen toegang tot deze repository, met de machtiging Contents, Read and write.',
  'Write the repository as owner/name.': 'Schrijf de repository als owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'De repository heeft deze branch niet. Laat het veld leeg voor de standaardbranch.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Gebruik voor de map letters, cijfers, punten, koppeltekens en schuine strepen.',
  'GitHub did not accept the token.': 'GitHub heeft het token niet geaccepteerd.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub toont deze repository niet aan het token. Controleer de naam en het token.',
  'The branch is protected. Choose another branch.':
    'De branch is beveiligd. Kies een andere branch.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'De repository bevat bestanden die niet van deze website zijn ({file}), en er is niets gewijzigd. Kies een andere repository of een nieuwe map daarin.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Hier staat de website van een ander document. Kies een andere repository of een nieuwe map daarin.',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub accepteert bestanden tot 100 MB: {file}',
  'The repository has too many files.': 'De repository bevat te veel bestanden.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub is bezet of vraagt om een pauze. Probeer het later opnieuw.',
  'GitHub could not be reached. Check your connection.':
    'GitHub is niet bereikbaar. Controleer je verbinding.',
  'The website is in your GitHub repository.': 'De website staat in je GitHub-repository.',
  'The repository already has this version of the website.':
    'De repository heeft deze versie van de website al.',
  Repository: 'Repository',
  'GitHub token': 'GitHub-token',
  'Remember the token in this browser, unencrypted':
    'Token onversleuteld in deze browser onthouden',
  Options: 'Opties',
  Branch: 'Branch',
  'Default branch': 'Standaardbranch',
  'Folder in the repository': 'Map in de repository',
  'Publish as': 'Publiceren als',
  'Website files': 'Websitebestanden',
  'Astro project': 'Astro-project',
  'Hugo project': 'Hugo-project',
  'Publish with GitHub Actions': 'Publiceren met GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Iedereen kan de bestanden van een openbare repository zien.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Eenmalig: voeg de secrets CLOUDFLARE_API_TOKEN en CLOUDFLARE_ACCOUNT_ID toe aan de repository en voer de workflow opnieuw uit. Daarna werkt elke publicatie de website bij.',
  'Add the secrets': 'Secrets toevoegen',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Eenmalig: maak in Cloudflare een applicatie op basis van deze repository. Daarna werkt elke publicatie de website bij.',
  'Project name': 'Projectnaam',
  'Build command': 'Build-opdracht',
  'Root directory': 'Hoofdmap',
  'Articles changed in the repository, left as they are: {count}':
    'Artikelen die in de repository zijn gewijzigd en zo zijn gelaten: {count}',
  'Edit articles…': 'Artikelen bewerken…',
} satisfies Record<keyof typeof en, string>
