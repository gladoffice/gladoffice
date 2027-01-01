// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in German (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_DE: Record<PageKind, string> = {
  deck: 'Präsentation',
  poster: 'Plakat',
  site: 'Website',
  doc: 'Dokument',
  social: 'Beitrag für soziale Medien',
  card: 'Karte',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} und ${xs.at(-1)}`

export const PROMPT_DE: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Visuelle Gestaltung',
  palette: 'Farbpalette',
  type: 'Typografie',
  detail: 'Linien, Formen und Bilder',
  composition: 'Komposition',
  pictures: 'Bilder',
  avoid: 'Vermeiden',
  accentOnly: 'Sparsam als Akzent',
  picture: {
    lead: 'Stil „{name}“',
    palette: 'Farbpalette',
    roles: {
      ground: 'Hintergrund',
      text: 'Striche im Vordergrund',
      primary: 'Hauptfarbe',
      accent: 'Akzentfarbe',
      accent2: 'kleinste Farbakzente',
    },
    aspect: 'Seitenverhältnis: 3:2 (bei Bedarf anpassen)',
    avoid: 'Vermeiden',
    exclusions: {
      text: 'Text oder Schriftzüge',
      logos: 'Logos',
      watermarks: 'Wasserzeichen',
      brands: 'reale Marken',
      people: 'reale Personen',
    },
  },
  forKind: (name, kind) =>
    `Erstellen Sie eine Vorlage im Stil „${name}“ für das Format „${KIND_DE[kind]}“.`,
  forUser: (name) => `Gestalten Sie den Entwurf im Stil „${name}“.`,
  forAi: (name) => `Stil: ${name}. Setzen Sie den Entwurf in diesem Stil um.`,
  reference:
    'Nutzen Sie diese Angaben als Orientierung: Bewahren Sie den Charakter des Stils und passen Sie die Einzelheiten an den Inhalt an, statt alles als feste Vorschrift zu verstehen.',
  roles: {
    ground: 'Seitenhintergrund',
    surface: 'Flächen und Karten',
    text: 'Text',
    muted: 'nachgeordneter Text',
    primary: 'Hauptfarbe: Überschriften, zentrale Formen, Schaltflächen',
    accent: 'zweite Farbe auf kleineren Flächen',
    accent2: 'dritte Farbe für die kleinsten Akzente',
    line: 'Trennlinien und Umrandungen',
  },
  lightSet: 'Helle Seiten',
  darkSet: 'Dunkle Seiten',
  voiceLabel: 'Tonalität der Texte',
  cjk: 'Für chinesische, japanische und koreanische Texte',
  heading: 'Überschriften',
  body: 'Fließtext',
  accentFace: 'Zitate und Hervorhebungen',
  lines: 'Linien',
  shapes: 'Formen und Bildrahmen',
  photos: 'Fotobearbeitung',
  icons: 'Symbole',
  density: 'Gestaltungsdichte',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'Doppellinie',
          thickThin: 'dicke und dünne Linie',
          thinThick: 'dünne und dicke Linie',
          tri: 'Dreifachlinie',
        }[l.compound],
      l.dash &&
        { dashed: 'gestrichelt', dotted: 'gepunktet', 'dash-dot': 'Strich-Punkt-Muster' }[l.dash],
      `${l.px} px starke Linien`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'Bilder in dieser Form zugeschnitten'
        : s.corners === 0
          ? 'rechtwinklige Ecken'
          : `abgerundete Ecken mit einem Radius von ${Math.round(s.corners * 100)} % der kürzeren Seite`,
      s.shadow && 'weicher Schatten',
      s.glow && 'Leuchteffekt',
      s.outlined && 'Karten mit Umrandung',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Layouts zum Abwechseln:',
  plan: {
    deck: (l) =>
      `Planen Sie die Folien: ${l[0]} für die Titelfolie, ${l[1] ?? l[0]} für Abschnittsanfänge; wechseln Sie auf den Inhaltsfolien zwischen ${list(l)}. Verwenden Sie nie dasselbe Layout auf zwei aufeinanderfolgenden Folien; geben Sie jeder Folie einen klaren Blickfang.`,
    poster: (l) =>
      `Wählen Sie ein Layout, ${l[0]}${l[1] ? ` oder ${l[1]}` : ''}, und bleiben Sie dabei: ein dominantes Element, alles andere deutlich kleiner.`,
    site: (l) =>
      `${l[0]} für den Einstiegsbereich; in den folgenden Abschnitten wechseln sich ${list(l.slice(1).length ? l.slice(1) : l)} auf einem einheitlichen Raster ab.`,
    doc: (l) =>
      `${l[0]} für das Deckblatt; ${l[1] ?? l[0]} für die Innenseiten und ${l[2] ?? l[0]} für besonders hervorgehobene Seiten.`,
    social: (l) =>
      `Ein Layout pro Beitrag, ${l[0]}; wechseln Sie innerhalb einer Serie zwischen ${list(l)}.`,
    card: (l) =>
      `${l[0]} für die Vorderseite; ${l[1] ?? l[0]} für die zurückhaltender gestaltete Rückseite.`,
  },
  examples: {
    title: 'Beispiele zum Studieren',
    intro:
      'Falls Sie Weblinks öffnen können, sehen Sie sich zuerst diese Beispiele an: Sie zeigen den Stil im Einsatz. Orientieren Sie sich an der visuellen Gestaltung (Farben, Typografie, Linien, Textur, Komposition); kopieren Sie niemals Inhalte, Texte oder Bilder. Ohne Webzugriff überspringen Sie die Beispiele.',
    page: 'Eine erreichbare Webseite in diesem Stil',
    picture: 'Ein Bild in diesem Stil',
    preview: 'Ein Entwurf in diesem Stil',
    colon: ': ',
  },
  fonts: {
    title: 'Schriftarten',
    roles: {
      heading: 'Überschriften',
      body: 'Fließtext',
      accent: 'Zitate und Hervorhebungen',
      'zh-heading': 'Chinesische Überschriften',
      'zh-body': 'Chinesischer Fließtext',
      'ja-heading': 'Japanische Überschriften',
      'ja-body': 'Japanischer Fließtext',
      'ko-heading': 'Koreanische Überschriften',
      'ko-body': 'Koreanischer Fließtext',
    },
    gladoffice:
      'Laden Sie jede Schriftart von der GladOffice-Schriftartenseite: Fügen Sie ihre Zeile in den <head> der Seite ein und legen Sie anschließend ihre font-family in CSS fest.',
    google:
      'Laden Sie die Schriftarten von Google Fonts: Fügen Sie diese Zeile in den <head> der Seite ein und legen Sie anschließend für jede Schriftart die font-family in CSS fest.',
    googleMissing:
      'Diese Schriftarten sind nicht bei Google Fonts verfügbar. Laden Sie sie von der GladOffice-Schriftartenseite, jeweils mit einer eigenen Zeile im <head>:',
    download:
      'Stellen Sie die Schriftdateien zusammen mit der Seite bereit. Für jede Schriftart unten:',
    steps: [
      '1. Laden Sie alle zugehörigen ZIP-Archive herunter und entpacken Sie sie in den Ordner dieser Schriftart neben der Seite. Bewahren Sie dort die Lizenzdatei auf (jedes Archiv enthält dieselbe).',
      '2. Fügen Sie die zugehörigen Zeilen in den <head> der Seite ein.',
      '3. Legen Sie die font-family in CSS fest.',
    ],
    zip: 'ZIP-Archiv',
    folder: 'Ordner',
    fallback:
      'Falls eine Schriftart nicht geladen wird, verwenden Sie die am besten passende generische Schriftfamilie (serif, sans-serif, monospace oder cursive), niemals eine andere namentlich festgelegte Schriftart.',
    colon: ': ',
  },
  designmd: {
    title: '{name} — Designsystem',
    intro:
      'Dies ist das Designsystem dieses Projekts. Jeder Bildschirm, jede Seite und jedes Dokument darin folgt dieser Datei: Verwenden Sie nur diese Tokens und Regeln und erfinden Sie niemals neue Farben, Schriften, Größen oder Effekte.',
    colours: 'Farb-Tokens',
    lightScheme: 'Helles Farbschema',
    darkScheme: 'Dunkles Farbschema',
    oneScheme:
      'Dieser Stil hat nur ein Farbschema: Behalten Sie diese Farben auch im Dunkelmodus bei.',
    tokens: {
      bg: 'Seitenhintergrund',
      surface: 'Flächen, Karten und Eingabefelder',
      text: 'Fließtext und Überschriften',
      'text-muted': 'nachgeordneter Text',
      primary:
        'Hauptfarbe: primäre Schaltflächen, zentrale Formen, Links, sofern der Kontrast ausreicht',
      secondary: 'zweite Farbe auf kleineren Flächen',
      accent: 'dritte Farbe für die kleinsten Akzente',
      border: 'Trennlinien und Umrandungen',
      'on-primary': 'Text und Symbole auf der Hauptfarbe',
    },
    css: 'Verwenden Sie sie immer als benutzerdefinierte CSS-Eigenschaften, niemals als Rohwerte in Komponenten:',
    pass: 'Textpaare, die AA (4.5:1) erfüllen; setzen Sie Text nur in diesen Paaren ein:',
    pair: '{fg} auf {bg}: {ratio}:1',
    typography: 'Typografie',
    families: 'Verwenden Sie diese Schriftfamilien für jeden Text:',
    scale:
      'Schriftgrößenskala: Verhältnis {ratio} bei 16 px Fließtext. Verwenden Sie nur diese Größen:',
    scaleHead: '| Stufe | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Überschrift 1',
      h2: 'Überschrift 2',
      h3: 'Überschrift 3',
      h4: 'Überschrift 4',
      body: 'Fließtext',
      small: 'Klein',
      caption: 'Beschriftung',
    },
    weights: 'Schriftstärken: Überschriften {heading}, Fließtext {body}, Hervorhebung {bold}.',
    accentWeight: 'Zitate und Hervorhebungen: Schriftstärke {accent}.',
    leading:
      'Zeilenhöhen: Überschriften {heading}, Fließtext {body}, chinesischer, japanischer und koreanischer Fließtext {cjk}.',
    space: 'Abstände, Form und Tiefe',
    spacing:
      'Abstandsskala; die Basisstufe beträgt {base} px. Jeder Außenabstand, Zwischenraum und Innenabstand entspricht einer dieser Stufen:',
    corners: 'Ecken: klein {sm}, mittel {md}, groß {lg}, vollständig rund {full}.',
    pillCorners:
      'Schaltflächen, Eingabefelder und Chips sind vollständig abgerundet; Karten und Dialoge verwenden die große Ecke.',
    border: 'Rahmen: {border}.',
    noBorder: 'Rahmen: keiner; trennen Sie Bereiche durch die Flächenfarbe und Abstand.',
    shadows: 'Schatten: {one} für erhöhte Elemente, {two} für Dialoge und Menüs.',
    noShadow: 'Schatten: keine; Tiefe entsteht nur durch Farbe und Rahmen.',
    rules: 'Trennlinien: {name} ({detail}).',
    surface: 'Flächen: einfarbige Füllungen.',
    glass:
      'Flächen: durchscheinende Panels über einem unscharfen Hintergrund (`backdrop-filter: blur(16px)`), mit dem Rahmen als Lichtkante.',
    texture: 'Textur: {texture}, nur über dem Seitenhintergrund, nie unter kleinem Text.',
    components: 'Komponenten',
    componentsIntro:
      'Bauen Sie jedes Bedienelement aus den obigen Tokens. Jedes Bedienelement hat diese Zustände:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Aktiv (gedrückt): {active}.',
      focus: 'Focus-visible: {focus}; entfernen Sie ihn nie.',
      disabled: 'Deaktiviert: {disabled}; kein Hover.',
      selected: 'Ausgewählt: {selected}.',
    },
    parts: {
      primary: 'Primäre Schaltfläche',
      secondary: 'Sekundäre Schaltfläche',
      ghost: 'Ghost-Schaltfläche',
      input: 'Eingabefelder und Auswahllisten',
      card: 'Karten',
      nav: 'Navigationsleiste',
      chip: 'Tags und Chips',
      link: 'Links',
      table: 'Tabellen',
      dialog: 'Dialoge',
      icons: 'Symbole',
    },
    layout: 'Layout und Responsivität',
    patterns: 'Verwenden Sie diese Seitenmuster und wechseln Sie sie von Seite zu Seite ab:',
    grid: 'Raster: 12 Spalten mit {gutter} px Spaltenabstand; Inhalt höchstens {max} px breit, zentriert.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Unter 640 px: eine Spalte; jede Überschrift rückt eine Stufe herunter; seitliche Ränder von {margin} px.',
      medium:
        '640 bis 1023 px: bis zu 6 Spalten; die Navigation klappt zu einer Menüschaltfläche zusammen.',
      large: '1024 bis 1279 px: 12 Spalten und die vollständige Navigationsleiste.',
      wide: 'Ab 1280 px: Der Inhalt bleibt bei {max} px; nur der Raum drumherum wächst.',
    },
    pictures: 'Bilder',
    photos: 'Fotobearbeitung: {photos}.',
    frames: 'Rahmen: {name} ({detail}).',
    pattern: 'Bildprompt für ein Bildmodell; ersetzen Sie {subject} durch das, was das Bild zeigt:',
    materials: 'Weitere Materialien',
    slides:
      'Folien: 1920 × 1080 px; Titel {title} px (Überschrift 1 × 2); Fließtext mindestens 24 px; ein Gedanke pro Folie; wechseln Sie die obigen Seitenmuster ab.',
    documents:
      'Dokumente: Fließtext {body} pt; Überschriften {h4}, {h3}, {h2} und {h1} pt; dieselben Farben und Schriftfamilien.',
    posters:
      'Poster: Legen Sie zuerst die Display-Größe fest ({display} px bei 1080 px Breite); alles andere ist deutlich kleiner.',
    never: 'Niemals',
    tokensOnly:
      'Verwenden Sie niemals Farben, Schriften, Größen, Ecken oder Schatten, die oben nicht als Token definiert sind.',
    failing: 'Setzen Sie niemals Text in {fg} auf {bg}: {ratio}:1 erfüllt AA nicht.',
  },
  forUserKind: (name, kind) =>
    `Gestalten Sie ${kind === 'deck' || kind === 'site' || kind === 'card' ? 'eine' : kind === 'social' ? 'einen' : 'ein'} ${KIND_DE[kind]} im Stil „${name}“.`,
  subject:
    'Schreiben Sie jeden Bildprompt nach diesem Muster und ersetzen Sie `{subject}` durch einen einfachen Satz, der alle erforderlichen Elemente benennt, zum Beispiel: „Motiv: ein Stillleben auf einer Tischplatte: eine runde Teekanne aus Keramik, zwei kleine Tassen und ein geschlossenes Buch.“ Keine Texte, Logos oder Gesichter in den Bildern.',
  video: {
    intro: 'Erstellen Sie ein Video im Stil „{name}“.',
    motion: 'Bewegung',
    rules: 'Video',
    personalities: {
      calm: 'Ruhig: gelassen und weich; nichts federt. Bewegungskurve: ease-out.',
      smooth:
        'Fließend: Elemente gleiten etwa 12 px an ihren Platz und kommen ohne Überschwingen zur Ruhe. Bewegungskurve: cubic-bezier(0.22, 1, 0.36, 1), ein kräftiges ease-out.',
      spring:
        'Federnd: Elemente wachsen von 96 % an, schwingen leicht über und setzen sich dann. Bewegungskurve: eine Federbewegung.',
      'stop-motion':
        'Stop-Motion: jede Bewegung in 4 sichtbaren Schritten, wie Bild für Bild aufgenommen; jedes Element landet mit einer zufälligen Neigung von bis zu 1°.',
      showcase:
        'Glanzstück: eine Leitbewegung trägt die Energie; alles andere bleibt ruhig. Bewegungskurve: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Titel und Zahlen',
      text: 'Text und Schaltflächen',
      picture: 'Bilder',
      other: 'Symbole, Diagramme und Formen',
    },
    entrance: '{part} erscheinen: {effect}, {ms} ms ({frames} Frames)',
    stagger:
      'Versatz {ms} ms ({frames} Frames), vom Auslöser der Bewegung nach außen; jedes Element startet, wenn das vorherige zu einem Drittel fertig ist.',
    exit: 'Abgänge {min}–{max} ms, 40–50 % kürzer als das Erscheinen und beschleunigend, oder sie verlassen das Bild mit der Kamera; nie ein Ausblenden nach einer Haltephase.',
    emphasis: 'Hervorhebung: {effect}, einmalig, auf der Kernzahl oder dem Call-to-Action.',
    noEmphasis: 'Hervorhebung durch Größe und Farbe, nicht durch Bewegung.',
    transition:
      'Signatur-Übergang aus dem eigenen Medium des Stils (Papier faltet sich oder reißt, Tinte verläuft, ein Foto öffnet sich durch einen Gegenstand darin): {effect}, {ms} ms ({frames} Frames), am wichtigsten Schnitt.',
    effects: {
      fade: 'einblenden',
      'fly-up': 'von unten an den Platz steigen',
      'fly-left': 'von links hereingleiten',
      zoom: 'aus etwas kleinerer Größe anwachsen',
      wipe: 'einwischen',
      typewriter: 'Buchstabe für Buchstabe eintippen',
      pulse: 'ein Puls',
      grow: 'ein wenig wachsen und sich setzen',
      teeter: 'ein kleines Hin- und Herschaukeln',
      spin: 'eine volle Drehung',
    },
    transitions: {
      fade: 'die Hintergrundfarbe flutet aus einem Objekt im Bild und weicht dann der nächsten Einstellung',
      dissolve: 'ein Match Cut auf eine Form oder Farbe, die beide Einstellungen teilen',
      push: 'die nächste Einstellung schiebt die alte in die Richtung hinaus, in die sich die Dinge ohnehin bewegen',
      wipe: 'eine Wischblende durch eine Form aus der Bildwelt (eine Seitenkante, ein Strich, ein Objekt, das durchs Bild läuft)',
      zoom: 'die Kamera fährt durch ein Objekt (ein Fenster, einen Buchstaben, einen Punkt) in die nächste Einstellung',
      cover:
        'die nächste Einstellung schiebt sich im Gefolge eines Objekts, das durchs Bild läuft, über die alte',
      uncover:
        'die alte Einstellung gleitet wie eine Seite oder Karte weg und gibt die nächste frei',
      split: 'das Bild öffnet sich entlang einer Linie im Motiv',
      morph: 'gemeinsame Elemente wandern an ihre neuen Plätze',
      circle:
        'eine Irisblende, die sich von einem Objekt im Bild aus öffnet (eine Sonne, ein Punkt, eine Linse)',
    },
    frame:
      'Bildformat: 16:9 (1920 × 1080) oder 9:16 (1080 × 1920), 30 fps. Halten Sie Text und Gesichter im sicheren Bereich, 5 % von jedem Rand entfernt; in 9:16 lassen Sie außerdem oben 15 % und unten 20 % frei, wo Apps ihre Schaltflächen platzieren.',
    shots:
      'Einstellungen von {min}–{max} s; jede sagt, was das Motiv tut (mit einem Tätigkeitsverb: „erscheint“ ist keins). Wechseln Sie die Layouts oben von Einstellung zu Einstellung ab.',
    subject:
      'Filmen Sie ein Motiv, keine Seite: {subject}. Das Motiv agiert in jeder Einstellung (wandert, dreht sich, kippt, landet) und führt das Auge über die Schnitte hinweg; in mindestens der Hälfte der Einstellungen dreht sich etwas.',
    subjects: {
      photo:
        'ein Freisteller eines echten Gegenstands aus den Fotos (ein Boot, eine Tasse, ein Fahrrad)',
      painting: 'ein gemalter Gegenstand (ein Boot, eine Frucht, ein Vogel)',
      drawing: 'ein mit Linien gezeichneter Gegenstand, der sich selbst zeichnet',
      print:
        'ein Druckmotiv, geschnitten wie ein Druckstock oder ein Stempel (ein Vogel, ein Schlüssel, eine Sonne)',
      craft:
        'ein Papier- oder Bastelobjekt (ein Vogel aus Scherenschnitt, ein gefaltetes Boot, ein genähtes Herz)',
      digital: 'ein flaches Vektorobjekt oder Piktogramm',
      'art-movement': 'ein Gegenstand in den eigenen Formen der Kunstrichtung',
      'east-asian': 'ein mit dem Pinsel gemalter Gegenstand (ein Fisch, ein Zweig, der Mond)',
      'world-folk': 'ein Volkskunstmotiv (ein Vogel, eine Blume, eine Gestalt)',
      design:
        'ein geometrischer Gegenstand, der sich wie ein Ding verhält (eine Scheibe und ein Griff: eine Pfanne, die angehoben, gekippt und abgesetzt wird)',
      animation: 'eine im Stil gezeichnete Figur oder ein im Stil gezeichnetes Requisit',
      genre: 'ein Gegenstand, der für das Genre steht',
      literature: 'ein Gegenstand aus der Welt der Geschichte (ein Buch, eine Lampe, ein Brief)',
      profession: 'ein Werkzeug oder Erzeugnis des Berufs',
      'world-contemporary': 'ein Gegenstand von den Straßen und Bildschirmen dieser Kultur',
    },
    craft: {
      photo:
        'Das Objektiv bewegt: langsame Zufahrt, Vorbeigleiten an Unscharfem im Vordergrund, Schärfenverlagerung von nah nach fern. Ein Foto, das nur größer wird, wirkt wie ein Dia: Motiv vom Hintergrund trennen und beide verschieden schnell bewegen. Ton: der Ort selbst (Wind, Straße, Raum), Hände an Dingen, höchstens ein Auslöserklicken.',
      print:
        'Das Bild wie eine Presse aufbauen: eine flache Farbe nach der anderen, leicht aus dem Passer, dann angedrückt; Bögen heben, wenden und stapeln sich unter einer senkrecht blickenden Kamera. Weiche Schatten und Leuchten machen Farbe zu Licht: weglassen und jede Farbe als Ganzes kommen lassen. Ton: Walze, Schlag der Presse, gleitendes und reißendes Papier.',
      'east-asian':
        'Die Leere spielen lassen: Die Kamera fährt an ihr entlang, wie eine Hand eine Bildrolle entrollt; Nebel, Wasser oder blanker Grund verbinden zwei Orte. Ornament bis zum Rand lässt dem Auge keinen Weg: nur eines im Freien bewegen und vor dem Schnitt zur Ruhe kommen lassen. Ton: ein gezupfter Ton oder Holzschlag in Stille, Wasser, Papier.',
      painting:
        'Die Farbe verändert: Ein Strich legt eine Form an, eine Lasur breitet sich aus, eine Farbe kriecht unter die Nachbarfarbe; die Kamera rückt an die Oberfläche, Gewebe, Grat oder Glanz. Textur, die über eine bewegte Form kriecht, wirkt wie ein Filter: Korn am Grund, Striche am Gegenstand festhalten. Ton: Borsten, Wasser, ein Tuch auf der Fläche.',
      drawing:
        'Die Zeichen entstehen, wie die Hand sie setzt (Linie, Punkt, Wischen, Klecks), Hauptform vor Details, die Kamera nah am Ansatz. Eine Zeichnung, die überall zugleich entsteht, wirkt maschinell: eine Stelle führt. Die Linie eines Lebewesens darf von Bild zu Bild zittern; das Blatt bleibt ruhig. Ton: das Werkzeug auf seinem Grund.',
      craft:
        'Teile bewegen, wie Finger es tun: schieben, falten, klappen, absetzen, mit kurzer Ruhe beim Loslassen; Kamera tief und nah. Ein schwereloses Teil wirkt aufgeklebt: eine feste Lampe davor oder dahinter, die auf jede Bewegung antwortet; Papier knittert, Faden spannt, Ton dellt ein. Ton: das Material, berührt, gefaltet, angetippt.',
      digital:
        'Nach der Regel bewegen, die das Bild baut: Pixel springen ganze Zellen, Zeichen wechseln an Ort und Stelle, Umrisse biegen an ihren Punkten, Körper drehen unter festem Licht. Weich gedrehte oder skalierte Pixel und Zeichen brechen das Raster: jeden Schritt neu zeichnen, in ganzen Zellen schwenken; sonst darf die Kamera gleiten. Ton: kurze klare Töne, Tastenklicks, leises Brummen.',
      'art-movement':
        'Die Idee der Strömung selbst bewegen: Flächen schieben sich aneinander vorbei, Punkte sammeln sich zur Form, eine plastische Figur dreht sich im Streiflicht. Ein bekanntes Gemälde unter langsamem Zoom ist ein Museumsdia: aus seinen Formen eine neue Szene bauen und sie nacheinander handeln lassen. Ton: Werkzeug auf Grund, ein Instrument oder Geräusch der Epoche.',
      'world-folk':
        'Das Muster vor unseren Augen entstehen lassen: Es wächst in der Reihenfolge, in der es gewebt, gestickt, geschnitzt oder gemalt wird; die Kamera folgt einer Bordüre und zieht dann aufs Ganze auf. Verzerrt oder mit dem einer anderen Region gemischt verliert ein Motiv seinen Sinn: als Ganzes bewegen, Symmetrie wahren. Ton: Webstuhl, Nadel, Meißel oder Pinsel, dahinter ein Hof.',
      design:
        'Konstruktiv bewegen: Teile gleiten auf den Achsen des Layouts, rasten ein, teilen sich, drehen um einen echten Drehpunkt; die Kamera fährt gerade eine Kante entlang oder eine Wand hinauf. Bewegt sich alles, geht die Ordnung verloren: eines bewegen, die anderen antworten, die Einstellung auf einem plakatreifen Bild beenden. Ton: trockene Klicks, Riegel, Holz, Glas, Stahl.',
      animation:
        'Von Pose zu Pose: kurzes Ausholen, schneller Wechsel, dann Ruhe, in der nur Augen, Haar oder Stoff noch gehen, während der Hintergrund im eigenen Tempo zieht. Eine überall gleich geglättete Figur scheint zu schweben: Gewicht führt, lose Teile folgen. Ohne Figur springen und wechseln die Zeichen Bild für Bild. Ton: Schritte, Stoff, ein präziser Schlag je Berührung.',
      genre:
        'Erst setzt das Licht die Stimmung, dann die Dinge: Es streift, blitzt, flackert oder versagt, und das Motiv reagiert; die Kamera findet Dinge hinter einer Kante oder entlang einer Spur. Alle Genre-Requisiten zugleich sind ein Kostümverleih: je Einstellung ein Hinweis, der Rest bleibt außerhalb. Ton: Raum oder Wetter, dann ein noch unerklärtes Geräusch.',
      literature:
        'Durch das erzählen, was Menschen zurücklassen: eine angelehnte Tür, Dampf über einer Tasse, eine verlöschende Lampe; die Kamera geht vom Detail zu seiner Bedeutung, ein Schnitt beantwortet oder vertagt eine Frage. Ein Bild, das die Worte daneben wiederholt, bringt nichts: den Moment davor oder danach zeigen. Ton: eine Seite, eine Feder, Schritte nebenan, dann Stille.',
      profession:
        'Die Arbeit in wahrer Reihenfolge zeigen: Ein Werkzeug greift an, tut eine genaue Sache, das Ergebnis bleibt im Bild; die Kamera geht von der Werkbank zum Berührungspunkt und zurück. Handschläge und schwebende Icons passen zu jedem Gewerbe: die eine Geste nur dieses Berufs filmen, im Licht seines Arbeitsplatzes. Ton: Werkzeug am Material, der Raum bei der Arbeit.',
      'world-contemporary':
        'Bewegen wie der Ort: Ein Schild leuchtet Teil für Teil auf, eine bemalte Tafel rollt vorbei, ein Rollladen hebt sich, ein Etikett wird aufgeklatscht; die Kamera geht auf Augenhöhe vorbei und hält bei einer Sache. Ein Haufen Nationalsymbole ist ein Souvenirstand: einen Alltagsgegenstand wählen, Farben und Abnutzung erzählen den Ort. Ton: Verkehr, Stimmen, drinnen ein Radio.',
    },
  },
  check: {
    strongest:
      'Setzen Sie die markantesten Stilmittel bei dem einen Element ein, das zuerst auffallen soll. Fließtext und kleine Details bleiben schlicht und lesbar.',
    share: 'etwa {pct} %',
    ratio: 'Schriftgrößenskala: Jede Stufe ist {ratio}-mal so groß wie die darunter.',
    tiers: {
      display: 'Schaugröße',
      heading: 'Überschriften',
      label: 'Beschriftungen',
      body: 'Fließtext',
    },
    cases: {
      upper: 'nur Großbuchstaben',
      lower: 'nur Kleinbuchstaben',
      title: 'Titelgroßschreibung',
      sentence: 'Großschreibung wie im Satz',
      'small-caps': 'Kapitälchen',
    },
    tier: '{tier}: {case}, Zeichenabstand {tracking} em, Zeilenhöhe {leading}',
    title: 'Prüfen Sie vor dem Abschluss',
    colours: 'Nur diese Farben:',
    shares: 'Nur diese Farben, jeweils ungefähr mit dem angegebenen Flächenanteil:',
    fonts: 'Nur diese Schriftarten und Schriftstärken: {fonts}.',
    pairs: 'Fließtext nur in diesen Farbpaaren (4.5:1):',
    large:
      'Überschriften und große Schrift dürfen auch diese Farbpaare mit einem Kontrast von mindestens 3:1 verwenden:',
    pair: '{fg} auf {bg} ({ratio}:1)',
    buttons:
      'Schaltflächenbeschriftungen auf {bg}: Keine Farbe erreicht 4.5:1; den höchsten Kontrast hat {fg} mit {ratio}:1, daher die Beschriftung groß und fett setzen.',
    avoid: 'Nichts davon',
    preview:
      'Wenn Sie eine Vorschau oder ein Rendering erzeugen können, prüfen Sie das Ergebnis und korrigieren Sie alles, was gegen diese Vorgaben verstößt.',
  },
  never: {
    items: {
      colour: 'Farbpaletten',
      fonts: 'Schriftkombinationen',
      layout: 'Layouts',
      motion: 'Bewegung',
      texture: 'Texturen',
      ornaments: 'Ornamente',
      charts: 'Diagrammstile',
    },
    hues: 'Eine Haupt- oder Akzentfarbe in diesen Farbtönen: {hues}',
    hue: {
      red: 'Rot',
      orange: 'Orange',
      yellow: 'Gelb',
      green: 'Grün',
      cyan: 'Cyan',
      blue: 'Blau',
      purple: 'Violett',
      pink: 'Rosa',
    },
    flags: {
      gradient: 'Verlaufsfüllungen',
      shadow: 'Schatten jeder Art',
      'soft-shadow': 'Weiche, unscharfe Schatten (harte, versetzte Schatten sind zulässig)',
      glow: 'Leuchteffekte',
    },
    rounded: 'Abgerundete Ecken',
    radius: 'Ecken mit einem Rundungsradius von mehr als {pct} % der kürzeren Seite',
  },
}
