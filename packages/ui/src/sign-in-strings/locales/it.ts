// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Accedi con {service}',
  useToken: 'Usa invece un token di accesso',
  signedInAs: 'Accesso eseguito come {name}',
  signedIn: 'Accesso eseguito',
  signOut: 'Esci',
  enterCode: 'Inserisci questo codice su GitHub:',
  copy: 'Copia',
  copied: 'Copiato',
  openService: 'Apri {service}',
  waiting: 'In attesa di {service}…',
  cancel: 'Annulla',
  goBack: 'Torna a GladOffice. Puoi chiudere questa pagina.',
  session:
    'Il portachiavi di sistema non è disponibile: l’accesso viene mantenuto finché non chiudi GladOffice.',
  failedDenied: 'L’accesso è stato rifiutato.',
  failedExpired: 'Il tempo per l’accesso è scaduto. Riprova.',
  failedPort:
    'Un altro programma su questo computer blocca l’accesso. Chiudilo o usa un token di accesso.',
  failedOffline: 'Impossibile raggiungere {service}. Controlla la connessione.',
  failedBusy: '{service} è occupato. Riprova più tardi.',
  failed: 'Accesso non riuscito: {error}',
  signedOut: 'La sessione è terminata. Accedi di nuovo.',
  repository: 'Repository',
  chooseRepository: 'Scegli un repository',
  loading: 'Caricamento…',
  createRepository: 'Crea un repository',
  allowRepository: 'Consenti a GladOffice di usare un repository',
  noRepository:
    'GladOffice non può ancora usare nessun repository. Scegline uno su GitHub o creane prima uno.',
  repositoryRefused:
    'GladOffice non può scrivere in questo repository. Sceglilo con «Consenti a GladOffice di usare un repository».',
  account: 'Account',
  chooseAccount: 'Scegli un account',
  accountRefused:
    'Cloudflare non ha consentito l’operazione. Esci, poi accedi con l’account corretto.',
  tokenPage: 'Apri la pagina dei token su GitHub',
  tokenRepository: 'Scegli lì il repository e crea il token.',
  tokenPaste: 'Incolla qui il token.',
  importSteps: 'Scegli lì GitHub e {repository}, poi premi Save and Deploy.',
} satisfies Record<keyof typeof en, string>
