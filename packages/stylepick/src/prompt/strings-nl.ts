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
  video: {
    intro: 'Maak een video in de stijl {name}.',
    motion: 'Beweging',
    rules: 'Video',
    personalities: {
      calm: 'Rustig: gemoedelijk en zacht; niets stuitert. Bewegingscurve: ease-out.',
      smooth:
        'Vloeiend: elementen glijden ongeveer 12 px naar hun plek en komen zonder doorschieten tot rust. Bewegingscurve: cubic-bezier(0.22, 1, 0.36, 1), een krachtige ease-out.',
      spring:
        'Veerkrachtig: elementen groeien vanaf 96 % en schieten even licht door voordat ze tot rust komen. Bewegingscurve: een veer.',
      'stop-motion':
        'Stop-motion: elke beweging in 4 zichtbare stappen, alsof beeld voor beeld gefilmd; elk element landt met een willekeurige kanteling van maximaal 1°.',
      showcase:
        'Blikvanger: één kenmerkende beweging draagt de energie; al het andere blijft rustig. Bewegingscurve: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Titels en cijfers',
      text: 'Tekst en knoppen',
      picture: 'Afbeeldingen',
      other: 'Pictogrammen, grafieken en vormen',
    },
    entrance: '{part} komen binnen: {effect}, {ms} ms ({frames} frames)',
    stagger:
      'Gespreid met {ms} ms ({frames} frames), uitwaaierend vanaf wat de beweging veroorzaakte; elk element start zodra het vorige voor een derde klaar is.',
    exit: 'Uitgangen {min}–{max} ms, 40–50 % korter dan de entree en versnellend, of met de camera mee vertrekkend; nooit een fade na een stilstaand moment.',
    emphasis: 'Nadruk: {effect}, één keer, op het kerncijfer of de call-to-action.',
    noEmphasis: 'Nadruk door grootte en kleur, niet door beweging.',
    transition:
      'Kenmerkende overgang, uit het eigen medium van de stijl (papier dat vouwt of scheurt, inkt die uitloopt, een foto die opengaat door een voorwerp erin): {effect}, {ms} ms ({frames} frames), bij de cut die het meest telt.',
    effects: {
      fade: 'in beeld vervagen',
      'fly-up': 'van onderaf op hun plek stijgen',
      'fly-left': 'van links naar binnen schuiven',
      zoom: 'groeien vanaf een iets kleiner formaat',
      wipe: 'met een veegeffect',
      typewriter: 'letter voor letter intypen',
      pulse: 'één puls',
      grow: 'licht groeien en tot rust komen',
      teeter: 'een kleine schommelbeweging heen en weer',
      spin: 'één volledige draai',
    },
    transitions: {
      fade: 'de achtergrondkleur stroomt uit een voorwerp in beeld en trekt weg, waarna de volgende shot zichtbaar wordt',
      dissolve: 'een matchcut op een vorm of kleur die beide shots delen',
      push: 'de volgende shot duwt de oude weg in de richting waarin dingen al bewegen',
      wipe: 'een veegovergang met een vorm uit de wereld in beeld (een bladzijderand, een streek, een voorwerp dat door het beeld gaat)',
      zoom: 'de camera duwt door een voorwerp (een raam, een letter, een stip) heen de volgende shot in',
      cover:
        'de volgende shot schuift over de oude heen, achter een voorwerp aan dat door het beeld gaat',
      uncover: 'de oude shot schuift weg als een bladzijde of kaart en onthult de volgende',
      split: 'het beeld splijt open langs een lijn in het beeld',
      morph: 'gedeelde elementen reizen naar hun nieuwe plek',
      circle: 'een irisopening vanuit een voorwerp in beeld (een zon, een stip, een lens)',
    },
    frame:
      'Beeldformaat: 16:9 (1920 × 1080) of 9:16 (1080 × 1920), 30 fps. Houd tekst en gezichten in het veilige gebied, 5 % van elke rand; laat in 9:16 ook de bovenste 15 % en de onderste 20 % vrij, waar apps hun knoppen plaatsen.',
    shots:
      'Shots van {min}–{max} s; elke shot zegt wat het onderwerp doet (met een handelingswerkwoord: “verschijnt” is er geen). Wissel de lay-outs hierboven af van shot tot shot.',
    subject:
      'Film een onderwerp, geen pagina: {subject}. Het onderwerp doet in elke shot iets (reist, draait, kantelt, landt) en leidt het oog over de cuts heen; in minstens de helft van de shots draait er iets.',
    subjects: {
      photo: 'een uitsnede van één echt ding uit de foto’s (een boot, een kopje, een fiets)',
      painting: 'één geschilderd voorwerp (een boot, een stuk fruit, een vogel)',
      drawing: 'één voorwerp in lijntekening dat zichzelf tekent',
      print:
        'één gedrukt motief, gesneden als een drukblok of een stempel (een vogel, een sleutel, een zon)',
      craft:
        'één voorwerp van papier of knutselwerk (een vogel van geknipt papier, een gevouwen boot, een genaaid hart)',
      digital: 'één plat vectorvoorwerp of pictogram',
      'art-movement': 'één voorwerp getekend in de eigen vormen van de stroming',
      'east-asian': 'één met penseel geschilderd voorwerp (een vis, een tak, de maan)',
      'world-folk': 'één volksmotief (een vogel, een bloem, een figuur)',
      design:
        'één geometrisch voorwerp dat zich als een ding gedraagt (een schijf en een steel: een pan die wordt opgetild, gekanteld en neergezet)',
      animation: 'één in de stijl getekend personage of rekwisiet',
      genre: 'één kenmerkend voorwerp van het genre',
      literature: 'één voorwerp uit de wereld van het verhaal (een boek, een lamp, een brief)',
      profession: 'één stuk gereedschap of product van het vak',
      'world-contemporary': 'één voorwerp uit de straten en van de schermen van die cultuur',
    },
    craft: {
      photo:
        'Laat de lens het werk doen: langzaam inrijden, langs iets onscherps op de voorgrond glijden, de scherpte van dichtbij naar ver verleggen. Een foto die alleen groter wordt lijkt een dia: maak het onderwerp los van de achtergrond en beweeg ze met verschillende snelheid. Geluid: de plek zelf (wind, straat, kamer), handen op dingen, hooguit één sluiterklik.',
      print:
        'Bouw het beeld zoals een pers: één vlakke inkt per keer, een haar uit register, dan aangedrukt; vellen komen omhoog, keren en stapelen onder een camera recht boven het papier. Zachte schaduwen en gloed maken van inkt licht: laat ze weg en laat elke kleur in één keer verschijnen. Geluid: een rol, de klap van de pers, schuivend en scheurend papier.',
      'east-asian':
        'Laat de leegte meespelen: de camera reist erlangs zoals een hand een rol ontrolt, en nevel, water of kale ondergrond verbindt twee plekken. Ornament van rand tot rand laat het oog nergens heen: laat één ding in de open ruimte bewegen en vóór de cut tot rust komen. Geluid: één getokkelde snaar of houtklop met stilte eromheen, water, papier.',
      painting:
        'Laat de verf de verandering maken: een streek legt een vorm, een wassing vloeit uit, een kleur kruipt onder haar buur; de camera drijft dicht naar het oppervlak, weefsel, ribbel of glans. Textuur die over een bewegende vorm kruipt lijkt een filter: zet de korrel vast op de ondergrond en de streken op hun voorwerp. Geluid: penseelharen, water, een doek over het vlak.',
      drawing:
        'Laat de tekens verschijnen zoals de hand ze maakt (lijn, punt, wrijving, vlek), de hoofdvorm vóór de details, de camera dicht bij waar ze neerkomen. Een tekening die overal tegelijk ontstaat lijkt machinaal: laat één plek leiden. De lijn van een levend wezen mag van tekening tot tekening trillen; het blad blijft stil. Geluid: het gereedschap op zijn ondergrond.',
      craft:
        'Beweeg stukken zoals vingers dat doen: schuiven, vouwen, scharnieren, neerzetten, met een korte rust waar de hand loslaat; camera laag en dichtbij. Een stuk dat zonder gewicht glijdt lijkt opgeplakt: houd één vaste lamp, ervoor of erachter, die op elke beweging antwoordt, en laat papier kreuken, draad strak trekken, klei deuken. Geluid: het materiaal, aangeraakt, gevouwen, getikt.',
      digital:
        'Beweeg volgens de regel die het beeld opbouwt: pixels springen hele cellen, tekens veranderen op hun plek, contouren buigen via hun punten, lichamen draaien onder één vast licht. Pixels of tekens die vloeiend draaien of schalen breken het raster: teken ze per stap opnieuw en pan in hele cellen; elders mag de camera glijden. Geluid: korte zuivere tonen, toetsklikken, een lage brom.',
      'art-movement':
        'Zet het eigen idee van de stroming in beweging: vlakken schuiven langs elkaar, stippen vormen een gestalte, een geboetseerde figuur draait in één strijklicht. Een bekend doek onder een trage zoom is een museumdia: bouw een nieuwe scène uit zijn soort vormen en laat ze na elkaar handelen. Geluid: het gereedschap op zijn ondergrond, en één instrument of geluid uit die tijd.',
      'world-folk':
        'Laat het patroon voor onze ogen ontstaan: het groeit in de volgorde waarin het geweven, geborduurd, gesneden of geschilderd wordt, de camera volgt een rand en trekt dan terug naar het geheel. Een vervormd of met een andere streek vermengd motief verliest zijn betekenis: beweeg het heel en houd de symmetrie. Geluid: weefgetouw, naald, beitel of penseel, erachter een binnenplaats.',
      design:
        'Beweeg door constructie: delen schuiven over de assen van de lay-out, klikken vast, splitsen, draaien om een echt draaipunt; de camera gaat recht langs een rand of een muur omhoog. Als alles beweegt, gaat de orde verloren: beweeg er één, laat de rest antwoorden en eindig het shot op een beeld dat als poster kan staan. Geluid: droge klikken, een grendel, hout, glas of staal.',
      animation:
        'Beweeg van pose naar pose: een kleine aanzet, een snelle verandering, dan een rust waarin alleen ogen, haar of stof nog bewegen, terwijl de achtergrond in eigen tempo schuift. Een overal gelijk vloeiende figuur lijkt te zweven: laat het gewicht leiden en de losse delen nakomen. Zonder figuur springen en veranderen de tekens per frame. Geluid: stappen, stof, één exacte tik per contact.',
      genre:
        'Laat het licht de sfeer zetten vóór enig voorwerp: het strijkt, glinstert, flikkert of valt uit, en het onderwerp reageert; de camera vindt dingen achter een rand of langs een spoor. Alle rekwisieten van het genre tegelijk zijn een kostuumwinkel: geef elk shot één aanwijzing en laat de rest buiten beeld. Geluid: de kamer of het weer, dan een nog onverklaard geluid.',
      literature:
        'Vertel het via wat mensen achterlaten: een deur op een kier, damp boven een kop, een lamp die uitgaat; de camera gaat van een klein detail naar wat het betekent, en een cut beantwoordt een vraag of stelt haar uit. Een beeld dat de woorden ernaast herhaalt voegt niets toe: toon het moment ervoor of erna. Geluid: een bladzijde, een pen, stappen hiernaast, dan stilte.',
      profession:
        'Toon het werk in de echte volgorde: een gereedschap pakt aan, doet één precies ding, en het resultaat blijft in beeld; de camera gaat van de werkbank naar het raakpunt en terug. Handdrukken en zwevende pictogrammen passen bij elk vak: film het ene gebaar dat alleen dit vak maakt, in het licht van de eigen werkplek. Geluid: dat gereedschap op zijn materiaal, de ruimte aan het werk.',
      'world-contemporary':
        'Beweeg zoals de plek: een uithangbord licht deel voor deel op, een beschilderd paneel rolt voorbij, een rolluik gaat omhoog, een etiket wordt erop geplakt; de camera loopt op ooghoogte langs en stopt bij één ding. Een hoop nationale symbolen is een souvenirkraam: kies één alledaags voorwerp en laat kleuren en slijtage de plek vertellen. Geluid: verkeer, stemmen, binnen een radio.',
    },
  },
  check: {
    strongest:
      'Gebruik de opvallendste stijlmiddelen voor het ene element dat als eerste moet opvallen; houd lopende tekst en kleine details eenvoudig en leesbaar.',
    share: 'ongeveer {pct} %',
    ratio: 'Typografische schaal: elke grootte is {ratio} keer de grootte eronder.',
    tiers: {
      display: 'Displaytekst',
      heading: 'Koppen',
      label: 'Labels',
      body: 'Lopende tekst',
    },
    cases: {
      upper: 'alles in hoofdletters',
      lower: 'kleine letters',
      title: 'hoofdletters bij kernwoorden',
      sentence: 'hoofdletters als in een zin',
      'small-caps': 'kleinkapitalen',
    },
    tier: '{tier}: {case}, letterafstand {tracking} em, regelhoogte {leading}',
    title: 'Controleer dit vóór afronding:',
    colours: 'Alleen deze kleuren:',
    shares: 'Alleen deze kleuren en verhoudingen:',
    fonts: 'Gebruik alleen deze lettertypen en gewichten: {fonts}.',
    pairs: 'Lopende tekst alleen in deze kleurparen (4.5:1):',
    large: 'Koppen en grote tekst mogen ook deze paren gebruiken met minstens 3:1:',
    pair: '{fg} op {bg} ({ratio}:1)',
    buttons:
      'Knoplabels op {bg}: geen kleur haalt 4.5:1; {fg} komt het hoogst met {ratio}:1. Zet de labels daarom groot en vet.',
    avoid: 'Niets van het volgende',
    preview:
      'Als je je resultaat kunt bekijken of renderen, controleer het dan en herstel alles wat afwijkt van deze lijst.',
  },
  never: {
    items: {
      colour: 'Kleursets',
      fonts: 'Lettertypecombinaties',
      layout: 'Lay-outs',
      motion: 'Beweging',
      texture: 'Texturen',
      ornaments: 'Versieringen',
      charts: 'Grafiekstijlen',
    },
    hues: 'Een hoofd- of accentkleur in deze tinten: {hues}',
    hue: {
      red: 'rood',
      orange: 'oranje',
      yellow: 'geel',
      green: 'groen',
      cyan: 'cyaan',
      blue: 'blauw',
      purple: 'paars',
      pink: 'roze',
    },
    flags: {
      gradient: 'Vullingen met kleurverloop',
      shadow: 'Alle soorten schaduw',
      'soft-shadow': 'Zachte, vervaagde schaduwen (harde, verschoven schaduwen mogen wel)',
      glow: 'Gloed',
    },
    rounded: 'Afgeronde hoeken',
    radius: 'Hoeken afgerond met meer dan {pct} % van de kortste zijde',
  },
}
