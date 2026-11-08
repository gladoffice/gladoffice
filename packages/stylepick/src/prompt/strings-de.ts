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
  subject:
    'Schreiben Sie jeden Bildprompt nach diesem Muster und ersetzen Sie `{subject}` durch einen einfachen Satz, der alle erforderlichen Elemente benennt, zum Beispiel: „Motiv: ein Stillleben auf einer Tischplatte: eine runde Teekanne aus Keramik, zwei kleine Tassen und ein geschlossenes Buch.“ Keine Texte, Logos oder Gesichter in den Bildern.',
}
