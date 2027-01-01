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
  designmd: {
    title: '{name} — design system',
    intro:
      'Questo è il design system del progetto. Ogni schermata, pagina e documento al suo interno segue questo file: usa solo questi token e queste regole e non inventare mai nuovi colori, caratteri, dimensioni o effetti.',
    colours: 'Token di colore',
    lightScheme: 'Tema chiaro',
    darkScheme: 'Tema scuro',
    oneScheme: 'Questo stile ha un solo tema: mantieni questi colori anche in modalità scura.',
    tokens: {
      bg: 'sfondo della pagina',
      surface: 'pannelli, schede e campi di input',
      text: 'testo del corpo e titoli',
      'text-muted': 'testo secondario',
      primary:
        'colore principale: pulsanti primari, forme di rilievo, link dove il contrasto lo consente',
      secondary: 'secondo colore, su aree più piccole',
      accent: 'terzo colore, per i tocchi più discreti',
      border: 'filetti e bordi',
      'on-primary': 'testo e icone sul colore principale',
    },
    css: 'Usali sempre come proprietà personalizzate CSS, mai come valori diretti nei componenti:',
    pass: 'Coppie di testo che rispettano AA (4.5:1); usa il testo solo in queste coppie:',
    pair: '{fg} su {bg}: {ratio}:1',
    typography: 'Tipografia',
    families: 'Usa queste famiglie per ogni testo:',
    scale:
      'Scala tipografica: rapporto {ratio} su un corpo del testo di 16 px. Usa solo queste dimensioni:',
    scaleHead: '| Livello | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Titolo 1',
      h2: 'Titolo 2',
      h3: 'Titolo 3',
      h4: 'Titolo 4',
      body: 'Corpo del testo',
      small: 'Piccolo',
      caption: 'Didascalia',
    },
    weights: 'Pesi: titoli {heading}, corpo del testo {body}, enfasi {bold}.',
    accentWeight: 'Citazioni ed elementi in evidenza: peso {accent}.',
    leading:
      'Interlinea: titoli {heading}, corpo del testo {body}, corpo del testo in cinese, giapponese e coreano {cjk}.',
    space: 'Spazi, forme e profondità',
    spacing:
      'Scala degli spazi; il passo base è {base} px. Ogni margine, spazio tra gli elementi e padding corrisponde a uno di questi passi:',
    corners: 'Angoli: piccolo {sm}, medio {md}, grande {lg}, completo {full}.',
    pillCorners:
      'Pulsanti, campi e chip sono completamente arrotondati; schede e finestre di dialogo usano l’angolo grande.',
    border: 'Bordo: {border}.',
    noBorder: 'Bordo: nessuno; separa le aree con il colore della superficie e lo spazio.',
    shadows: 'Ombre: {one} per gli elementi in rilievo, {two} per finestre di dialogo e menu.',
    noShadow: 'Ombre: nessuna; la profondità nasce solo da colore e bordi.',
    rules: 'Filetti: {name} ({detail}).',
    surface: 'Superfici: campiture piene.',
    glass:
      'Superfici: pannelli traslucidi su uno sfondo sfocato (`backdrop-filter: blur(16px)`), con il bordo a fare da riflesso.',
    texture: 'Texture: {texture}, solo sopra lo sfondo della pagina, mai sotto un testo piccolo.',
    components: 'Componenti',
    componentsIntro:
      'Costruisci ogni controllo a partire dai token qui sopra. Ogni controllo ha questi stati:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Attivo (premuto): {active}.',
      focus: 'Focus-visible: {focus}; non rimuoverlo mai.',
      disabled: 'Disabilitato: {disabled}; nessun hover.',
      selected: 'Selezionato: {selected}.',
    },
    parts: {
      primary: 'Pulsante primario',
      secondary: 'Pulsante secondario',
      ghost: 'Pulsante ghost',
      input: 'Campi e menu di selezione',
      card: 'Schede',
      nav: 'Barra di navigazione',
      chip: 'Tag e chip',
      link: 'Link',
      table: 'Tabelle',
      dialog: 'Finestre di dialogo',
      icons: 'Icone',
    },
    layout: 'Impaginazione e responsive',
    patterns: 'Usa questi schemi di pagina e alternali da una pagina all’altra:',
    grid: 'Griglia: 12 colonne con una spaziatura di {gutter} px; contenuto largo al massimo {max} px, centrato.',
    breakpoints: 'Breakpoint:',
    steps: {
      small:
        'Sotto i 640 px: una colonna; ogni titolo scende di un livello; margini laterali di {margin} px.',
      medium: 'Da 640 a 1023 px: fino a 6 colonne; la navigazione si riduce a un pulsante di menu.',
      large: 'Da 1024 a 1279 px: 12 colonne e barra di navigazione completa.',
      wide: 'Da 1280 px in su: il contenuto resta a {max} px; cresce solo lo spazio intorno.',
    },
    pictures: 'Immagini',
    photos: 'Trattamento delle foto: {photos}.',
    frames: 'Cornici: {name} ({detail}).',
    pattern:
      'Prompt per un modello di immagini; sostituisci {subject} con ciò che l’immagine mostra:',
    materials: 'Altri materiali',
    slides:
      'Diapositive: 1920 × 1080 px; titoli di {title} px (Titolo 1 × 2); corpo del testo di almeno 24 px; un’idea per diapositiva; alterna gli schemi di pagina qui sopra.',
    documents:
      'Documenti: corpo del testo di {body} pt; titoli di {h4}, {h3}, {h2} e {h1} pt; gli stessi colori e le stesse famiglie.',
    posters:
      'Poster: definisci prima la dimensione display ({display} px su 1080 px di larghezza); tutto il resto è nettamente più piccolo.',
    never: 'Mai',
    tokensOnly:
      'Non usare mai colori, caratteri, dimensioni, angoli o ombre che non siano uno dei token qui sopra.',
    failing: 'Non impostare mai testo {fg} su {bg}: {ratio}:1 non rispetta AA.',
  },
  forUserKind: (name, kind) =>
    `Progetta ${kind === 'deck' ? 'una' : 'un'} ${KIND_IT[kind]} nello stile ${name}.`,
  subject:
    'Scrivi ogni prompt per immagini secondo questo modello, sostituendo `{subject}` con una frase semplice che nomini tutti gli elementi da mostrare, per esempio: «Soggetto: una natura morta su un tavolo: una teiera rotonda di ceramica, due tazzine e un libro chiuso.» Niente testo, loghi o volti nelle immagini.',
  video: {
    intro: 'Crea un video nello stile {name}.',
    motion: 'Movimento',
    rules: 'Video',
    personalities: {
      calm: 'Calmo: senza fretta e morbido; niente rimbalza. Curva di accelerazione: ease-out.',
      smooth:
        'Fluido: gli elementi scivolano per circa 12 px fino alla loro posizione e si fermano senza oltrepassarla. Curva di accelerazione: cubic-bezier(0.22, 1, 0.36, 1), un ease-out deciso.',
      spring:
        'Elastico: gli elementi crescono dal 96 % oltrepassando appena la misura finale, poi si assestano. Curva di accelerazione: di tipo molla.',
      'stop-motion':
        'Stop motion: ogni movimento in 4 passi visibili, come ripreso fotogramma per fotogramma; ogni elemento si posa con un’inclinazione casuale fino a 1°.',
      showcase:
        'Spettacolare: un solo gesto distintivo porta l’energia; tutto il resto resta sobrio. Curva di accelerazione: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Titoli e numeri',
      text: 'Testo e pulsanti',
      picture: 'Immagini',
      other: 'Icone, grafici e forme',
    },
    entrance: '{part} entrano: {effect}, {ms} ms ({frames} fotogrammi)',
    stagger:
      'Sfasamento di {ms} ms ({frames} fotogrammi), verso l’esterno a partire da ciò che ha causato il movimento; ogni elemento parte quando il precedente è a un terzo.',
    exit: 'Uscite di {min}–{max} ms, più brevi del 40–50 % rispetto all’entrata e in accelerazione, oppure in uscita insieme alla camera; mai una dissolvenza dopo una pausa.',
    emphasis: 'Enfasi: {effect}, una sola volta, sul numero chiave o sull’invito all’azione.',
    noEmphasis: 'Enfasi data da dimensione e colore, non dal movimento.',
    transition:
      'Transizione distintiva, presa dal mezzo proprio dello stile (la carta che si piega o si strappa, l’inchiostro che si espande, una foto che si apre attraverso un oggetto al suo interno): {effect}, {ms} ms ({frames} fotogrammi), sul taglio che conta di più.',
    effects: {
      fade: 'dissolvenza',
      'fly-up': 'salita in posizione dal basso',
      'fly-left': 'scorrimento da sinistra',
      zoom: 'crescita da una dimensione appena minore',
      wipe: 'a tendina',
      typewriter: 'scrittura lettera per lettera',
      pulse: 'una pulsazione',
      grow: 'lieve crescita e assestamento',
      teeter: 'un piccolo dondolio da un lato all’altro',
      spin: 'un giro completo',
    },
    transitions: {
      fade: 'il colore di fondo si riversa fuori da un oggetto sullo schermo e si ritira lasciando spazio all’inquadratura successiva',
      dissolve: 'un raccordo su una forma o un colore che le due inquadrature hanno in comune',
      push: 'l’inquadratura successiva spinge fuori la precedente nella direzione in cui le cose si muovono già',
      wipe: 'una tendina fatta con una forma del mondo rappresentato (il bordo di una pagina, un tratto, un oggetto che attraversa il quadro)',
      zoom: 'la camera attraversa un oggetto (una finestra, una lettera, un punto) per entrare nell’inquadratura successiva',
      cover:
        'l’inquadratura successiva scivola sopra la precedente al seguito di un oggetto che attraversa il quadro',
      uncover:
        'l’inquadratura precedente scivola via come una pagina o una carta e rivela la successiva',
      split: 'il quadro si apre lungo una linea presente nell’immagine',
      morph: 'gli elementi in comune raggiungono le nuove posizioni',
      circle:
        'un’iride che si apre a partire da un oggetto sullo schermo (un sole, un punto, una lente)',
    },
    frame:
      'Formato: 16:9 (1920 × 1080) o 9:16 (1080 × 1920), 30 fps. Tieni testo e volti nell’area di sicurezza, a una distanza del 5 % da ogni bordo; in 9:16 lascia libero anche il 15 % in alto e il 20 % in basso, dove le app mettono i loro pulsanti.',
    shots:
      'Inquadrature di {min}–{max} s; ognuna dice che cosa fa il soggetto (con un verbo d’azione: «appare» non lo è). Alterna da un’inquadratura all’altra le impaginazioni indicate sopra.',
    subject:
      'Riprendi un soggetto, non una pagina: {subject}. Il soggetto agisce in ogni inquadratura (si sposta, ruota, si inclina, atterra) e guida l’occhio attraverso i tagli; in almeno metà delle inquadrature qualcosa ruota.',
    subjects: {
      photo:
        'il ritaglio di una sola cosa reale tratta dalle foto (una barca, una tazza, una bicicletta)',
      painting: 'un solo oggetto dipinto (una barca, un frutto, un uccello)',
      drawing: 'un solo oggetto disegnato a tratto, che si disegna da sé',
      print:
        'un solo motivo stampato, inciso come una matrice o un timbro (un uccello, una chiave, un sole)',
      craft:
        'un solo oggetto di carta o artigianale (un uccello di carta ritagliata, una barca piegata, un cuore cucito)',
      digital: 'un solo oggetto vettoriale piatto o pittogramma',
      'art-movement': 'un solo oggetto disegnato con le forme proprie del movimento',
      'east-asian': 'un solo oggetto dipinto a pennello (un pesce, un ramo, la luna)',
      'world-folk': 'un solo motivo popolare (un uccello, un fiore, una figura)',
      design:
        'un solo oggetto geometrico che si comporta come una cosa vera (un disco e un manico: una padella sollevata, inclinata e riappoggiata)',
      animation: 'un solo personaggio o accessorio disegnato nello stile',
      genre: 'un solo oggetto emblematico del genere',
      literature: 'un solo oggetto del mondo della storia (un libro, una lampada, una lettera)',
      profession: 'un solo strumento o prodotto del mestiere',
      'world-contemporary': 'un solo oggetto delle strade e degli schermi di quella cultura',
    },
    craft: {
      photo:
        'Lascia muovere l’obiettivo: una carrellata lenta in avanti, un passaggio accanto a qualcosa di vicino e fuori fuoco, un cambio di fuoco dal vicino al lontano. Una foto che si limita a ingrandirsi sembra una diapositiva: stacca il soggetto dallo sfondo e muovili a velocità diverse. Suono: il luogo (vento, strada, stanza), mani sulle cose, al massimo uno scatto.',
      print:
        'Costruisci l’immagine come un torchio: un inchiostro pieno alla volta, di un filo fuori registro, poi pressato; i fogli si alzano, si voltano e si impilano sotto una camera perpendicolare. Ombre morbide e bagliori fanno dell’inchiostro una luce: toglili e fai arrivare ogni colore intero. Suono: il rullo, il colpo del torchio, carta che scorre e si strappa.',
      'east-asian':
        'Fai recitare il vuoto: la camera lo percorre come una mano srotola un rotolo, e nebbia, acqua o fondo nudo uniscono due luoghi. Un ornamento da bordo a bordo non lascia dove guardare: muovi una sola cosa nella parte libera e falla posare prima dello stacco. Suono: una corda pizzicata o un colpo di legno circondato dal silenzio, acqua, carta.',
      painting:
        'Sia la pittura a fare il cambiamento: una pennellata posa una forma, una velatura si allarga, un colore si insinua sotto il vicino; la camera si accosta alla superficie, trama, rilievo o lucido. Una texture che striscia su una forma in movimento sembra un filtro: lega la grana al fondo e le pennellate al loro oggetto. Suono: setole, acqua, un panno sulla superficie.',
      drawing:
        'I segni arrivano come li fa la mano (linea, punto, sfregatura, macchia), la forma principale prima dei dettagli, la camera vicina a dove cadono. Un disegno che si traccia ovunque insieme pare fatto a macchina: guidi un solo punto. La linea di un essere vivo può tremare da un disegno all’altro; il foglio resta fermo. Suono: lo strumento sul suo supporto.',
      craft:
        'Muovi i pezzi come farebbero le dita: far scorrere, piegare, incernierare, posare, con una breve sosta quando la mano lascia; camera bassa e vicina. Un pezzo che scivola senza peso sembra incollato: tieni una lampada fissa, davanti o dietro, che risponda a ogni mossa, e lascia che la carta si sgualcisca, il filo si tenda, l’argilla si ammacchi. Suono: il materiale toccato, piegato, picchiettato.',
      digital:
        'Muovi secondo la regola che costruisce l’immagine: i pixel saltano celle intere, i caratteri cambiano sul posto, i contorni si curvano dai loro punti, i solidi girano sotto una luce fissa. Pixel o caratteri che ruotano o scalano in modo fluido rompono la griglia: ridisegnali a ogni passo e fai panoramiche a celle intere; altrove la camera può scivolare. Suono: toni brevi e netti, tasti, un ronzio basso.',
      'art-movement':
        'Metti in moto l’idea stessa del movimento artistico: piani che si incrociano, punti che si raccolgono in forma, una figura modellata che gira in una luce radente. Una tela nota sotto uno zoom lento è una diapositiva da museo: crea una scena nuova con le sue forme e falle agire una dopo l’altra. Suono: lo strumento sul supporto e uno strumento musicale o rumore dell’epoca.',
      'world-folk':
        'Fai nascere il motivo sotto gli occhi: cresce nell’ordine in cui è tessuto, ricamato, intagliato o dipinto, la camera segue un bordo e poi si allarga sull’insieme. Un motivo deformato o mescolato con quello di un’altra regione perde il senso: muovilo intero e mantieni la simmetria. Suono: telaio, ago, scalpello o pennello al lavoro, un cortile dietro.',
      design:
        'Muovi per costruzione: le parti scorrono sugli assi dell’impaginato, si bloccano, si dividono, ruotano su un perno reale; la camera corre dritta lungo un bordo o sale su una parete. Se tutto si muove, l’ordine si perde: muovine una, le altre rispondano, e chiudi l’inquadratura su un fotogramma degno di un manifesto. Suono: clic secchi, un chiavistello, legno, vetro o acciaio.',
      animation:
        'Muovi di posa in posa: un piccolo caricamento, un cambio rapido, poi una sosta in cui si muovono solo occhi, capelli o stoffa, mentre lo sfondo scorre al proprio passo. Una figura ammorbidita ovunque allo stesso modo sembra galleggiare: guidi il peso e le parti libere seguano. Senza figura, i segni saltano e cambiano di fotogramma in fotogramma. Suono: passi, stoffa, un colpo esatto a ogni contatto.',
      genre:
        'La luce crea l’atmosfera prima di ogni oggetto: spazza, luccica, tremola o si spegne, e il soggetto le risponde; la camera scopre le cose da dietro uno spigolo o lungo una traccia. Tutti gli oggetti di scena del genere insieme sono un negozio di costumi: un indizio per inquadratura, il resto fuori campo. Suono: la stanza o il tempo, poi un rumore ancora inspiegato.',
      literature:
        'Racconta con ciò che la gente lascia: una porta socchiusa, vapore su una tazza, una lampada che si spegne; la camera va da un dettaglio al suo significato, e uno stacco risponde a una domanda o la rimanda. Un’immagine che ripete le parole accanto non aggiunge nulla: mostra l’istante prima o dopo. Suono: una pagina, una penna, passi nella stanza accanto, poi silenzio.',
      profession:
        'Mostra il lavoro nel suo vero ordine: l’attrezzo fa presa, compie un gesto preciso, e il risultato resta in vista; la camera va dal banco al punto di contatto e torna. Strette di mano e icone fluttuanti vanno bene per ogni mestiere: filma l’unico gesto proprio di questo, nella luce del suo luogo di lavoro. Suono: l’attrezzo sul materiale, la stanza al lavoro.',
      'world-contemporary':
        'Muoviti come fa il luogo: un’insegna si accende a pezzi, un pannello dipinto scorre via, una saracinesca si alza, un’etichetta viene schiaffata su; la camera passa ad altezza d’occhi e si ferma su una cosa. Un mucchio di simboli nazionali è una bancarella di souvenir: scegli un oggetto quotidiano e lascia che colori e usura dicano il luogo. Suono: traffico, voci, una radio.',
    },
  },
  check: {
    strongest:
      'Riserva i tratti più marcati dello stile all’unico elemento da notare per primo; lascia semplici e leggibili il corpo del testo e i piccoli dettagli.',
    share: 'circa {pct} %',
    ratio: 'Scala tipografica: ogni dimensione è {ratio} volte quella immediatamente inferiore.',
    tiers: {
      display: 'Titoli d’impatto',
      heading: 'Titoli',
      label: 'Etichette',
      body: 'Corpo del testo',
    },
    cases: {
      upper: 'tutto maiuscolo',
      lower: 'tutto minuscolo',
      title: 'maiuscole da titolo',
      sentence: 'maiuscole come in una frase',
      'small-caps': 'maiuscoletto',
    },
    tier: '{tier}: {case}, spaziatura dei caratteri {tracking} em, interlinea {leading}',
    title: 'Prima di concludere, controlla',
    colours: 'Solo questi colori:',
    shares: 'Solo questi colori, ciascuno all’incirca nella proporzione di superficie indicata:',
    fonts: 'Solo questi caratteri tipografici e pesi: {fonts}.',
    pairs: 'Corpo del testo solo con queste coppie di colori (4.5:1):',
    large:
      'Per i titoli e il testo grande puoi usare anche queste coppie con contrasto di almeno 3:1:',
    pair: '{fg} su {bg} ({ratio}:1)',
    buttons:
      'Etichette dei pulsanti su {bg}: nessun colore raggiunge 4.5:1; il migliore è {fg} con {ratio}:1, quindi usa testo grande e in grassetto.',
    avoid: 'Niente di tutto questo',
    preview:
      'Se puoi visualizzare un’anteprima o renderizzare il risultato, esaminalo e correggi tutto ciò che non rispetta questo elenco.',
  },
  never: {
    items: {
      colour: 'Palette di colori',
      fonts: 'Abbinamenti di caratteri',
      layout: 'Impaginazioni',
      motion: 'Movimento',
      texture: 'Texture',
      ornaments: 'Ornamenti',
      charts: 'Stili dei grafici',
    },
    hues: 'Un colore principale o d’accento in queste tonalità: {hues}',
    hue: {
      red: 'rosso',
      orange: 'arancione',
      yellow: 'giallo',
      green: 'verde',
      cyan: 'ciano',
      blue: 'blu',
      purple: 'viola',
      pink: 'rosa',
    },
    flags: {
      gradient: 'Riempimenti sfumati',
      shadow: 'Ombre di qualsiasi tipo',
      'soft-shadow': 'Ombre morbide e sfocate (sono ammesse le ombre nette e spostate)',
      glow: 'Aloni luminosi',
    },
    rounded: 'Angoli arrotondati',
    radius: 'Angoli con raggio superiore al {pct} % del lato corto',
  },
}
