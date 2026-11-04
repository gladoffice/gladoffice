// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Italian (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_IT: Record<PageKind, string> = {
  deck: 'presentazione',
  poster: 'poster',
  site: 'sito web',
  doc: 'documento',
  social: 'post per i social media',
  card: 'biglietto',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`

export const PROMPT_IT: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Aspetto visivo',
  palette: 'Palette',
  type: 'Tipografia',
  detail: 'Linee, forme e immagini',
  composition: 'Composizione',
  pictures: 'Immagini',
  avoid: 'Da evitare',
  accentOnly: 'Solo a piccoli tocchi',
  picture: {
    lead: 'Stile {name}',
    palette: 'Palette',
    roles: {
      ground: 'sfondo',
      text: 'segni in primo piano',
      primary: 'colore principale',
      accent: 'colore d’accento',
      accent2: 'minimi tocchi di colore',
    },
    aspect: 'Rapporto d’aspetto: 3:2 (modificabile secondo le esigenze)',
    avoid: 'Da evitare',
    exclusions: {
      text: 'testo o lettere',
      logos: 'loghi',
      watermarks: 'filigrane',
      brands: 'marchi reali',
      people: 'persone reali',
    },
  },
  forKind: (name, kind) => `Crea un modello di ${KIND_IT[kind]} nello stile ${name}.`,
  forUser: (name) => `Progetta nello stile ${name}.`,
  forAi: (name) => `Stile: ${name}. Realizza il progetto in questo stile.`,
  reference:
    'Usa queste indicazioni come riferimento, senza prenderle alla lettera: mantienine lo spirito e adatta i dettagli al contenuto.',
  roles: {
    ground: 'sfondo della pagina',
    surface: 'pannelli e schede',
    text: 'testo',
    muted: 'testo secondario',
    primary: 'colore principale: titoli, forme di rilievo, pulsanti',
    accent: 'secondo colore, su aree più piccole',
    accent2: 'terzo colore, per i tocchi più discreti',
    line: 'filetti e bordi',
  },
  lightSet: 'Pagine chiare',
  darkSet: 'Pagine scure',
  voiceLabel: 'Tono dei testi',
  cjk: 'Per i testi in cinese, giapponese e coreano',
  heading: 'Titoli',
  body: 'Corpo del testo',
  accentFace: 'Citazioni ed elementi in evidenza',
  lines: 'Linee',
  shapes: 'Forme e cornici delle immagini',
  photos: 'Trattamento delle foto',
  icons: 'Icone',
  density: 'Densità',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filetto doppio',
          thickThin: 'linea spessa seguita da una sottile',
          thinThick: 'linea sottile seguita da una spessa',
          tri: 'filetto triplo',
        }[l.compound],
      l.dash &&
        { dashed: 'tratteggiato', dotted: 'punteggiato', 'dash-dot': 'tratti e punti alternati' }[
          l.dash
        ],
      `filetti da ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'immagini ritagliate in questa forma'
        : s.corners === 0
          ? 'angoli retti'
          : `angoli arrotondati con raggio pari al ${Math.round(s.corners * 100)} % del lato corto`,
      s.shadow && 'ombra morbida',
      s.glow && 'bagliore',
      s.outlined && 'schede con contorno',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Impaginazioni da alternare:',
  plan: {
    deck: (l) =>
      `Pianifica le diapositive: usa ${l[0]} per la copertina, ${l[1] ?? l[0]} per le aperture di sezione e alterna ${list(l)} per le diapositive di contenuto. Non usare mai la stessa impaginazione per due diapositive consecutive; assegna a ciascuna un punto focale chiaro.`,
    poster: (l) =>
      `Scegli un’impaginazione, ${l[0]}${l[1] ? ` oppure ${l[1]}` : ''}, e mantienila: un elemento dominante e tutti gli altri nettamente più piccoli.`,
    site: (l) =>
      `Usa ${l[0]} per la sezione d’apertura; nelle sezioni successive alterna ${list(l.slice(1).length ? l.slice(1) : l)} su una griglia comune.`,
    doc: (l) =>
      `Usa ${l[0]} per la copertina, ${l[1] ?? l[0]} per le pagine interne e ${l[2] ?? l[0]} per le pagine di approfondimento.`,
    social: (l) => `Una sola impaginazione per post, ${l[0]}; in una serie, alterna ${list(l)}.`,
    card: (l) =>
      `Usa ${l[0]} per il fronte e ${l[1] ?? l[0]} per il retro, con un trattamento più sobrio.`,
  },
  examples: {
    title: 'Esempi da studiare',
    intro:
      'Se puoi aprire collegamenti web, studia prima questi esempi: mostrano lo stile in uso. Riprendine l’aspetto visivo (colore, tipografia, linee, resa delle superfici, composizione); non copiarne mai contenuti, testi o immagini. Se non hai accesso al web, ignorali.',
    page: 'Una pagina web online in questo stile',
    picture: 'Un’immagine in questo stile',
    preview: 'Un progetto grafico in questo stile',
    colon: ': ',
  },
  fonts: {
    title: 'Caratteri tipografici',
    roles: {
      heading: 'Titoli',
      body: 'Corpo del testo',
      accent: 'Citazioni ed elementi in evidenza',
      'zh-heading': 'Titoli in cinese',
      'zh-body': 'Corpo del testo in cinese',
      'ja-heading': 'Titoli in giapponese',
      'ja-body': 'Corpo del testo in giapponese',
      'ko-heading': 'Titoli in coreano',
      'ko-body': 'Corpo del testo in coreano',
    },
    gladoffice:
      'Carica ogni carattere dal sito dei caratteri di GladOffice: inserisci la sua riga nel <head> della pagina, poi imposta la proprietà font-family in CSS.',
    google:
      'Carica i caratteri da Google Fonts: inserisci questa riga nel <head> della pagina, poi imposta la proprietà font-family di ciascuno in CSS.',
    googleMissing:
      'Questi caratteri non sono su Google Fonts: caricali dal sito dei caratteri di GladOffice, ciascuno con la propria riga nel <head>:',
    download: 'Ospita i file dei caratteri insieme alla pagina. Per ogni carattere qui sotto:',
    steps: [
      '1. Scarica tutti i suoi archivi zip ed estraili nella sua cartella accanto alla pagina; conserva il file di licenza nella cartella (ogni archivio contiene lo stesso file di licenza).',
      '2. Inserisci le sue righe nel <head> della pagina.',
      '3. Imposta la sua proprietà font-family in CSS.',
    ],
    zip: 'Archivio zip',
    folder: 'Cartella',
    fallback:
      'Se un carattere non si carica, usa la famiglia generica più vicina (serif, sans-serif, monospace o cursive, secondo il caso), mai un altro carattere indicato per nome.',
    colon: ': ',
  },
  forUserKind: (name, kind) =>
    `Progetta ${kind === 'deck' ? 'una' : 'un'} ${KIND_IT[kind]} nello stile ${name}.`,
  guide: {
    process: 'Metodo di lavoro',
    processLines: [
      '1. Prima di impaginare, annota che cosa stai creando, chi lo userà e dove, che cosa deve capire in tre secondi e il tratto distintivo di questo stile che ricorderà.',
      '2. Immagina la versione che farebbe chiunque, poi creane una diversa: lascia che lo stile determini la composizione, senza limitarti a ricolorare un’impaginazione preconfezionata.',
      '3. Usa contenuti reali e precisi (nomi, luoghi, date, prezzi). Niente lorem ipsum, Acme o Jane Doe, né testimonianze, premi o statistiche inventati. Ometti i fatti che non ti sono stati forniti anziché inventarli; non lasciare spazi vuoti o note «da confermare».',
      '4. Rivedi il risultato una volta prima di rispondere. Sfocandolo, l’elemento principale si legge ancora per primo? Potrebbe adattarsi a un altro soggetto senza modifiche? Ogni elemento ha una funzione? Lo stile è stato attenuato? Correggi tutto in un solo passaggio, poi fermati.',
    ],
    craft: 'Cura esecutiva',
    craftLines: [
      '- Tipografia: solo i caratteri indicati sopra; ogni livello deve essere almeno 1.3 volte il successivo; titoli su tre righe al massimo; interlinea del corpo da 1.4 a 1.6 (da 1.6 a 1.8 per cinese, giapponese e coreano), da 45 a 75 caratteri per riga; evidenzia con peso o dimensione, mai ricolorando una singola parola.',
      '- Spaziatura: un’unica scala (4, 8, 16, 24, 32, 48, 64, 96 px); spazi stretti all’interno dei gruppi, ampi tra un gruppo e l’altro, più spazio sopra un titolo che sotto; poche linee di allineamento comuni.',
      '- Colore: rispetta i ruoli della palette indicati sopra. Contrasto del corpo del testo di almeno 4.5:1 rispetto a ciò che si trova davvero dietro, 3:1 per il testo grande; testo su un’immagine solo in un’area uniforme o sopra un velo semitrasparente.',
      '- Testi: brevi e concreti, un titolo adatto solo a questo soggetto, pulsanti che dicono che cosa fanno. Niente formule vuote (porta a un livello superiore, senza interruzioni, sprigiona, di nuova generazione), né slogan del tipo «Non X. Y.».',
      '- Immagini: nel mezzo espressivo proprio dello stile e con un linguaggio visivo comune; poche, grandi, ciascuna con una funzione; oggetti singoli scontornati; nessun elemento importante tagliato. Niente testo, loghi, marchi o persone reali, né immagini assemblate con forme elementari. Se non puoi creare immagini, scrivi per ciascuna un prompt basato sul modello sopra e lascia una cornice con un’etichetta.',
      '- Evita i consueti segnali dell’AI, a meno che lo stile li richieda: un’etichetta tutta in maiuscolo sopra ogni titolo, «01 —» o «02 / 06» decorativi, fasce «A · B · C», frecce aggiunte ai pulsanti, tre schede identiche con icone in fila, schede dentro altre schede, sfumature dal viola al blu, bagliori, icone emoji.',
      '- Varietà: cambia composizione tra pagine e sezioni, mai la stessa impaginazione due volte di seguito; niente sezione d’apertura centrata, griglia di schede o divisione in due metà uguali come scelta automatica.',
      '- Se puoi allegare immagini, aggiungi due o tre immagini di esempio di questo stile come riferimento per mezzo espressivo, colore e resa delle superfici, senza riprenderne i soggetti.',
    ],
    kind: {
      site: {
        title: 'Per un sito web',
        lines: [
          '- Una pagina funzionante in HTML e CSS che si adatti agli schermi: da 320 px di larghezza ai grandi schermi senza scorrimento orizzontale, una sola colonna sui telefoni; corpo del testo da 16 a 18 px, nulla sotto i 14 px; titoli di sezione di almeno 32 px su computer.',
          '- La prima schermata spiega di che cosa si tratta e propone un’unica azione principale. Evita la sequenza automatica sezione d’apertura, tre funzionalità, testimonianze, invito all’azione: ogni sezione ha una composizione e una ragione proprie.',
          '- Tutto ciò che porta a un indirizzo è un collegamento <a href>, anche se ha l’aspetto di un pulsante; i collegamenti ad altri siti si aprono in una nuova scheda (rel="noopener noreferrer"). Ogni collegamento e pulsante ha stati visibili al passaggio del puntatore e alla messa a fuoco che non lo spostano né ne nascondono il testo, un cursore a mano e un’area bersaglio di 44 px.',
          '- Se la palette ha una variante chiara e una scura, segui prefers-color-scheme e verifica il contrasto in entrambe.',
          '- Animazioni: brevi (da 150 a 500 ms, transform e opacity), ingressi una sola volta, nessun movimento senza fine; rispetta prefers-reduced-motion; contenuto visibile senza JavaScript.',
          '- Filetti, punti, blocchi e cornici in CSS, non in SVG o immagini; icone di un solo set, con lo stesso spessore del tratto; HTML semantico, testi alternativi, etichette sopra i campi di immissione.',
          '- Verifica il risultato a 320, 390, 768 e 1280 px.',
        ],
      },
      deck: {
        title: 'Per una presentazione',
        lines: [
          '- Diapositive in 16:9 (1920 × 1080). Prima la scaletta: per ogni diapositiva, funzione, titolo, messaggio in una frase e immagine principale. Un’idea per diapositiva.',
          '- I titoli esprimono il messaggio («Prenotazioni in aumento del 28 % da maggio», non «Prenotazioni»), in una o due righe.',
          '- A 1920 px di larghezza: titoli da 56 a 96 px, corpo del testo di almeno 28 px, nulla sotto i 20 px, circa 40 parole per diapositiva al massimo. Dividi una diapositiva affollata anziché rimpicciolirne il testo.',
          '- Un’unica griglia e un solo sistema di margini per tutte le diapositive; titoli ed elementi ricorrenti restano nella stessa posizione.',
          '- Almeno quattro famiglie di impaginazioni in otto diapositive, mai la stessa impaginazione due volte di seguito, una diapositiva ariosa dopo una densa.',
          '- Tre o più numeri diventano un grafico con etichette direttamente sui dati e il valore chiave in evidenza; le fasi diventano un diagramma di flusso; un solo grande numero può occupare un’intera diapositiva.',
          '- Ogni diapositiva ha note per il relatore: da due a quattro frasi su che cosa dire.',
          '- Chiudi con una conclusione concreta: un’azione, un contatto o una data.',
        ],
      },
      poster: {
        title: 'Per un poster o un volantino',
        lines: [
          '- Consegna una tavola di dimensioni fisse (per esempio A3 verticale o 1080 × 1350 px), non una pagina a scorrimento.',
          '- Un elemento dominante, l’immagine o il titolo, e tre livelli chiari: titolo, informazioni essenziali, note in piccolo. Si legge in mezzo secondo a 300 px di larghezza e da qualche metro di distanza.',
          '- Un titolo di poche parole; data, luogo e modalità di partecipazione riuniti dove termina il percorso dello sguardo.',
          '- Un’idea visiva anziché una decorazione: immagine e parole formano un’unica composizione.',
          '- Tutti gli elementi importanti rientrano di almeno il 5 % rispetto ai bordi; per la stampa aggiungi 3 mm di abbondanza e mantieni le note in piccolo ad almeno 8 pt.',
          '- Niente testo sulle parti affollate di un’immagine; un contrasto che regga alla stampa e alla luce del giorno.',
        ],
      },
      social: {
        title: 'Per un post sui social media',
        lines: [
          '- Usa le dimensioni della piattaforma: 1080 × 1080, 1080 × 1350 o 1080 × 1920 per una storia (tieni i testi essenziali fuori dai 220 px superiori e dai 300 px inferiori).',
          '- Ferma lo scorrimento in mezzo secondo: un soggetto, un messaggio, un titolo da tre a otto parole di almeno 80 px, nulla sotto i 24 px.',
          '- Un carosello apre con un richiamo, presenta un’idea per diapositiva e chiude con il passo successivo; un solo sistema visivo, una composizione diversa per ogni diapositiva.',
          '- Contrasto elevato e poche parole; niente note in piccolo, né collegamenti o codici QR inutilizzabili nel flusso dei post.',
        ],
      },
      doc: {
        title: 'Per un documento',
        lines: [
          '- Pagine A4 o Letter con margini da 18 a 25 mm; corpo del testo da 10 a 12 pt con interlinea di circa 1.45, righe da 60 a 75 caratteri; livelli di titoli ben distinti, tali da formare un sommario.',
          '- Lo stile si esprime soprattutto su copertina, titoli, filetti e accenti; le pagine di testo restano sobrie e leggibili e si stampano bene anche in scala di grigi.',
          '- Apri con una breve introduzione che esponga il punto; metti in grande una citazione o una cifra chiave come punto focale di una pagina.',
          '- Tabelle con righe di intestazione, numeri allineati con le relative unità e nessun filetto verticale; figure con didascalie.',
          '- I titoli restano insieme al loro testo, nessuna riga isolata in cima o in fondo alla pagina; numeri di pagina e testatina corrente.',
          '- In HTML, aggiungi CSS per la stampa (dimensioni e margini con @page).',
        ],
      },
      card: {
        title: 'Per un biglietto',
        lines: [
          '- Un piccolo formato fisso (un invito di 5 × 7 in, un biglietto d’auguri, un biglietto da visita di 85 × 55 mm), un fronte e, se serve, un retro più sobrio.',
          '- Un messaggio principale; le informazioni essenziali (nomi, data, ora, luogo, come rispondere) raggruppate e ben leggibili, nulla sotto i 7 pt su un biglietto da visita o i 9 pt altrove.',
          '- Un’immagine o un ornamento caratteristico dello stile; le composizioni centrate si adattano a inviti e auguri.',
          '- Tieni il testo a 4 mm all’interno della linea di taglio e aggiungi 3 mm di abbondanza per la stampa.',
        ],
      },
    },
  },
  subject:
    'Scrivi ogni prompt per immagini secondo questo modello, sostituendo `{subject}` con una frase semplice che nomini tutti gli elementi da mostrare, per esempio: «Soggetto: una natura morta su un tavolo: una teiera rotonda di ceramica, due tazzine e un libro chiuso.» Niente testo, loghi o volti nelle immagini.',
}
