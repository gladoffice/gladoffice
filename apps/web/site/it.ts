// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Apri {brand}',
  navAbout: 'Informazioni',
  navPrivacy: 'Privacy',
  navLicenses: 'Licenze',
  navStyles: 'Stili',
  navHelp: 'Guida',
  navDocs: 'Documentazione',
  opensInNewTab: 'si apre in una nuova scheda',

  // Not found (404.html)
  notFoundTitle: 'Pagina non trovata',
  notFoundText:
    'Non c’è nulla a questo indirizzo. Il link potrebbe essere obsoleto o contenere un errore di battitura.',

  // About
  aboutTitle: 'Informazioni su {brand}',
  aboutDescription:
    'Che cos’è questa app e cosa fa, quale versione è online, dove si trovano il codice sorgente e le licenze e come contattarci.',
  aboutIntro: '{brand} è una suite per ufficio gratuita e open source per il browser e il desktop.',
  aboutApps:
    'Include strumenti per documenti, fogli di calcolo, presentazioni, PDF, design, prototipi di siti web e app, video, immagini, disegni vettoriali, musica, audio, codice e testo.',
  aboutNoAccount: 'Non serve un account e non c’è tracciamento.',
  aboutOffline: 'Funziona offline.',
  aboutLocal: 'I tuoi file restano sul tuo dispositivo.',
  aboutFormats: 'Apre e salva file Word, Excel, PowerPoint e PDF.',
  aboutAi:
    'L’AI è facoltativa e puoi usare il tuo fornitore. Il riconoscimento del testo, la rimozione dello sfondo e degli oggetti e la sintesi vocale funzionano sul tuo dispositivo.',
  versionHeading: 'Versione',
  version: 'Versione {version}',
  licensesPointer: 'Codice sorgente, licenze e autorizzazioni: {licenses}.',
  footerLicence: 'Testo {text} · Immagini {pictures} · Codice {code}',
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
    'GladOffice è open source ed è distribuito con l’Apache License 2.0 ({license}). Il codice sorgente è disponibile su {github}. I componenti di terze parti mantengono le proprie licenze.',
  ownershipHeading: 'I tuoi file sono tuoi',
  ownershipText:
    'I documenti e le altre opere che realizzi sono di tua proprietà. Non rivendichiamo alcun diritto su di essi.',
  permissionHeading: 'Autorizzazione aggiuntiva per le tue opere',
  permissionText:
    'Inoltre, i documenti, le diapositive, i siti, i video, la musica e le altre opere che realizzi con i modelli, le immagini, le icone, la musica e i suoni di GladOffice possono essere utilizzati per qualsiasi scopo, incluso l’uso commerciale, senza attribuzione né avvisi di licenza.',
  permissionScope:
    'Questa autorizzazione riguarda le tue opere. I font e i componenti di terze parti mantengono le proprie licenze.',
  templatesHeading: 'Modelli',
  templatesText:
    'I modelli di GladOffice sono realizzati dai suoi collaboratori con l’aiuto dell’AI.',
  websiteTextHeading: 'Testi dei siti web e prompt',
  websiteText:
    'I testi presenti esclusivamente sui siti di GladOffice, ossia le descrizioni degli stili sul sito Stili e gli articoli sul sito della Guida, sono distribuiti con licenza {ccBySa}. I testi inclusi anche nell’app o nello strumento da riga di comando, come le guide per l’IA e la guida integrata, sono distribuiti con la licenza Apache 2.0, come il codice.',
  promptsText:
    'I prompt che puoi copiare dal sito degli stili e dall’app sono dedicati al pubblico dominio ai sensi di {cc0}.',
  promptsCheck:
    'Prima di usare ciò che l’IA genera a partire da un prompt, controlla il risultato e verifica in particolare che non violi i diritti altrui.',
  picturesHeading: 'Immagini',
  picturesText:
    'Le immagini di GladOffice sono realizzate dai suoi collaboratori con l’aiuto dell’AI e sono dedicate al pubblico dominio ai sensi di CC0 1.0 Universal.',
  illustrationsText:
    'Alcuni personaggi della libreria di risorse SVG sono disegni tratti da quattro raccolte dedicate al pubblico dominio ai sensi di CC0 1.0. Si tratta di Humaaans e Open Peeps di Pablo Stanley e di Toon Characters 1 e Shape Characters di Kenney. Ringraziamo i loro autori. Per GladOffice, i disegni sono stati ritagliati di nuovo in parti separate e dotati di uno scheletro per l’animazione. I personaggi di Open Peeps sono stati colorati con la palette ufficiale della raccolta. La fonte di ogni disegno è indicata in {assets}.',
  iconsHeading: 'Icone',
  iconLibrariesText:
    'Le icone provengono da librerie di icone di terze parti: Phosphor Icons, Octicons e Fluent UI System Icons con licenza MIT, e Lucide con licenza ISC. Le licenze complete sono riportate nelle {notices}.',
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
    'Il suono è generato nel tuo browser dal sintetizzatore di GladOffice (codice Apache-2.0). I suoni degli strumenti sono definiti in file di parametri del sintetizzatore che fanno parte del software con licenza Apache-2.0. Questi parametri sono stati tarati su registrazioni CC0 o di pubblico dominio che non vengono distribuite con il software. Le fonti sono riportate nell’{notice} e nelle {assets}.',
  musicEffects:
    'Gli effetti sonori sono generati dal sintetizzatore a partire da parametri di sintesi definiti nel codice (Apache-2.0). Alcuni di questi parametri sono stati ricavati analizzando registrazioni di riferimento che non vengono distribuite con il software. Vedi la sezione “Sound effects analysed from recordings” nelle {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract e QuickJS (per i PDF; Tesseract riconosce anche il testo nelle immagini);',
  builtOnCode: 'CodeMirror, marked, KaTeX e Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow e tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz e Mediabunny (impaginazione, font e video).',
  builtOn3d: 'three.js (modelli e scene 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (rimozione dello sfondo delle immagini) e MI-GAN (rimozione di oggetti e imperfezioni; il modello è stato addestrato con il set di dati Places2, che gli autori mettono a disposizione per la ricerca accademica e l’istruzione);',
  builtOnUpscale:
    'Real-ESRGAN (ingrandimento delle immagini; gli autori hanno addestrato il modello sulle raccolte di immagini DF2K e OST. DIV2K, che fa parte di DF2K, è «disponibile esclusivamente per la ricerca accademica»);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba e pypinyin (sintesi vocale offline; i dati di addestramento delle voci cinesi di Kokoro sono stati concessi in licenza da LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD e OpenCC (riconoscimento vocale offline);',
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
    'Nessun cookie o dato simile viene inviato a un server. GladOffice conserva nel browser solo ciò che serve al funzionamento dell’app: le impostazioni (come la lingua, il tema e il nome che indichi per i commenti), l’elenco dei file recenti e le copie di ripristino. Questi dati restano nel browser, non vengono mai sincronizzati tra dispositivi e vengono eliminati quando cancelli i dati di questo sito dal browser. In Impostazioni puoi esportare le impostazioni in un file, anche insieme ai documenti salvati nel browser, se vuoi. Puoi poi importare di nuovo il contenuto del file. Il file resta dove lo salvi e le chiavi dei fornitori di AI non vengono mai esportate. Il sito è statico; l’app funziona in locale nel browser.',
  noneFonts:
    'Nessun font esterno. Tutti i font sono ospitati sul nostro dominio; non utilizziamo Google Fonts né altri servizi di font.',
  noneResources:
    'Nessuna risorsa esterna. I modelli e gli altri file sono ospitati sul nostro dominio; non carichiamo contenuti tramite collegamenti diretti né incorporiamo contenuti da altri siti.',
  documentsHeading: 'I tuoi documenti',
  documentsText:
    'I documenti che apri, crei e modifichi non lasciano mai il dispositivo. Oltre a ciò che viene inviato a un fornitore AI (vedi sotto), ci sono tre eccezioni, e le avvii tutte tu. Quando un altro sito web invia un file a GladOffice e accetti di aprirlo, il salvataggio rimanda il file modificato a quel sito. Il telecomando dell’app desktop invia le diapositive e le tue note del relatore al telefono tramite la rete locale, senza crittografia. Quando pubblichi un sito web, i suoi file vanno al servizio che hai scelto (vedi sotto).L’elenco dei file recenti e le copie di ripristino che proteggono il lavoro non salvato restano nell’archivio del browser (IndexedDB). La cache offline contiene solo l’app e i file che scarica dai nostri siti: modelli, immagini, musica e caratteri, nonché il convertitore, i dati di riconoscimento del testo, i modelli AI e le voci una volta che li hai usati. Non contiene mai i tuoi documenti.',
  aiHeading: 'AI',
  aiText:
    'L’AI è disattivata per impostazione predefinita. Dopo che hai configurato il tuo fornitore AI, i contenuti gli vengono inviati, direttamente dal browser, solo quando premi Invia o avvii un comando AI, come Traduci documento, Controlla ortografia o Genera un’immagine. Prova connessione e Usa queste impostazioni inviano un breve test. Non passano per nostri server e le chiavi restano sul dispositivo. Il riconoscimento del testo, il riconoscimento vocale, la rimozione dello sfondo, la rimozione degli oggetti con l’AI, l’ingrandimento e miglioramento intelligenti, la riduzione rumore intelligente e la sintesi vocale non richiedono un fornitore: funzionano sul tuo dispositivo, con modelli e dati scaricati dal nostro sito la prima volta che li usi, e i contenuti elaborati restano sul dispositivo.',
  externalHeading: 'Contenuti esterni nei documenti',
  externalText:
    'Le immagini che un documento richiama da altri siti non vengono caricate: GladOffice mostra un segnaposto o un collegamento, quindi aprire un documento non comporta contatti con altri siti. I contenuti incorporati che aggiungi tu in Design, Website & App e Slides, ad esempio un video o una mappa, vengono caricati dal loro sito solo dopo che premi Anteprima. Un sito che esporti li carica normalmente. Quando firmi un documento con una marca temporale, solo l’impronta della firma viene inviata al server di marcatura temporale che indichi.',
  publishHeading: 'Pubblicazione di un sito web',
  publishText:
    'Quando premi Pubblica, GladOffice invia i file del sito web e il tuo token di accesso o il tuo accesso direttamente dal tuo dispositivo al servizio che hai scelto, Cloudflare o GitHub, e a nessun altro. Anche quando premi Accedi, oppure apri o salvi gli articoli di un sito pubblicato, GladOffice comunica direttamente con quel servizio. Per il resto, non viene inviato nulla prima che tu prema Pubblica. Chiunque può aprire il sito pubblicato e tutti possono vedere i file di un repository pubblico.',
  publishToken:
    'Il token o l’accesso non fa mai parte di un documento né di un backup delle impostazioni. Nell’app desktop è conservato nel portachiavi del sistema o, se non ce n’è uno, solo finché non chiudi l’app; la riga di comando conserva il proprio accesso in un file che solo tu puoi leggere. Nell’app web, che pubblica solo su GitHub, il token è conservato in memoria finché non chiudi o ricarichi la pagina oppure, se scegli di memorizzarlo, senza crittografia in questo browser finché non cancelli i dati del sito. “Dimentica token” o “Esci” lo rimuove in qualsiasi momento.',
  publishKept:
    'Il documento ricorda dove si trova il sito web: per Cloudflare l’account, il nome e l’indirizzo, per GitHub il repository, il branch e la cartella. Il repository contiene anche l’ID interno del documento e un elenco dei file del sito web.',
  logsHeading: 'Log del server',
  logsText:
    'Il sito è composto da pagine statiche ospitate su Cloudflare; non gestiamo server nostri e non conserviamo log degli accessi. Per fornire le pagine e bloccare gli attacchi, Cloudflare tratta i dettagli tecnici di ogni visita (come l’indirizzo IP e i dettagli del browser, e un cookie di sicurezza quando necessario) secondo {cloudflarePolicy}, non sotto il nostro controllo. Abbiamo disattivato tutte le funzioni statistiche facoltative di Cloudflare (come Web Analytics e le analisi delle prestazioni del browser) e le nostre pagine non contengono script di analisi di alcun tipo; il pannello mostra solo i totali integrati nella piattaforma, mai i singoli visitatori.',
  cloudflarePolicy: 'la propria informativa sulla privacy',
  logsOtherSites:
    'Gli altri nostri siti sotto gladoffice.com (i siti dei modelli, tmpl…; quelli dei caratteri, font…; quelli delle immagini, img…; le immagini del sito degli stili, thumb… e preview…; il repository dei pacchetti dell’app desktop, apt…) e i file del convertitore di documenti sono ospitati allo stesso modo.',
  extensionHeading: 'Estensione del browser e strumenti AI sul tuo computer',
  extensionText:
    'L’estensione per browser di GladOffice è facoltativa. Funziona solo su gladoffice.com e richiede due autorizzazioni: comunicare con un programma sul tuo computer e salvare le impostazioni dell’estensione stessa. Non raccoglie nulla e non invia nulla a internet. Si limita a trasmettere messaggi tra la pagina di GladOffice e lo strumento da riga di comando di GladOffice sul tuo computer. Uno strumento AI che esegui tu può usare quel programma per leggere e modificare i documenti aperti nella pagina. La connessione viene stabilita solo dopo che l’hai autorizzata nella pagina. La pagina segnala quando uno strumento è connesso e puoi disconnetterlo in qualsiasi momento. L’app desktop accetta le stesse connessioni, ma solo dal tuo computer. Ciò che lo strumento AI inoltra al proprio fornitore di servizi AI dipende dallo strumento e dal fornitore.',
  extensionSees:
    'Dopo che hai autorizzato uno strumento di questo tipo, legge senza chiedertelo di nuovo. Questo include due elenchi. Le schede aperte in GladOffice: il nome e il tipo di ciascuna, se ha modifiche non salvate, i formati in cui si può salvare e che cosa sta riproducendo. I file recenti: il nome, il tipo, la dimensione e la data dell’ultima modifica di ciascuno, se lo hai contrassegnato con una stella e se è aperto. Gli elenchi non contengono nulla di ciò che si trova nei file.',
  extensionOpenCheck:
    'Un programma sul tuo computer che indica un file con il percorso completo può sapere, senza chiedertelo, se quel file è aperto in GladOffice e ha modifiche non salvate. In questo modo non sovrascrive il tuo lavoro.',
  extensionLimitedUse:
    'L’uso delle informazioni da parte di GladOffice Bridge è conforme alle norme sui dati utente del Chrome Web Store, compresi i requisiti di uso limitato (Limited Use).',
  desktopHeading: 'App desktop e mobili, riga di comando',
  desktopText:
    'Le app desktop e per dispositivi mobili e lo strumento da riga di comando non raccolgono alcun dato. Nelle app, l’AI funziona come descritto sopra, ma le richieste partono dall’app invece che dal browser e le chiavi che scegli di memorizzare vengono conservate nell’archivio sicuro del sistema. Circa una volta al giorno, l’app desktop cerca una nuova versione su GitHub, dove pubblica ogni versione, e come unico dato identificativo invia il numero di versione. In Aggiornamenti e archiviazione puoi scegliere di ricevere prima un avviso o di non eseguire alcun controllo. Lo strumento da riga di comando scarica solo le immagini di cui gli dai l’indirizzo, oltre a modelli, musica, immagini e file per il riconoscimento del testo dai nostri siti quando un comando ne ha bisogno; il suo comando verify-site legge anche il sito che indichi e l’elenco delle versioni su GitHub. I suoi comandi publish e content si collegano a Cloudflare o GitHub con il tuo token di accesso quando li esegui, per pubblicare un sito web o per leggerne e salvarne gli articoli.',
  changesHeading: 'Modifiche',
  changesText: 'Quando questa pagina cambia, aggiorniamo la data in fondo.',
  questionsHeading: 'Suggerimenti e domande',
  questionsText:
    'Suggerimenti e domande sono benvenuti come segnalazioni e discussioni su GitHub ({github}) o via email a {email}.',
  updated: 'Ultimo aggiornamento: {date}',
} satisfies SiteStrings
