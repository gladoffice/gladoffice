// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Dutch (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_NL: Record<PageKind, string> = {
  deck: 'presentatie',
  poster: 'poster',
  site: 'website',
  doc: 'document',
  social: 'bericht op sociale media',
  card: 'kaart',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} en ${xs.at(-1)}`

export const PROMPT_NL: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Visuele uitstraling',
  palette: 'Kleurenpalet',
  type: 'Typografie',
  detail: 'Lijnen, vormen en afbeeldingen',
  composition: 'Compositie',
  pictures: 'Afbeeldingen',
  avoid: 'Vermijd',
  accentOnly: 'Als subtiel accent',
  picture: {
    lead: 'In de stijl {name}',
    palette: 'Kleurenpalet',
    roles: {
      ground: 'achtergrond',
      text: 'voorgrondelementen',
      primary: 'hoofdkleur',
      accent: 'accent',
      accent2: 'kleinste kleuraccenten',
    },
    aspect: 'Beeldverhouding: 3:2 (pas naar behoefte aan)',
    avoid: 'Vermijd',
    exclusions: {
      text: 'tekst of letters',
      logos: 'logo’s',
      watermarks: 'watermerken',
      brands: 'bestaande merken',
      people: 'echte personen',
    },
  },
  forKind: (name, kind) => `Maak een sjabloon voor een ${KIND_NL[kind]} in de stijl ${name}.`,
  forUser: (name) => `Ontwerp in de stijl ${name}.`,
  forAi: (name) => `Stijl: ${name}. Maak het ontwerp in deze stijl.`,
  reference:
    'Gebruik dit als referentie, niet als regelboek: behoud de geest van de stijl en stem de details af op de inhoud.',
  roles: {
    ground: 'pagina-achtergrond',
    surface: 'panelen en kaarten',
    text: 'tekst',
    muted: 'secundaire tekst',
    primary: 'hoofdkleur: koppen, belangrijke vormen, knoppen',
    accent: 'tweede kleur, op kleinere vlakken',
    accent2: 'derde kleur, voor de kleinste accenten',
    line: 'scheidingslijnen en randen',
  },
  lightSet: 'Lichte pagina’s',
  darkSet: 'Donkere pagina’s',
  voiceLabel: 'Toon van de tekst',
  cjk: 'Voor Chinese, Japanse en Koreaanse tekst',
  heading: 'Koppen',
  body: 'Lopende tekst',
  accentFace: 'Citaten en nadruk',
  lines: 'Lijnen',
  shapes: 'Vormen en afbeeldingskaders',
  photos: 'Fotobewerking',
  icons: 'Pictogrammen',
  density: 'Visuele dichtheid',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'dubbel',
          thickThin: 'dik en dun',
          thinThick: 'dun en dik',
          tri: 'driedubbel',
        }[l.compound],
      l.dash && { dashed: 'gestreept', dotted: 'gestippeld', 'dash-dot': 'streep-punt' }[l.dash],
      `lijnen van ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'afbeeldingen uitgesneden in deze vorm'
        : s.corners === 0
          ? 'rechte hoeken'
          : `afgeronde hoeken met een straal van ${Math.round(s.corners * 100)} % van de korte zijde`,
      s.shadow && 'zachte schaduw',
      s.glow && 'gloed',
      s.outlined && 'kaarten met een omlijning',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Lay-outs om af te wisselen:',
  plan: {
    deck: (l) =>
      `Plan de dia’s: gebruik ${l[0]} voor de omslag, ${l[1] ?? l[0]} voor sectieovergangen en wissel ${list(l)} af voor de inhoudsdia’s. Gebruik nooit dezelfde lay-out op twee opeenvolgende dia’s; geef elke dia één duidelijk aandachtspunt.`,
    poster: (l) =>
      `Kies één lay-out, ${l[0]}${l[1] ? ` of ${l[1]}` : ''}, en houd daaraan vast: één dominant element, alle andere duidelijk kleiner.`,
    site: (l) =>
      `Gebruik ${l[0]} voor de openingssectie; wissel in de secties eronder ${list(l.slice(1).length ? l.slice(1) : l)} af op één samenhangend raster.`,
    doc: (l) =>
      `Gebruik ${l[0]} voor de omslag, ${l[1] ?? l[0]} voor de binnenpagina’s en ${l[2] ?? l[0]} voor uitgelichte pagina’s.`,
    social: (l) => `Eén lay-out per bericht, ${l[0]}; wissel binnen een reeks ${list(l)} af.`,
    card: (l) =>
      `Gebruik ${l[0]} voor de voorkant; houd de achterkant rustiger met ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Voorbeelden om te bestuderen',
    intro:
      'Als je weblinks kunt openen, bestudeer dan eerst deze voorbeelden: ze laten zien hoe deze stijl wordt toegepast. Neem de visuele uitstraling over (kleur, typografie, lijnen, textuur, compositie); kopieer nooit de inhoud, teksten of afbeeldingen. Sla ze over als je geen webtoegang hebt.',
    page: 'Een bestaande webpagina in deze stijl',
    picture: 'Een afbeelding in deze stijl',
    preview: 'Een ontwerp in deze stijl',
    colon: ': ',
  },
  fonts: {
    title: 'Lettertypen',
    roles: {
      heading: 'Koppen',
      body: 'Lopende tekst',
      accent: 'Citaten en nadruk',
      'zh-heading': 'Chinese koppen',
      'zh-body': 'Chinese lopende tekst',
      'ja-heading': 'Japanse koppen',
      'ja-body': 'Japanse lopende tekst',
      'ko-heading': 'Koreaanse koppen',
      'ko-body': 'Koreaanse lopende tekst',
    },
    gladoffice:
      'Laad elk lettertype vanaf de lettertypensite van GladOffice: zet de bijbehorende regel in de <head> van de pagina en stel daarna font-family in via CSS.',
    google:
      'Laad de lettertypen via Google Fonts: zet deze regel in de <head> van de pagina en stel daarna voor elk lettertype font-family in via CSS.',
    googleMissing:
      'Deze lettertypen staan niet op Google Fonts. Laad ze daarom vanaf de lettertypensite van GladOffice, elk met een eigen regel in de <head>:',
    download: 'Serveer de lettertypebestanden samen met de pagina. Voor elk lettertype hieronder:',
    steps: [
      '1. Download alle zipbestanden van het lettertype en pak ze allemaal uit in de bijbehorende map naast de pagina; bewaar het licentiebestand in die map (elk zipbestand bevat hetzelfde licentiebestand).',
      '2. Zet de bijbehorende regels in de <head> van de pagina.',
      '3. Stel font-family in via CSS.',
    ],
    zip: 'Zipbestand',
    folder: 'Map',
    fallback:
      'Als een lettertype niet laadt, val dan terug op de meest passende generieke familie (serif, sans-serif, monospace of cursive), nooit op een ander lettertype met een eigen naam.',
    colon: ': ',
  },
  designmd: {
    title: '{name} — designsysteem',
    intro:
      'Dit is het designsysteem van dit project. Elk scherm, elke pagina en elk document daarin volgt dit bestand: gebruik alleen deze tokens en regels en verzin nooit nieuwe kleuren, lettertypen, groottes of effecten.',
    colours: 'Kleurtokens',
    lightScheme: 'Licht kleurenschema',
    darkScheme: 'Donker kleurenschema',
    oneScheme:
      'Deze stijl heeft maar één kleurenschema: houd deze kleuren ook in de donkere modus aan.',
    tokens: {
      bg: 'pagina-achtergrond',
      surface: 'panelen, kaarten en invoervelden',
      text: 'lopende tekst en koppen',
      'text-muted': 'secundaire tekst',
      primary: 'hoofdkleur: primaire knoppen, belangrijke vormen, links waar het contrast volstaat',
      secondary: 'tweede kleur, op kleinere vlakken',
      accent: 'derde kleur, voor de kleinste accenten',
      border: 'scheidingslijnen en randen',
      'on-primary': 'tekst en pictogrammen op de hoofdkleur',
    },
    css: 'Gebruik ze altijd als aangepaste CSS-eigenschappen, nooit als losse waarden in componenten:',
    pass: 'Tekstparen die voldoen aan AA (4.5:1); gebruik tekst alleen in deze paren:',
    pair: '{fg} op {bg}: {ratio}:1',
    typography: 'Typografie',
    families: 'Gebruik deze families voor alle tekst:',
    scale:
      'Typografische schaal: verhouding {ratio} bij een lopende tekst van 16 px. Gebruik alleen deze groottes:',
    scaleHead: '| Niveau | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Kop 1',
      h2: 'Kop 2',
      h3: 'Kop 3',
      h4: 'Kop 4',
      body: 'Lopende tekst',
      small: 'Klein',
      caption: 'Bijschrift',
    },
    weights: 'Gewichten: koppen {heading}, lopende tekst {body}, nadruk {bold}.',
    accentWeight: 'Citaten en nadruk: gewicht {accent}.',
    leading:
      'Regelhoogtes: koppen {heading}, lopende tekst {body}, Chinese, Japanse en Koreaanse lopende tekst {cjk}.',
    space: 'Ruimte, vorm en diepte',
    spacing:
      'Ruimteschaal; de basisstap is {base} px. Elke marge, tussenruimte en opvulling is een van deze stappen:',
    corners: 'Hoeken: klein {sm}, middel {md}, groot {lg}, volledig rond {full}.',
    pillCorners:
      'Knoppen, invoervelden en chips zijn volledig rond; kaarten en dialoogvensters gebruiken de grote hoek.',
    border: 'Rand: {border}.',
    noBorder: 'Rand: geen; scheid vlakken met de oppervlaktekleur en ruimte.',
    shadows: 'Schaduwen: {one} voor verhoogde onderdelen, {two} voor dialoogvensters en menu’s.',
    noShadow: 'Schaduwen: geen; diepte komt alleen van kleur en randen.',
    rules: 'Lijnen: {name} ({detail}).',
    surface: 'Oppervlakken: egale vlakken.',
    glass:
      'Oppervlakken: doorschijnende panelen over een vervaagde achtergrond (`backdrop-filter: blur(16px)`), met de rand als lichtrand.',
    texture: 'Textuur: {texture}, alleen over de pagina-achtergrond, nooit onder kleine tekst.',
    components: 'Componenten',
    componentsIntro:
      'Bouw elk bedieningselement op uit de tokens hierboven. Elk bedieningselement heeft deze statussen:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Actief (ingedrukt): {active}.',
      focus: 'Focus-visible: {focus}; verwijder dit nooit.',
      disabled: 'Uitgeschakeld: {disabled}; geen hover.',
      selected: 'Geselecteerd: {selected}.',
    },
    parts: {
      primary: 'Primaire knop',
      secondary: 'Secundaire knop',
      ghost: 'Ghostknop',
      input: 'Invoervelden en keuzelijsten',
      card: 'Kaarten',
      nav: 'Navigatiebalk',
      chip: 'Tags en chips',
      link: 'Links',
      table: 'Tabellen',
      dialog: 'Dialoogvensters',
      icons: 'Pictogrammen',
    },
    layout: 'Lay-out en responsiviteit',
    patterns: 'Gebruik deze paginapatronen en wissel ze af van pagina tot pagina:',
    grid: 'Raster: 12 kolommen met {gutter} px tussenruimte; inhoud maximaal {max} px breed, gecentreerd.',
    breakpoints: 'Breekpunten:',
    steps: {
      small: 'Onder 640 px: één kolom; elke kop gaat een niveau omlaag; zijmarges van {margin} px.',
      medium: 'Van 640 tot 1023 px: maximaal 6 kolommen; de navigatie klapt in tot een menuknop.',
      large: 'Van 1024 tot 1279 px: 12 kolommen en de volledige navigatiebalk.',
      wide: '1280 px en breder: de inhoud blijft op {max} px; alleen de ruimte eromheen groeit.',
    },
    pictures: 'Afbeeldingen',
    photos: 'Fotobewerking: {photos}.',
    frames: 'Kaders: {name} ({detail}).',
    pattern:
      'Afbeeldingsprompt voor een beeldmodel; vervang {subject} door wat de afbeelding toont:',
    materials: 'Overige materialen',
    slides:
      'Dia’s: 1920 × 1080 px; titels van {title} px (Kop 1 × 2); lopende tekst minstens 24 px; één idee per dia; wissel de paginapatronen hierboven af.',
    documents:
      'Documenten: lopende tekst {body} pt; koppen {h4}, {h3}, {h2} en {h1} pt; dezelfde kleuren en families.',
    posters:
      'Posters: bepaal eerst de displaygrootte ({display} px bij 1080 px breed); al het andere is duidelijk kleiner.',
    never: 'Nooit',
    tokensOnly:
      'Gebruik nooit een kleur, lettertype, grootte, hoek of schaduw die geen token hierboven is.',
    failing: 'Zet nooit tekst in {fg} op {bg}: {ratio}:1 voldoet niet aan AA.',
  },
  forUserKind: (name, kind) => `Ontwerp een ${KIND_NL[kind]} in de stijl ${name}.`,
  subject:
    'Schrijf elke afbeeldingsprompt volgens dit sjabloon en vervang `{subject}` door één eenvoudige zin die alle elementen noemt die in beeld moeten komen, bijvoorbeeld: “Onderwerp: een stilleven op een tafelblad: een ronde keramische theepot, twee kleine kopjes en een gesloten boek.” Geen tekst, logo’s of gezichten in afbeeldingen.',
}
