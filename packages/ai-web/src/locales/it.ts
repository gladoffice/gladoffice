// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Informazioni su {topic}',
  notReady:
    "Le impostazioni sono state salvate, ma l'assistente AI resta disattivato finché la prova di connessione non va a buon fine.",
  byokNote:
    'GladOffice non ha server AI, account né crediti propri. Solo i pulsanti «Usa queste impostazioni», «Prova connessione» e «Invia» e i comandi AI che avvii contattano il fornitore che hai scelto, che potrebbe addebitarti i costi di utilizzo.',
  provider: 'Fornitore',
  customProvider: 'Personalizzato compatibile con OpenAI',
  customBaseUrl: 'URL di base dell’API personalizzata',
  hostsLabel: 'Altri host a cui l’app può connettersi (uno per riga)',
  hostsNote: 'Gli host aggiunti hanno effetto dopo aver ricaricato la pagina.',
  hostNotAllowed:
    'Questa pagina non può connettersi a {host}. Aggiungilo in “Altri host a cui l’app può connettersi”, poi ricarica la pagina.',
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
  savedRemembered:
    'Salvata in questo browser. Non viene inviato nulla finché non premi Invia o Prova connessione, o non avvii un comando AI.',
  savedSession:
    'Pronta. La chiave resta finché questa pagina non viene chiusa o ricaricata. Non viene inviato nulla finché non premi Invia o Prova connessione, o non avvii un comando AI.',
  sessionNotStored:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser e tornare dopo il ricaricamento. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  saveFailed: 'Impossibile salvare le impostazioni.',
  forgotten: 'La chiave è stata cancellata.',
  forgetPartial:
    'La chiave è disattivata per questa pagina, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  forgetFailed:
    'Impossibile cancellare l’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser.',
  help_anthropic:
    'Le richieste vanno direttamente a api.anthropic.com. La chiave e il testo che invii vanno solo lì.',
  help_openai:
    'Le richieste vanno direttamente a api.openai.com. La chiave resta in questo browser, dove altri script ed estensioni di questo sito potrebbero leggerla, quindi usa una chiave che puoi revocare.',
  help_gemini:
    'Le richieste vanno direttamente a generativelanguage.googleapis.com. La chiave viaggia in un’intestazione, mai nell’indirizzo.',
  help_custom:
    'Per qualsiasi servizio che funziona come l’API di chat di OpenAI. Inserisci il suo URL di base, che di solito termina con /v1. Il servizio deve accettare richieste dalle pagine web; Prova connessione ti dice se non lo fa. Il semplice http:// funziona solo per localhost.',
  error_provider: 'Scegli un fornitore di AI supportato.',
  error_key: 'Inserisci la tua chiave API.',
  error_model: 'Inserisci un ID modello del tuo fornitore.',
  error_modelSpaces: 'Un ID modello non può contenere spazi.',
  error_baseUrl:
    'Inserisci l’URL di base completo del servizio, ad esempio https://api.example.com/v1.',
  error_ipv6:
    'Per gli endpoint HTTP locali usa http://localhost o http://127.0.0.1. L’HTTP su IPv6 è bloccato dai criteri di sicurezza del browser.',
  error_https: 'Gli endpoint personalizzati devono usare HTTPS (o HTTP su localhost).',
  error_endpointParts:
    'L’endpoint non può contenere credenziali, parametri di query o un frammento.',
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
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Ricorda le mie chiavi nel portachiavi di sistema',
  rememberNoteDesktop:
    'Non selezionato: solo in memoria, cancellata alla chiusura di GladOffice o al ricaricamento di questa finestra. Selezionato: salvata nel portachiavi di sistema (Keychain su macOS, Gestione credenziali su Windows, Secret Service su Linux) finché non la dimentichi. Non usare mai una chiave condivisa.',
  storageUnavailableDesktop:
    'Il portachiavi di sistema non è disponibile. Le chiavi possono comunque essere usate in memoria.',
  savedRememberedDesktop:
    'Salvata nel portachiavi di sistema. Non viene inviato nulla finché non premi Invia o Prova connessione, o non avvii un comando AI.',
  sessionNotStoredDesktop:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare nel portachiavi di sistema e tornare dopo il riavvio. Elimina la voce di GladOffice nell’app del portachiavi per rimuoverla.',
  forgetPartialDesktop:
    'La chiave è disattivata in questa finestra, ma una chiave salvata in precedenza potrebbe restare nel portachiavi di sistema. Elimina la voce di GladOffice nell’app del portachiavi per rimuoverla.',
  forgetFailedDesktop:
    'Impossibile cancellare il portachiavi di sistema. Elimina la voce di GladOffice nell’app del portachiavi.',
  help_customDesktop:
    'Per qualsiasi servizio che funziona come l’API di chat di OpenAI. Inserisci il suo URL di base, che di solito termina con /v1. Il semplice http:// funziona solo per localhost.',
  instructionsNoteApp:
    'Istruzioni permanenti che l’AI segue in un editor, come formati dei numeri o regole del marchio. Sono salvate in GladOffice su questo dispositivo e inviate con ogni richiesta da quell’editor.',
  instructionsSavedApp: 'Salvate su questo dispositivo.',
  rememberMobile: 'Ricorda le mie chiavi su questo dispositivo',
  rememberNoteMobile:
    'Non selezionato: solo in memoria, cancellata alla chiusura di GladOffice. Selezionato: salvata nell’archivio sicuro di questo dispositivo (Android Keystore o iOS Keychain) finché non la dimentichi. Non usare mai una chiave condivisa.',
  storageUnavailableMobile:
    'L’archivio sicuro di questo dispositivo non è disponibile. Le chiavi possono comunque essere usate in memoria.',
  savedRememberedMobile:
    'Salvata nell’archivio sicuro di questo dispositivo. Non viene inviato nulla finché non premi Invia o Prova connessione, o non avvii un comando AI.',
  sessionNotStoredMobile:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare su questo dispositivo e tornare dopo il riavvio. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo per rimuoverla.',
  forgetPartialMobile:
    'La chiave è disattivata per ora, ma una chiave salvata in precedenza potrebbe restare su questo dispositivo. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo per rimuoverla.',
  forgetFailedMobile:
    'Impossibile cancellare l’archivio sicuro di questo dispositivo. Cancella l’archiviazione di GladOffice nelle impostazioni del dispositivo.',
  help_customMobile:
    'Per qualsiasi servizio che funziona come l’API di chat di OpenAI. Inserisci il suo URL di base, che di solito termina con /v1. Il semplice http:// funziona solo per localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Le richieste vanno direttamente a api.deepseek.com. Crea una chiave su platform.deepseek.com. deepseek-flash sa leggere le immagini, quindi può guardare le pagine renderizzate; deepseek-v4-pro legge solo testo.',
  help_openrouter:
    'Le richieste vanno direttamente a openrouter.ai, che le passa al modello che scegli. Crea una chiave su openrouter.ai; Prova connessione elenca i suoi ID modello.',
  thinkingMode: 'Ragionamento',
  thinkingAuto: 'Automatico (in base all’editor)',
  thinkingOn: 'Sempre attivo',
  thinkingOff: 'Sempre disattivato',
  thinkingModeNote:
    'Il ragionamento è più lento ma commette meno errori. In automatico il modello ragiona nei documenti, nei fogli di calcolo, nei PDF e nel codice, dove conta la precisione, e risponde più in fretta in design, siti web, app, presentazioni e musica.',
  pictures: 'Questo modello sa leggere le immagini',
  picturesNote:
    'Selezionala se il modello accetta immagini (pagine renderizzate, immagini allegate, annotazioni). Prova connessione la seleziona quando il fornitore lo indica.',
  modelReadsPictures: 'legge le immagini',
  modelTextOnly: 'solo testo',
  testConnection: 'Prova connessione',
  testing: 'Prova della connessione in corso…',
  testOk: 'Connesso. La chiave funziona e il modello “{model}” è disponibile.',
  testPictures: 'Sa leggere le immagini, quindi può guardare le pagine renderizzate.',
  testNoPictures: 'Non sa leggere le immagini, quindi non può guardare le pagine renderizzate.',
  testModelMissing:
    'Connesso e la chiave funziona, ma questo fornitore non elenca il modello “{model}”. Scegli uno dei suoi ID modello.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Il fornitore ha rifiutato la chiave API. Controlla di aver copiato la chiave per intero e che sia ancora attiva.',
  problem_rateLimit:
    'È stato raggiunto il limite di richieste o la quota del fornitore. Attendi un momento, oppure controlla il tuo piano e il saldo presso il fornitore.',
  problem_notFound:
    'A questo indirizzo non è stato trovato nulla. Controlla l’URL di base: di solito termina con /v1, senza /chat/completions.',
  problem_model:
    'Il fornitore non conosce questo ID modello. Controlla l’ID del modello nelle impostazioni AI.',
  problem_tooLarge:
    'La richiesta era troppo grande per il modello. Avvia una nuova conversazione oppure allega meno file o file più piccoli.',
  problem_badRequest:
    'Il fornitore ha rifiutato la richiesta. Controlla l’ID del modello nelle impostazioni AI; alcuni modelli non accettano immagini o strumenti.',
  problem_server: 'Il fornitore ha avuto un problema dal suo lato. Riprova tra un momento.',
  problem_unreachable:
    'Il fornitore non è raggiungibile. Controlla la connessione e l’indirizzo. Alcuni servizi non accettano richieste dalle pagine web.',
  problem_unreachableDesktop:
    'Il fornitore non è raggiungibile. Controlla la connessione e l’indirizzo nelle impostazioni AI.',
  problem_connectionLost:
    'La connessione al fornitore si è interrotta prima della fine della risposta. Riprova.',
  problem_invalidResponse:
    'Il fornitore ha inviato una risposta che GladOffice non è riuscito a leggere. Riprova; se continua a succedere, prova un altro modello.',
  localAgent: 'Agente locale (ACP)',
  help_acp:
    'GladOffice usa un agente di programmazione che hai installato su questo computer e a cui hai già effettuato l’accesso. L’uso è coperto dal tuo abbonamento all’agente. GladOffice lo avvia solo quando premi Invia.',
  acpAgent: 'Agente',
  acpCustomAgent: 'Agente personalizzato',
  acpCommand: 'Comando',
  acpTermsNote: 'Qui si applicano le condizioni d’uso del fornitore dell’agente.',
  acpChecking: 'Ricerca dell’agente…',
  acpFound: 'Agente trovato: {path}',
  acpNotFound: 'Agente non trovato su questo computer. Installalo:',
  acpLogin: 'Poi accedi:',
  acpNeedsExtension: 'Servono l’estensione per il browser e il connettore GladOffice.',
  acpConnectorLink: 'Scarica l’estensione e il connettore',
  acpSetup: 'Poi configura il connettore:',
  acpNeedsConnector: 'Serve il connettore GladOffice. Configuralo:',
  copyCommand: 'Copia',
  commandCopied: 'Copiato',
  error_agent: 'Scegli un agente locale.',
  acpProblem_noHost:
    'Gli agenti locali richiedono l’estensione per il browser e il connettore GladOffice, oppure l’app desktop. Consulta le impostazioni AI.',
  acpProblem_notFound:
    'Il comando dell’agente non è stato trovato su questo computer. Consulta le impostazioni AI.',
  acpProblem_noConnector:
    'L’agente non riesce a connettersi a GladOffice. Il connettore non è configurato. Consulta le impostazioni AI.',
  acpProblem_start: 'L’agente non si è avviato o non ha risposto.',
  acpProblem_login: 'Accedi all’agente da un terminale e riprova:',
  acpProblem_exited: 'L’agente si è arrestato in modo imprevisto. Riprova.',
  acpProblem_refused: 'L’agente ha rifiutato la richiesta.',
  acpProblem_protocol: 'L’agente ha inviato una risposta che GladOffice non è riuscito a leggere.',
  acpProblem_off:
    'Gli agenti locali sono disattivati o questo agente non è selezionato. Attiva la funzione e seleziona l’agente nelle impostazioni dell’estensione GladOffice.',
  acpProblem_offDesktop:
    'Gli agenti locali sono disattivati o questo agente non è selezionato. Attiva la funzione e seleziona l’agente nella sezione «Agenti locali su questo computer» delle impostazioni AI.',
  acpOff: 'Attiva gli agenti locali nelle impostazioni dell’estensione GladOffice.',
  acpOffDesktop:
    'Attiva gli agenti locali qui sotto, nella sezione «Agenti locali su questo computer».',
  acpNoneTicked: 'Seleziona un agente nelle impostazioni dell’estensione GladOffice.',
  acpNoneTickedDesktop: 'Seleziona un agente qui sotto.',
  acpOpenSettings: 'Apri le impostazioni dell’estensione',
  acpLocalTitle: 'Agenti locali su questo computer',
  acpSwitch: 'Consenti a GladOffice di usare gli agenti AI locali',
  acpNoticeLead:
    'Con questa opzione attiva, le pagine di GladOffice possono avviare su questo computer gli agenti AI che selezioni qui sotto. Gli agenti usano il tuo account e il tuo abbonamento per modificare i tuoi documenti.',
  acpNoticeTrust:
    'Devi fidarti di gladoffice.com. Il codice eseguito sul sito può avviare gli agenti che selezioni e rispondere al posto tuo alle loro richieste di autorizzazione.',
  acpNoticeTerms:
    'Prima di usare un agente, verifica che le condizioni d’uso del fornitore consentano a un’app di terze parti di usare il tuo abbonamento. Alcuni fornitori lo vietano. Ad esempio, qui non puoi usare gli abbonamenti a Claude di Anthropic.',
  acpNoticeResponsible:
    'Se violi le condizioni d’uso di un fornitore, sei responsabile delle conseguenze (ad esempio, la limitazione o la chiusura del tuo account).',
  acpNoticeTurnOff: 'Disattiva questa opzione quando non ti serve.',
  acpUnderstand: 'Ho capito',
  acpAllowed: 'Agenti che GladOffice può avviare',
  acpSaveFailed: 'Impossibile salvare l’impostazione.',
  acpSaved: 'Impostazione salvata.',
  acpSaveCancelled: 'Salvataggio annullato. Nessuna modifica apportata.',
  copyPromptProvider: 'Copia il prompt nel mio strumento di IA (tramite MCP)',
  help_prompt:
    'Da qui non viene inviato nulla. Ogni azione AI copia un prompt. Incollalo nel tuo strumento AI collegato al server MCP di GladOffice. Lo strumento modificherà il documento aperto. Per configurare la connessione, esegui il comando «npx gladoffice setup».',
  problem_offline:
    '«Lavora solo offline» è attivo nelle impostazioni: non è stato inviato nulla. Disattivalo per usare questo fornitore.',
  acpProblem_offline:
    '«Lavora solo offline» è attivo nelle impostazioni: gli agenti locali non si avviano. Disattivalo per usarne uno.',
  encryptKey: 'Cifra la chiave API con una frase segreta',
  encryptKeyNote:
    'La chiave viene salvata in forma cifrata. L’app chiede la frase segreta una sola volta per pagina, prima della prima richiesta. Se la dimentichi, non puoi recuperarla: scegli «Dimentica chiave» e inserisci di nuovo la chiave.',
  passphrase: 'Frase segreta',
  passphraseConfirm: 'Conferma la frase segreta',
  passphraseKeep: 'Lascia vuoto per mantenere la frase segreta attuale',
  error_passphrase: 'Inserisci la stessa frase segreta in entrambi i campi.',
  error_locked:
    'La chiave è ancora bloccata. Inserisci la sua frase segreta per modificare queste impostazioni.',
  unlockTitle: 'Sblocca la chiave API',
  unlockText: 'Inserisci la frase segreta usata per cifrare la tua chiave API in questo browser.',
  unlockWrong: 'La frase segreta non è corretta.',
  unlockButton: 'Sblocca',
  unlockCancel: 'Annulla',
  problem_quota:
    'L’account presso questo fornitore non ha più credito né quota. Controlla il piano e il saldo presso il fornitore.',
} satisfies AiPanelStrings
