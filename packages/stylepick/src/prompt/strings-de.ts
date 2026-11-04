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
  forUserKind: (name, kind) =>
    `Gestalten Sie ${kind === 'deck' || kind === 'site' || kind === 'card' ? 'eine' : kind === 'social' ? 'einen' : 'ein'} ${KIND_DE[kind]} im Stil „${name}“.`,
  guide: {
    process: 'Vorgehensweise',
    processLines: [
      '1. Halten Sie vor dem Layout fest, was Sie gestalten, wer es wo nutzt, was innerhalb von drei Sekunden verständlich sein muss und welches charakteristische Gestaltungsmittel dieses Stils im Gedächtnis bleiben soll.',
      '2. Stellen Sie sich den Entwurf vor, den jeder machen würde, und gestalten Sie dann einen anderen: Lassen Sie den Stil die Komposition bestimmen, statt nur ein Standardlayout umzufärben.',
      '3. Verwenden Sie echte, konkrete Inhalte (Namen, Orte, Daten, Preise). Kein Lorem ipsum, Acme oder Jane Doe, keine erfundenen Kundenstimmen, Auszeichnungen oder Statistiken. Lassen Sie nicht mitgeteilte Fakten weg, statt sie zu erfinden; keine Leerstellen oder Vermerke wie „noch zu bestätigen“.',
      '4. Prüfen Sie den Entwurf einmal vor Ihrer Antwort. Fällt das Hauptelement auch bei unscharfer Ansicht zuerst ins Auge? Würde der Entwurf unverändert zu einem anderen Thema passen? Hat jedes Element eine Aufgabe? Wurde der Stil abgeschwächt? Korrigieren Sie alles in einem Durchgang und schließen Sie dann ab.',
    ],
    craft: 'Gestalterische Umsetzung',
    craftLines: [
      '- Typografie: nur die oben genannten Schriftarten; jede Hierarchiestufe mindestens 1.3-mal so groß wie die nächstkleinere; Überschriften auf höchstens drei Zeilen; Zeilenhöhe im Fließtext 1.4 bis 1.6 (1.6 bis 1.8 für Chinesisch, Japanisch und Koreanisch), 45 bis 75 Zeichen pro Zeile; Hervorhebung durch Schriftstärke oder Größe, niemals durch ein einzelnes umgefärbtes Wort.',
      '- Abstände: eine Skala (4, 8, 16, 24, 32, 48, 64, 96 px); eng innerhalb von Gruppen, großzügig dazwischen, über Überschriften mehr als darunter; wenige gemeinsame Ausrichtungskanten.',
      '- Farben: die oben genannten Rollen der Farbpalette einhalten. Fließtext mit mindestens 4.5:1 Kontrast zum tatsächlichen Hintergrund, großer Text mit 3:1; Text auf Bildern nur über ruhigen Bereichen oder einer halbtransparenten Kontrastfläche.',
      '- Texte: kurz und konkret, eine Überschrift, die nur zu diesem Thema passt, Schaltflächen, die ihre Aktion benennen. Keine Floskeln wie „auf ein neues Niveau heben“, „nahtlos“, „entfesseln“, „nächste Generation“ und keine Slogans nach dem Muster „Nicht X. Y.“.',
      '- Bilder: im stiltypischen Medium und mit einheitlicher Bildsprache; wenige, große Bilder, jedes mit einer Aufgabe; einzelne Objekte freigestellt; nichts Wichtiges angeschnitten. Kein Text, keine Logos, realen Marken oder realen Personen; keine aus Grundformen zusammengesetzten Bilder. Falls Sie keine Bilder erzeugen können, schreiben Sie für jedes einen Prompt nach dem obigen Muster und lassen Sie einen beschrifteten Rahmen stehen.',
      '- Vermeiden Sie die üblichen Erkennungszeichen von AI-Entwürfen, außer der Stil verlangt danach: eine Beschriftung in Großbuchstaben über jeder Überschrift, dekorative „01 —“ oder „02 / 06“, Streifen mit „A · B · C“, angehängte Pfeile auf Schaltflächen, drei identische Karten mit Symbolen nebeneinander, Karten in Karten, Verläufe von Violett zu Blau, Leuchteffekte, Emoji-Symbole.',
      '- Abwechslung: Variieren Sie die Komposition zwischen Seiten und Abschnitten, nie zweimal hintereinander dasselbe Layout; kein zentrierter Einstiegsbereich, Kartenraster oder Layout mit zwei gleich großen Hälften als Standard.',
      '- Falls Sie Bilder anhängen können, fügen Sie zwei oder drei Beispielbilder dieses Stils als Referenz für Medium, Farbe und Textur hinzu, ohne deren Motive zu übernehmen.',
    ],
    kind: {
      site: {
        title: 'Für eine Website',
        lines: [
          '- Eine funktionierende responsive Seite in HTML und CSS: von 320 px Breite bis zu großen Bildschirmen ohne horizontales Scrollen, auf dem Telefon einspaltig; Fließtext 16 bis 18 px, nichts unter 14 px; Abschnittsüberschriften am Desktop mindestens 32 px.',
          '- Der erste Bildschirm erklärt, worum es geht, und bietet eine Hauptaktion. Nicht schematisch Einstiegsbereich, drei Funktionen, Kundenstimmen und Handlungsaufruf aneinanderreihen: Jeder Abschnitt hat eine eigene Komposition und einen Zweck.',
          '- Alles, was zu einer Adresse führt, ist ein <a href>-Link, auch wenn es wie eine Schaltfläche aussieht; Links zu anderen Websites öffnen einen neuen Tab (rel="noopener noreferrer"). Jeder Link und jede Schaltfläche hat sichtbare Zustände für Mauszeiger und Tastaturfokus, die weder das Element verschieben noch dessen Text verdecken, einen Handzeiger und eine 44 px große Zielfläche.',
          '- Bei heller und dunkler Farbpalette prefers-color-scheme beachten und den Kontrast in beiden Modi prüfen.',
          '- Animationen: kurz (150 bis 500 ms, transform und opacity), Einblendungen nur einmal, keine Endlosbewegung; prefers-reduced-motion beachten; Inhalte auch ohne JavaScript sichtbar.',
          '- Trennlinien, Punkte, Blöcke und Rahmen in CSS umsetzen, nicht als SVG oder Bilder; Symbole aus einem einzigen Satz mit einheitlicher Strichstärke; semantisches HTML, Alternativtexte, Beschriftungen über Eingabefeldern.',
          '- Bei 320, 390, 768 und 1280 px prüfen.',
        ],
      },
      deck: {
        title: 'Für eine Präsentation',
        lines: [
          '- Folien im Format 16:9 (1920 × 1080). Zuerst die Gliederung: für jede Folie die Funktion, den Titel, die Kernaussage in einem Satz und das Hauptmotiv festlegen. Eine Idee pro Folie.',
          '- Titel vermitteln die Aussage („Buchungen seit Mai um 28 % gestiegen“ statt „Buchungen“), auf einer oder zwei Zeilen.',
          '- Bei 1920 px Breite: Titel 56 bis 96 px, Fließtext mindestens 28 px, nichts unter 20 px, höchstens etwa 40 Wörter pro Folie. Eine überfüllte Folie aufteilen, statt den Text zu verkleinern.',
          '- Ein Raster und ein Randsystem für alle Folien; Titel und wiederkehrende Elemente bleiben an derselben Position.',
          '- Mindestens vier Layoutfamilien auf acht Folien, nie zweimal hintereinander dasselbe Layout; auf eine dichte Folie folgt eine ruhige.',
          '- Drei oder mehr Zahlen als Diagramm mit direkter Beschriftung und hervorgehobenem Schlüsselwert darstellen; Schritte als Ablaufdiagramm; eine einzelne große Zahl kann eine ganze Folie füllen.',
          '- Jede Folie erhält Sprechernotizen: zwei bis vier Sätze dazu, was gesagt werden soll.',
          '- Mit einem echten Abschluss enden: einer Handlung, einer Kontaktmöglichkeit oder einem Termin.',
        ],
      },
      poster: {
        title: 'Für ein Plakat oder einen Flyer',
        lines: [
          '- Eine Zeichenfläche mit fester Größe liefern (zum Beispiel A3 im Hochformat oder 1080 × 1350 px), keine Seite zum Scrollen.',
          '- Ein dominantes Element, Bild oder Überschrift, und drei klare Hierarchiestufen: Überschrift, Kerndaten, Kleingedrucktes. In einer halben Sekunde bei 300 px Breite und aus einigen Metern Entfernung erfassbar.',
          '- Eine Überschrift aus wenigen Wörtern; Datum, Ort und Teilnahmeinformationen dort gruppieren, wo der Blick endet.',
          '- Eine visuelle Idee statt bloßer Dekoration: Bild und Worte bilden eine gemeinsame Komposition.',
          '- Alles Wichtige mindestens 5 % vom Rand nach innen versetzen; für den Druck 3 mm Beschnittzugabe und mindestens 8 pt für Kleingedrucktes.',
          '- Kein Text über unruhigen Bildbereichen; der Kontrast muss auch im Druck und bei Tageslicht bestehen.',
        ],
      },
      social: {
        title: 'Für einen Beitrag in sozialen Medien',
        lines: [
          '- Das Plattformformat verwenden: 1080 × 1080, 1080 × 1350 oder 1080 × 1920 für eine Story (wichtigen Text nicht in den oberen 220 oder unteren 300 px platzieren).',
          '- Der Beitrag hält den scrollenden Daumen in einer halben Sekunde an: ein Motiv, eine Aussage, eine Überschrift aus drei bis acht Wörtern mit mindestens 80 px, nichts unter 24 px.',
          '- Ein Karussell beginnt mit einem Aufhänger, zeigt eine Idee pro Folie und endet mit dem nächsten Schritt; ein visuelles System, eine andere Komposition auf jeder Folie.',
          '- Hoher Kontrast und wenige Worte; kein Kleingedrucktes und keine Links oder QR-Codes, die sich im Feed nicht nutzen lassen.',
        ],
      },
      doc: {
        title: 'Für ein Dokument',
        lines: [
          '- Seiten im Format A4 oder Letter mit 18 bis 25 mm Rand; Fließtext 10 bis 12 pt bei etwa 1.45 Zeilenhöhe, Zeilen mit 60 bis 75 Zeichen; deutlich abgestufte Überschriften, die ein Inhaltsverzeichnis bilden könnten.',
          '- Der Stil prägt Deckblatt, Überschriften, Trennlinien und Akzente; die Textseiten bleiben ruhig und lesbar und lassen sich auch in Graustufen gut drucken.',
          '- Mit einer kurzen Einleitung beginnen, die den Kern benennt; ein Zitat oder eine Schlüsselzahl groß als Blickfang einer Seite herausstellen.',
          '- Tabellen mit Kopfzeilen, ausgerichteten Zahlen samt Einheiten und ohne vertikale Trennlinien; Abbildungen mit Beschriftungen.',
          '- Überschriften bleiben beim zugehörigen Text, keine einzelne Zeile allein am Seitenanfang oder Seitenende; Seitenzahlen und laufende Kopfzeile.',
          '- In HTML Druck-CSS ergänzen (Seitengröße und Ränder über @page).',
        ],
      },
      card: {
        title: 'Für eine Karte',
        lines: [
          '- Ein festes kleines Format (Einladung mit 5 × 7 in, Grußkarte, Visitenkarte mit 85 × 55 mm), eine Vorderseite und bei Bedarf eine zurückhaltendere Rückseite.',
          '- Eine Hauptaussage; die wichtigsten Angaben (Namen, Datum, Uhrzeit, Ort, Rückmeldemöglichkeit) gruppiert und gut lesbar, nichts unter 7 pt auf Visitenkarten oder 9 pt auf anderen Karten.',
          '- Ein stiltypisches Bild oder Ornament; zentrierte Kompositionen eignen sich für Einladungen und Grußkarten.',
          '- Text mit 4 mm Abstand zur Schnittkante setzen und für den Druck 3 mm Beschnittzugabe ergänzen.',
        ],
      },
    },
  },
  subject:
    'Schreiben Sie jeden Bildprompt nach diesem Muster und ersetzen Sie `{subject}` durch einen einfachen Satz, der alle erforderlichen Elemente benennt, zum Beispiel: „Motiv: ein Stillleben auf einer Tischplatte: eine runde Teekanne aus Keramik, zwei kleine Tassen und ein geschlossenes Buch.“ Keine Texte, Logos oder Gesichter in den Bildern.',
}
