// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Fornitore di IA e impostazioni della chiave locale',
  byokTitle: 'Usa la tua chiave',
  byokNote:
    'GladOffice non ha server di IA, account o crediti. Solo facendo clic su Invia viene contattato il fornitore scelto, che può addebitare i costi della sua API.',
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
  askTitle: 'Chiedi all’IA',
  askNote:
    'Le risposte sono suggerimenti. Controllale prima di usarle. Questo pannello non modifica i documenti automaticamente.',
  conversation: 'Conversazione con l’IA',
  yourMessage: 'Il tuo messaggio',
  promptPlaceholder: 'Scrivi una richiesta o incolla il testo su cui vuoi aiuto',
  includeContext: 'Includi il testo del documento corrente in questa richiesta',
  send: 'Invia al fornitore',
  stop: 'Interrompi',
  storageUnavailable:
    'L’archiviazione del browser non è disponibile. Le chiavi possono comunque essere usate in memoria, dove consentito.',
  savedRemembered: 'Salvata in questo browser. Non è stata fatta alcuna richiesta di rete.',
  savedSession: 'Pronta per questa sessione. Non è stata fatta alcuna richiesta di rete.',
  sessionNotStored:
    'Pronta per questa sessione. La nuova chiave non è stata salvata, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser e tornare dopo il ricaricamento. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  saveFailed: 'Impossibile salvare le impostazioni.',
  forgotten: 'La chiave e questa conversazione sono state cancellate.',
  forgetPartial:
    'La chiave è disattivata per questa pagina, ma una chiave salvata in precedenza potrebbe restare nell’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser per rimuoverla.',
  forgetFailed:
    'Impossibile cancellare l’archiviazione del browser. Cancella i dati di questo sito nelle impostazioni del browser.',
  chooseProviderFirst:
    'Scegli prima un fornitore e applica qui sopra le impostazioni della chiave.',
  waitingFor: 'In attesa di {provider}…',
  you: 'Tu',
  ai: 'IA',
  noText: 'Non è stato restituito alcun testo.',
  maxTokens: 'Il fornitore si è fermato al limite di token in uscita.',
  requestFailed: 'Richiesta all’IA non riuscita.',
  help_anthropic:
    'Le richieste dirette includono l’intestazione direct-browser-access richiesta da Anthropic. La chiave e il testo scelto vanno solo ad api.anthropic.com.',
  help_openai:
    'Le richieste dirette vanno ad api.openai.com. OpenAI consiglia di tenere le chiavi lato server; usare la propria chiave in un browser la espone a script ed estensioni. Il supporto CORS può variare in base all’endpoint o all’account.',
  help_gemini:
    'Le richieste dirette vanno a generativelanguage.googleapis.com, con la chiave in un’intestazione, mai nell’URL. Google consiglia di tenere le chiavi di produzione lato server.',
  help_custom:
    'Usa un endpoint di cui ti fidi. Deve supportare POST /chat/completions e le richieste preliminari OPTIONS che consentono la tua origine, Content-Type e Authorization. GladOffice non può aggirare CORS. HTTP è consentito solo per localhost o 127.0.0.1, secondo le autorizzazioni di rete locale del browser.',
  error_provider: 'Scegli un fornitore di IA supportato.',
  error_key: 'Inserisci la tua chiave API.',
  error_model: 'Inserisci un ID modello del tuo fornitore.',
  error_modelSpaces: 'Un ID modello non può contenere spazi.',
  error_baseUrl: 'Inserisci l’URL di base completo dell’API personalizzata.',
  error_ipv6:
    'Per gli endpoint HTTP locali usa http://localhost o http://127.0.0.1. L’HTTP su IPv6 è bloccato dai criteri di sicurezza del browser.',
  error_https: 'Gli endpoint personalizzati devono usare HTTPS (o HTTP su localhost).',
  error_endpointParts:
    'L’endpoint non può contenere credenziali, parametri di query o un frammento.',
} satisfies AiPanelStrings
