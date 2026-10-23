// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Fornitore di AI e impostazioni della chiave locale',
  byokTitle: 'Usa la tua chiave',
  byokNote:
    'GladOffice non ha server di AI, account o crediti. Solo facendo clic su Invia viene contattato il fornitore scelto, che può addebitare i costi della sua API.',
  provider: 'Fornitore',
  customProvider: 'Personalizzato compatibile con OpenAI',
  customBaseUrl: 'URL di base dell’API personalizzata',
  modelId: 'ID del modello',
  modelPlaceholder: 'Usa un ID modello del tuo fornitore',
  apiKey: 'Chiave API',
  remember: 'Ricorda la mia chiave in questo browser',
  rememberNote:
    'Non selezionato: solo in memoria, cancellata alla chiusura o al ricaricamento della pagina. Selezionato: salvata senza crittografia in questo profilo del browser finché non la dimentichi o cancelli i dati del sito. Gli script di questa origine e le estensioni del browser possono accedervi. Non usare mai una chiave condivisa.',
  useSettings: 'Usa queste impostazioni',
  forgetKey: 'Dimentica chiave',
  askTitle: 'Chiedi all’AI',
  storageUnavailable:
    'L’archiviazione del browser non è disponibile. Le chiavi possono comunque essere usate in memoria, dove consentito.',
  savedRemembered: 'Salvata in questo browser. Non è stata fatta alcuna richiesta di rete.',
  savedSession: 'Pronta per questa sessione. Non è stata fatta alcuna richiesta di rete.',
  sessionNotStored:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser e tornare dopo il ricaricamento. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  saveFailed: 'Impossibile salvare le impostazioni.',
  forgotten: 'La chiave è stata cancellata.',
  forgetPartial:
    'La chiave è disattivata per questa pagina, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  forgetFailed:
    'Impossibile cancellare l’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser.',
  help_anthropic:
    'Le richieste dirette includono l’intestazione direct-browser-access richiesta da Anthropic. La chiave e il testo scelto vanno solo ad api.anthropic.com.',
  help_openai:
    'Le richieste dirette vanno ad api.openai.com. OpenAI consiglia di tenere le chiavi lato server; usare la propria chiave in un browser la espone a script ed estensioni. Il supporto CORS può variare in base all’endpoint o all’account.',
  help_gemini:
    'Le richieste dirette vanno a generativelanguage.googleapis.com, con la chiave in un’intestazione, mai nell’URL. Google consiglia di tenere le chiavi di produzione lato server.',
  help_custom:
    'Usa un endpoint di cui ti fidi. Deve supportare POST /chat/completions e le richieste preliminari OPTIONS che consentono la tua origine, Content-Type e Authorization. GladOffice non può aggirare CORS. HTTP è consentito solo per localhost o 127.0.0.1, secondo le autorizzazioni di rete locale del browser.',
  error_provider: 'Scegli un fornitore di AI supportato.',
  error_key: 'Inserisci la tua chiave API.',
  error_model: 'Inserisci un ID modello del tuo fornitore.',
  error_modelSpaces: 'Un ID modello non può contenere spazi.',
  error_baseUrl: 'Inserisci l’URL di base completo dell’API personalizzata.',
  error_ipv6:
    'Per gli endpoint HTTP locali usa http://localhost o http://127.0.0.1. L’HTTP su IPv6 è bloccato dai criteri di sicurezza del browser.',
  error_https: 'Gli endpoint personalizzati devono usare HTTPS (o HTTP su localhost).',
  error_endpointParts:
    'L’endpoint non può contenere credenziali, parametri di query o un frammento.',
  decisionsTitle: 'Decisioni',
  decisionsNote:
    'Alcuni passaggi richiedono di scegliere anziché scrivere, ad esempio quale layout è adatto. Se ne occupa il tuo modello di chat, a meno che tu non scelga Jev, un modello decisionale, tramite OpenRouter.',
  decisionsChatModel: 'Usa il modello di chat',
  decisionsJev: 'Jev tramite OpenRouter',
  openRouterKey: 'Chiave API di OpenRouter',
  help_jev:
    'Le richieste di decisione vengono quindi inviate a openrouter.ai con questa chiave, solo quando un passaggio ne ha bisogno. L’opzione per ricordare la chiave indicata sopra vale anche per questa chiave.',
  error_decisionsKey: 'Inserisci la tua chiave API di OpenRouter per Jev.',
  instructionsTitle: 'Istruzioni',
  instructionsNote:
    'Istruzioni permanenti che l’AI segue in un editor, come formati dei numeri o regole del marchio. Sono salvate in questo browser e inviate con ogni richiesta da quell’editor.',
  instructionsEditor: 'Editor',
  instructionsText: 'Istruzioni per questo editor',
  instructionsPlaceholder: 'Per esempio: usa date ISO e due decimali.',
  saveInstructions: 'Salva istruzioni',
  instructionsSaved: 'Salvate in questo browser.',
  instructionsFailed: 'Non è stato possibile salvare le istruzioni.',
  editor_docs: 'Documenti',
  editor_sheets: 'Fogli di calcolo',
  editor_slides: 'Presentazioni',
  editor_pdf: 'PDF',
  editor_design: 'Design, siti web e app',
  editor_code: 'Codice e testo',
  editor_music: 'Musica',
  error_decisionsKeyRejected:
    'OpenRouter ha rifiutato la chiave per le decisioni di Jev. Controlla la chiave nelle impostazioni di AI.',
  rememberDesktop: 'Ricorda le mie chiavi nel portachiavi di sistema',
  rememberNoteDesktop:
    'Non selezionato: solo in memoria, cancellata alla chiusura di GladOffice o al ricaricamento di questa finestra. Selezionato: salvata nel portachiavi di sistema (Keychain su macOS, Gestione credenziali su Windows, Secret Service su Linux) finché non la dimentichi. Non usare mai una chiave condivisa.',
  storageUnavailableDesktop:
    'Il portachiavi di sistema non è disponibile. Le chiavi possono comunque essere usate in memoria.',
  savedRememberedDesktop:
    'Salvata nel portachiavi di sistema. Non è stata fatta alcuna richiesta di rete.',
  sessionNotStoredDesktop:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare nel portachiavi di sistema e tornare dopo il riavvio. Elimina la voce di GladOffice nell’app del portachiavi per rimuoverla.',
  forgetPartialDesktop:
    'La chiave è disattivata in questa finestra, ma una chiave salvata in precedenza potrebbe restare nel portachiavi di sistema. Elimina la voce di GladOffice nell’app del portachiavi per rimuoverla.',
  forgetFailedDesktop:
    'Impossibile cancellare il portachiavi di sistema. Elimina la voce di GladOffice nell’app del portachiavi.',
  help_customDesktop:
    'Usa un endpoint di cui ti fidi. Deve supportare POST /chat/completions. L’app desktop invia le richieste da sé, quindi CORS non si applica. HTTP è consentito solo per localhost o 127.0.0.1.',
  decisionsNoteDesktop:
    'Alcuni passaggi richiedono di scegliere anziché scrivere, ad esempio quale layout è adatto. Se ne occupa il tuo modello di chat, a meno che tu non scelga Jev, un modello decisionale, tramite OpenRouter o TypeSafe.',
  decisionsJevTypeSafe: 'Jev tramite TypeSafe',
  typeSafeKey: 'Chiave API di TypeSafe',
  help_jevTypeSafe:
    'Le richieste di decisione vengono quindi inviate a api.typesafe.ai con questa chiave, solo quando un passaggio ne ha bisogno. L’opzione per ricordare la chiave indicata sopra vale anche per questa chiave.',
  error_decisionsKeyTypeSafe: 'Inserisci la tua chiave API di TypeSafe per Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe ha rifiutato la chiave per le decisioni di Jev. Controlla la chiave nelle impostazioni di AI.',
  instructionsNoteApp:
    'Istruzioni permanenti che l’AI segue in un editor, come formati dei numeri o regole del marchio. Sono salvate in GladOffice su questo dispositivo e inviate con ogni richiesta da quell’editor.',
  instructionsSavedApp: 'Salvate su questo dispositivo.',
  rememberMobile: 'Ricorda le mie chiavi su questo dispositivo',
  rememberNoteMobile:
    'Non selezionato: solo in memoria, cancellata alla chiusura di GladOffice. Selezionato: salvata nell’archivio sicuro di questo dispositivo (Android Keystore o iOS Keychain) finché non la dimentichi. Non usare mai una chiave condivisa.',
  storageUnavailableMobile:
    'L’archivio sicuro di questo dispositivo non è disponibile. Le chiavi possono comunque essere usate in memoria.',
  savedRememberedMobile:
    'Salvata nell’archivio sicuro di questo dispositivo. Non è stata fatta alcuna richiesta di rete.',
  sessionNotStoredMobile:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare su questo dispositivo e tornare dopo il riavvio. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo per rimuoverla.',
  forgetPartialMobile:
    'La chiave è disattivata per ora, ma una chiave salvata in precedenza potrebbe restare su questo dispositivo. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo per rimuoverla.',
  forgetFailedMobile:
    'Impossibile cancellare l’archivio sicuro di questo dispositivo. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo.',
  help_customMobile:
    'Usa un endpoint di cui ti fidi. Deve supportare POST /chat/completions. L’app invia le richieste da sé, quindi CORS non si applica. HTTP è consentito solo per localhost o 127.0.0.1.',
} satisfies AiPanelStrings
