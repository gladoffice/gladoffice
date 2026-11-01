// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Apri GladOffice',
  navAbout: 'Informazioni',
  navPrivacy: 'Privacy',
  navLicenses: 'Licenze',
  navStyles: 'Stili',
  opensInNewTab: 'si apre in una nuova scheda',

  // Not found (404.html)
  notFoundTitle: 'Pagina non trovata',
  notFoundText:
    'Non c’è nulla a questo indirizzo. Il link potrebbe essere obsoleto o contenere un errore di battitura.',

  // About
  aboutTitle: 'Informazioni su GladOffice',
  aboutDescription:
    'GladOffice è una suite per ufficio gratuita che funziona nel browser, senza account. I tuoi file restano sul tuo dispositivo.',
  aboutIntro: 'GladOffice è una suite per ufficio gratuita che funziona nel browser.',
  aboutApps:
    'Include documenti, fogli di calcolo, presentazioni, PDF, design, prototipi di siti web e app, e codice e testo.',
  aboutNoAccount: 'Non serve un account.',
  aboutOffline: 'Funziona offline.',
  aboutLocal: 'I tuoi file restano sul tuo dispositivo.',
  aboutFormats: 'Apre e salva file Word, Excel, PowerPoint e PDF.',
  aboutAi: 'AI facoltativa con il tuo fornitore.',
  versionHeading: 'Versione',
  version: 'Versione {version}',
  licensesPointer: 'Codice sorgente, licenze e autorizzazioni: {licenses}.',
  connectorPointer:
    'Gli strumenti AI sul tuo computer, come Claude Code o Codex, possono lavorare in GladOffice tramite il {connector}.',
  licenseLink: 'Licenza',
  thirdPartyNotices: 'Note di terze parti',
  noticeLink: 'Avviso',
  converterText:
    'Il convertitore facoltativo apre e salva i file Office meno recenti e i file OpenDocument (doc, xls, ppt, odt, ods, odp e rtf) usando LibreOffice, compilato per WebAssembly, distribuito con licenza Mozilla Public License 2.0. Il suo codice sorgente: {libreoffice}. Le nostre modifiche e gli script per compilarlo: {buildScripts}.',
  contactHeading: 'Contatti',
  contactText: 'Domande e suggerimenti sono benvenuti all’indirizzo {email}.',
  privacyPointer: 'Come GladOffice gestisce i tuoi dati: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licenze e riconoscimenti',
  licensesDescription:
    'Licenze, autorizzazioni e riconoscimenti per GladOffice, le sue librerie e le opere che realizzi con esso.',
  openSourceHeading: 'Open source',
  openSourceText:
    'GladOffice è open source con licenza Apache-2.0: {license}. Codice sorgente: {github}. I componenti di terze parti mantengono le proprie licenze.',
  ownershipHeading: 'I tuoi file sono tuoi',
  ownershipText:
    'I documenti e le altre opere che realizzi sono di tua proprietà. Non rivendichiamo alcun diritto su di essi.',
  permissionHeading: 'Autorizzazione aggiuntiva alla licenza Apache-2.0',
  permissionText:
    'Oltre alla licenza Apache-2.0, i documenti, le diapositive, i siti, i video, la musica e le altre opere che realizzi con i modelli, le immagini, le icone, la musica e i suoni di GladOffice possono essere utilizzati per qualsiasi scopo, incluso l’uso commerciale, senza attribuzione e senza includere alcun avviso di licenza.',
  permissionScope:
    'Questa autorizzazione riguarda le tue opere. I font e i componenti di terze parti mantengono le proprie licenze.',
  templatesHeading: 'Modelli',
  templatesText:
    'I modelli di GladOffice sono realizzati dai suoi collaboratori con l’aiuto dell’AI.',
  templatesGallery:
    'I modelli di siti web della raccolta TheGallery sono adattati da TheGallery di Kyle Provost (licenza MIT, copyright 2026 Kyle Provost), anch’essa realizzata con l’aiuto dell’AI. Tutti i modelli sono distribuiti con licenza MIT, con l’autorizzazione aggiuntiva sopra indicata per le opere che realizzi con essi.',
  picturesHeading: 'Immagini',
  picturesText:
    'Le immagini di GladOffice sono realizzate dai suoi collaboratori con l’aiuto dell’AI e sono dedicate al pubblico dominio ai sensi di CC0 1.0 Universal.',
  picturesGallery:
    'Le immagini dei modelli di siti web TheGallery sono tratte dal codice dei siti stessi e sono distribuite con licenza MIT: TheGallery, copyright 2026 Kyle Provost. Grazie. L’attribuzione completa e la licenza sono riportate nell’{notice}.',
  iconsHeading: 'Icone',
  iconsText:
    'Phosphor Icons è una libreria di icone di terze parti distribuita con licenza MIT. La sua licenza completa è riportata nelle {notices}.',
  fontsHeading: 'Font',
  fontsText:
    'Tutte le famiglie di font incluse in GladOffice sono distribuite con licenza SIL Open Font License (OFL) o Apache 2.0. È consentito incorporarle nei documenti. I nomi riservati dei font e le eventuali ridenominazioni locali sono documentati nell’{notice} e nelle licenze dei font riportate nelle {notices}. I file dei font OFL non possono essere venduti da soli.',
  musicHeading: 'Musica e suoni',
  musicIntro:
    'La musica e i suoni in GladOffice sono conservati come spartiti o come parametri di sintesi nel codice, non come registrazioni.',
  musicScores:
    'Un file .gladmusic contiene i dati delle note: note, ritmo e scelta dello strumento. I file degli spartiti sia dei brani originali sia dei brani classici sono rilasciati secondo CC0 1.0 Universal; vedi {scoreLicense}.',
  musicSources:
    'Gli spartiti classici provengono da edizioni a stampa di pubblico dominio e da codifiche CC0 o di pubblico dominio. Grazie a OpenScore, PDMX, Mutopia e alle altre fonti elencate nell’{notice}.',
  musicSynth:
    'Il suono è generato nel tuo browser dal sintetizzatore di GladOffice (codice Apache-2.0). I suoni degli strumenti sono file di parametri di quel sintetizzatore, parte del software Apache-2.0, tarati su registrazioni CC0 o di pubblico dominio che non vengono distribuite. Le fonti sono riportate nell’{notice} e nelle {assets}.',
  musicEffects:
    'Gli effetti sonori sono generati dal sintetizzatore a partire da parametri di sintesi definiti nel codice (MIT). Alcuni di questi parametri sono stati ricavati analizzando registrazioni di riferimento, che non vengono distribuite; vedi “Sound effects analysed from recordings” nelle {assets}.',
  musicExports:
    'La musica e i suoni che esporti o inserisci nelle tue presentazioni sono tue opere ai sensi dell’autorizzazione aggiuntiva sopra indicata. Sono inclusi MP3, WAV, FLAC, M4A, spartiti PDF/PNG/SVG e video.',
  builtOnHeading: 'Tecnologie utilizzate e codice sorgente',
  builtOnIntro:
    'GladOffice utilizza principalmente i seguenti motori e librerie di terze parti (tra gli altri):',
  builtOnSvelte: 'Svelte (quasi tutta l’interfaccia, tranne Sheets);',
  builtOnText:
    'GenOffice di Mainfunc, Inc. (Genspark), Apache-2.0 (l’editor di documenti e i motori che leggono, scrivono e convertono i file .docx, .xlsx e .pptx);',
  builtOnDocs: 'Tiptap e ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc e Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract e QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX e Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow e tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz e Mediabunny (impaginazione, font e video).',
  enginesText:
    'Le loro licenze e i riconoscimenti sono riportati nelle {notices}; ulteriori ringraziamenti sono riportati nell’{notice}.',
  mtxText:
    'Il decodificatore MicroType Express (MTX) è distribuito con licenza MPL-2.0. Il suo codice sorgente si trova nel repository in {mtx}.',
  trademarksHeading: 'Dichiarazione',
  trademarksText:
    'GladOffice è un progetto indipendente. Non è affiliato a Microsoft, Adobe, Genspark o ad alcun’altra azienda o organizzazione. Word, Excel, PowerPoint, PDF e gli altri nomi menzionati sono marchi dei rispettivi proprietari e vengono utilizzati solo per descrivere la compatibilità con i formati dei file.',
  sourceStatementText:
    'Questo progetto non ha disassemblato né sottoposto a ingegneria inversa alcun software proprietario a codice chiuso. Tutto il codice e tutte le librerie esterne che utilizza sono liberi e open source, con licenze permissive (come MIT, Apache 2.0 e BSD) o licenze copyleft deboli (MPL 2.0); non utilizza codice con licenze copyleft forti come GPL, AGPL o LGPL.',
  copyrightHeading: 'Questioni di diritto d’autore',
  copyrightText:
    'Se hai una questione relativa al diritto d’autore da segnalare, contatta {email} indicando l’elemento e i dettagli, così potremo esaminarla.',
  scoreLicenseLink: 'Licenza degli spartiti (CC0 1.0)',
  assetModificationsLink: 'Modifiche alle risorse',

  // Connector (connector.html)
  connectorTitle: 'Connettore GladOffice',
  connectorDescription:
    'Installa il connettore GladOffice, il piccolo programma che permette agli strumenti AI sul tuo computer di lavorare con GladOffice.',
  connectorIntro:
    'Gli strumenti AI sul tuo computer, come Claude Code, Codex o Cursor, lavorano con GladOffice tramite un piccolo programma sullo stesso computer: il connettore GladOffice. Una pagina web o un’estensione del browser non può svolgere la funzione di quel programma, quindi lo installi una sola volta, fuori dal browser.',
  connectorInstallHeading: 'Installa',
  connectorNode:
    'Il connettore richiede Node.js 22.12 o una versione successiva. Esegui il comando per il tuo sistema in un terminale: collega i tuoi browser e i tuoi strumenti AI in un solo passaggio.',
  connectorMacLinux: 'macOS e Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Sviluppatori (npm)',
  connectorAfter:
    'Poi riavvia gli strumenti AI che erano già in esecuzione, in modo che trovino il connettore, e seleziona Riprova nell’estensione del browser di GladOffice.',
  connectorRemoveHeading: 'Rimuovi',
  connectorRemove: 'Per scollegare nuovamente i tuoi browser e gli strumenti AI, esegui:',
  connectorReleases:
    'Gli script di installazione fanno parte di ogni versione di GladOffice ({releases}). Verificano la presenza di Node.js e poi eseguono il comando di configurazione sopra indicato.',
  copy: 'Copia',
  copied: 'Copiato',

  // Privacy
  privacyTitle: 'Privacy',
  privacyDescription:
    'GladOffice non raccoglie alcun dato su di te. I tuoi documenti non lasciano mai il tuo dispositivo.',
  privacyIntro:
    'GladOffice funziona nel tuo browser. Non raccogliamo alcun dato su di te e i tuoi documenti non lasciano mai il tuo dispositivo.',
  noneHeading: 'Cosa non abbiamo',
  noneAnalytics: 'Nessuna analisi o statistica di alcun tipo.',
  noneTracking: 'Nessuna pubblicità e nessun tracciamento da parte di plugin dei social media.',
  noneAccounts: 'Nessun account.',
  noneCookies:
    'Nessun cookie o dato simile inviato a un server. Ciò che GladOffice conserva nel tuo browser (impostazioni come lingua e tema, file recenti, copie di recupero) serve solo a far funzionare l’app: rimane nel tuo browser, non viene mai sincronizzato tra dispositivi e viene eliminato quando cancelli i dati del browser relativi a questo sito. Il sito stesso è statico; l’app funziona localmente nel tuo browser.',
  noneFonts:
    'Nessun font esterno. Tutti i font sono ospitati sul nostro dominio; non utilizziamo Google Fonts né altri servizi di font.',
  noneResources:
    'Nessuna risorsa esterna. I modelli e gli altri file sono ospitati sul nostro dominio; non carichiamo contenuti tramite collegamenti diretti né incorporiamo contenuti da altri siti.',
  documentsHeading: 'I tuoi documenti',
  documentsText:
    'I documenti che apri, crei e modifichi non lasciano mai il tuo dispositivo. L’elenco dei file recenti e le copie di recupero che proteggono il lavoro non salvato sono conservati nella memoria del tuo browser (IndexedDB). La cache offline contiene solo l’app, i modelli e i font, mai i tuoi documenti.',
  aiHeading: 'AI',
  aiText:
    'L’AI è disattivata per impostazione predefinita. Solo dopo che hai configurato il tuo fornitore AI e premuto Invia, i contenuti vengono inviati direttamente dal tuo browser a quel fornitore, secondo la sua informativa sulla privacy. Non c’è alcun nostro server intermedio e le tue chiavi restano sul tuo dispositivo.',
  externalHeading: 'Contenuti esterni nei documenti',
  externalText:
    'Le immagini che un documento richiama tramite link ad altri siti non vengono caricate: GladOffice mostra invece un segnaposto o un link, quindi l’apertura di un documento non contatta mai altri siti.',
  logsHeading: 'Log del server',
  logsText:
    'Il sito è composto da pagine statiche ospitate su Cloudflare; non gestiamo server nostri e non conserviamo log degli accessi. Per fornire le pagine e bloccare gli attacchi, Cloudflare tratta i dettagli tecnici di ogni visita (come l’indirizzo IP e i dettagli del browser, e un cookie di sicurezza quando necessario) secondo {cloudflarePolicy}, non sotto il nostro controllo. Abbiamo disattivato tutte le funzioni statistiche facoltative di Cloudflare (come Web Analytics e le analisi delle prestazioni del browser) e le nostre pagine non contengono script di analisi di alcun tipo; il pannello mostra solo i totali integrati nella piattaforma, mai i singoli visitatori.',
  cloudflarePolicy: 'la propria informativa sulla privacy',
  logsOtherSites:
    'I nostri altri siti sotto gladoffice.com (i siti dei modelli, tmpl…; i siti dei font, font…; i siti delle immagini, img…) e i file del convertitore di documenti sono ospitati allo stesso modo.',
  extensionHeading: 'Estensione del browser e strumenti AI sul tuo computer',
  extensionText:
    'L’estensione del browser di GladOffice è facoltativa. Funziona solo su gladoffice.com, richiede un’unica autorizzazione (per comunicare con un programma sul tuo computer), non raccoglie nulla e non invia nulla a internet. Si limita a trasmettere messaggi tra la pagina di GladOffice e lo strumento da riga di comando di GladOffice sul tuo computer, attraverso il quale uno strumento AI che esegui tu stesso può leggere e modificare i documenti aperti nella pagina. Non avviene alcuna connessione finché non la autorizzi nella pagina; mentre uno strumento è connesso, la pagina lo segnala e puoi interrompere la connessione in qualsiasi momento. L’app desktop accetta le stesse connessioni, solo dal tuo computer. Ciò che uno strumento di questo tipo inoltra al suo fornitore AI dipende da quello strumento e da quel fornitore.',
  desktopHeading: 'App desktop e mobili, riga di comando',
  desktopText:
    'Le app desktop e mobili e lo strumento da riga di comando non raccolgono nulla. Nelle app, l’AI funziona come descritto sopra, con la differenza che le richieste partono dall’app anziché da un browser e le chiavi che scegli di memorizzare vengono conservate nell’archivio sicuro del sistema. Lo strumento da riga di comando non effettua richieste di rete di propria iniziativa.',
  changesHeading: 'Modifiche',
  changesText: 'Quando questa pagina cambia, aggiorniamo la data in fondo.',
  questionsHeading: 'Suggerimenti e domande',
  questionsText:
    'Suggerimenti e domande sono benvenuti come segnalazioni e discussioni su GitHub ({github}) o via email a {email}.',
  updated: 'Ultimo aggiornamento: {date}',
} satisfies SiteStrings
