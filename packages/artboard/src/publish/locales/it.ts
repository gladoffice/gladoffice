// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Nome del sito',
  'API token': 'Token API',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Richiede queste autorizzazioni: Workers Scripts, Edit, e Account Settings, Read.',
  'Create a token': 'Crea un token',
  'Anyone on the internet can open the site.': 'Chiunque su Internet può aprire il sito.',
  Publish: 'Pubblica',
  'Publishing…': 'Pubblicazione in corso…',
  'Preparing the files…': 'Preparazione dei file…',
  '{done} of {total} files sent': 'File inviati: {done} di {total}',
  'Forget token': 'Dimentica token',
  'The token could not be removed: {error}': 'Impossibile rimuovere il token: {error}',
  'Your website is online.': 'Il tuo sito web è online.',
  'A new address can take a minute to answer.':
    'Un nuovo indirizzo può impiegare un minuto a rispondere.',
  Open: 'Apri',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'Il portachiavi di sistema non è disponibile: il token viene conservato finché non chiudi GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Per il nome usa lettere minuscole, cifre e trattini, senza trattini all’inizio o alla fine.',
  'Cloudflare did not accept the token.': 'Cloudflare non ha accettato il token.',
  'The token lacks a permission.': 'Al token manca un’autorizzazione.',
  'The token reaches several accounts. Create one for a single account.':
    'Il token dà accesso a più account. Creane uno per un solo account.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Il tuo account Cloudflare non ha ancora un indirizzo workers.dev. Apri una volta Workers & Pages nella sua dashboard, poi riprova.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Il tuo account ha già un Worker con questo nome, non pubblicato da questo documento. Scegli un altro nome.',
  'Cloudflare takes files of up to 25 MB: {file}': 'Cloudflare accetta file fino a 25 MB: {file}',
  'The website has more than 20,000 files.': 'Il sito web ha più di 20.000 file.',
  'Cloudflare is busy. Try again later.': 'Cloudflare è occupato. Riprova più tardi.',
  'Cloudflare could not be reached. Check your connection.':
    'Impossibile raggiungere Cloudflare. Controlla la connessione.',
  'Publishing failed: {error}': 'Pubblicazione non riuscita: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Concedigli solo questo repository, con le autorizzazioni Contents e Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Concedigli solo questo repository, con l’autorizzazione Contents, Read and write.',
  'Write the repository as owner/name.': 'Scrivi il repository nel formato owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'Il repository non ha questo branch. Lascia vuoto il campo per usare il branch predefinito.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Per la cartella usa lettere, cifre, punti, trattini e barre.',
  'GitHub did not accept the token.': 'GitHub non ha accettato il token.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub non mostra questo repository al token. Controlla il nome del repository e il token.',
  'The branch is protected. Choose another branch.':
    'Il branch è protetto. Scegli un altro branch.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'Il repository contiene file che non appartengono a questo sito web ({file}) e non è stato modificato nulla. Scegli un altro repository o una nuova cartella al suo interno.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Qui c’è il sito web di un altro documento. Scegli un altro repository o una nuova cartella al suo interno.',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub accetta file fino a 100 MB: {file}',
  'The repository has too many files.': 'Il repository contiene troppi file.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub è occupato o chiede una pausa. Riprova più tardi.',
  'GitHub could not be reached. Check your connection.':
    'Impossibile raggiungere GitHub. Controlla la connessione.',
  'The website is in your GitHub repository.': 'Il sito web è nel tuo repository GitHub.',
  'The repository already has this version of the website.':
    'Il repository contiene già questa versione del sito web.',
  Repository: 'Repository',
  'GitHub token': 'Token GitHub',
  'Remember the token in this browser, unencrypted':
    'Memorizza il token in questo browser, senza crittografia',
  Options: 'Opzioni',
  Branch: 'Branch',
  'Default branch': 'Branch predefinito',
  'Folder in the repository': 'Cartella nel repository',
  'Publish as': 'Pubblica come',
  'Website files': 'File del sito web',
  'Astro project': 'Progetto Astro',
  'Hugo project': 'Progetto Hugo',
  'Publish with GitHub Actions': 'Pubblica con GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Chiunque può vedere i file di un repository pubblico.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Solo una volta: aggiungi al repository i secret CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID, poi esegui di nuovo il workflow. Dopodiché ogni pubblicazione aggiorna il sito web.',
  'Add the secrets': 'Aggiungi i secret',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Solo una volta: in Cloudflare, crea un’applicazione da questo repository. Dopodiché ogni pubblicazione aggiorna il sito web.',
  'Project name': 'Nome del progetto',
  'Build command': 'Comando di build',
  'Root directory': 'Directory radice',
  'Articles changed in the repository, left as they are: {count}':
    'Articoli modificati nel repository e lasciati come sono: {count}',
  'Edit articles…': 'Modifica articoli…',
} satisfies Record<keyof typeof en, string>
