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
  forUserKind: (name, kind) => `Ontwerp een ${KIND_NL[kind]} in de stijl ${name}.`,
  guide: {
    process: 'Werkwijze',
    processLines: [
      '1. Noteer vóór je aan de lay-out begint wat je maakt, wie het waar gebruikt, wat binnen drie seconden duidelijk moet zijn en welke kenmerkende ontwerpkeuze van deze stijl mensen zullen onthouden.',
      '2. Stel je de versie voor die iedereen zou maken en maak dan een andere: laat de stijl de compositie bepalen, in plaats van alleen een standaardlay-out andere kleuren te geven.',
      '3. Gebruik echte, concrete inhoud (namen, plaatsen, datums, prijzen). Geen lorem ipsum, Acme of Jane Doe, geen verzonnen klantreacties, prijzen of statistieken. Laat een feit dat je niet hebt gekregen weg in plaats van het te verzinnen; geen lege plekken of opmerkingen als “nog te bevestigen”.',
      '4. Bekijk het geheel één keer voordat je antwoordt. Valt het belangrijkste element ook bij een vervaagd beeld als eerste op? Zou het ontwerp ongewijzigd bij een ander onderwerp passen? Heeft elk element een functie? Is de stijl afgezwakt? Verbeter alles in één ronde en stop dan.',
    ],
    craft: 'Uitwerking',
    craftLines: [
      '- Typografie: alleen de lettertypen hierboven; elk niveau minstens 1.3 keer zo groot als het volgende; hoofdkoppen op maximaal drie regels; regelhoogte van lopende tekst 1.4 tot 1.6 (1.6 tot 1.8 voor Chinees, Japans en Koreaans), 45 tot 75 tekens per regel; nadruk door lettergewicht of grootte, nooit door één woord een andere kleur te geven.',
      '- Ruimte: één schaal (4, 8, 16, 24, 32, 48, 64, 96 px); weinig ruimte binnen groepen, veel ertussen, meer boven een kop dan eronder; enkele gedeelde uitlijningsassen.',
      '- Kleur: volg de rollen van het kleurenpalet hierboven. Lopende tekst heeft een contrast van minstens 4.5:1 met de werkelijke achtergrond, grote tekst 3:1; tekst op een afbeelding alleen op een rustig gedeelte of boven een halftransparante contrastlaag.',
      '- Tekst: kort en concreet, een kop die alleen bij dit onderwerp past, knoppen die zeggen wat ze doen. Geen holle woorden (naar een hoger niveau tillen, naadloos, ontketenen, volgende generatie), geen slogans als “Niet X. Y.”.',
      '- Afbeeldingen: in het medium dat bij de stijl hoort en met één beeldtaal; weinig, groot en elk met een functie; losse objecten vrijstaand; niets belangrijks buiten het kader. Geen tekst, logo’s, bestaande merken of echte personen, geen beelden opgebouwd uit basisvormen. Kun je geen afbeeldingen maken, schrijf dan voor elke afbeelding een prompt volgens het patroon hierboven en laat een kader met een beschrijving staan.',
      '- Laat de gebruikelijke AI-clichés weg, tenzij de stijl erom vraagt: een label in hoofdletters boven elke kop, decoratieve “01 —” of “02 / 06”, stroken met “A · B · C”, pijlen die aan knoppen zijn geplakt, drie identieke pictogramkaarten op een rij, kaarten in kaarten, kleurverlopen van paars naar blauw, gloed, emoji als pictogrammen.',
      '- Variatie: wissel de compositie af tussen pagina’s en secties, nooit twee keer achter elkaar dezelfde lay-out; niet standaard een gecentreerde openingssectie, een kaartenraster of een verdeling in twee gelijke helften.',
      '- Als je afbeeldingen kunt bijvoegen, voeg dan twee of drie voorbeeldafbeeldingen van deze stijl toe als referentie voor medium, kleur en textuur, niet voor hun onderwerpen.',
    ],
    kind: {
      site: {
        title: 'Voor een website',
        lines: [
          '- Een werkende responsieve pagina in HTML en CSS: van 320 px breed tot grote schermen zonder horizontaal scrollen, één kolom op telefoons; lopende tekst 16 tot 18 px, niets kleiner dan 14 px; sectiekoppen minstens 32 px op desktops.',
          '- Het eerste scherm maakt duidelijk waar het om gaat en biedt één hoofdactie. Vermijd de automatische reeks openingssectie, drie functies, klantreacties en oproep tot actie: elke sectie heeft een eigen compositie en reden van bestaan.',
          '- Alles wat naar een adres leidt, is een <a href>-link, ook als het eruitziet als een knop; links naar andere sites openen in een nieuw tabblad (rel="noopener noreferrer"). Elke link en knop heeft zichtbare toestanden voor aanwijzen en toetsenbordfocus die het element niet verplaatsen en de tekst niet verbergen, een handcursor en een klikgebied van 44 px.',
          '- Volg bij lichte en donkere kleurensets prefers-color-scheme en controleer het contrast in beide.',
          '- Animatie: kort (150 tot 500 ms, transform en opacity), verschijnen gebeurt één keer, niets beweegt eindeloos; respecteer prefers-reduced-motion; de inhoud is zichtbaar zonder JavaScript.',
          '- Scheidingslijnen, stippen, blokken en kaders in CSS, niet in SVG of als afbeeldingen; pictogrammen uit één set, met dezelfde lijndikte; semantische HTML, alternatieve teksten, labels boven invoervelden.',
          '- Controleer het resultaat op 320, 390, 768 en 1280 px.',
        ],
      },
      deck: {
        title: 'Voor een presentatie',
        lines: [
          '- Dia’s in 16:9 (1920 × 1080). Maak eerst een opzet: voor elke dia de functie, titel, boodschap in één zin en het belangrijkste beeld. Eén idee per dia.',
          '- Titels verwoorden de boodschap (“Boekingen met 28 % gestegen sinds mei”, niet “Boekingen”), op één of twee regels.',
          '- Bij 1920 px breed: titels 56 tot 96 px, lopende tekst minstens 28 px, niets kleiner dan 20 px, maximaal ongeveer 40 woorden per dia. Splits een volle dia op in plaats van de tekst te verkleinen.',
          '- Eén raster en margesysteem voor alle dia’s; titels en terugkerende elementen blijven op dezelfde plek.',
          '- Minstens vier soorten lay-outs in acht dia’s, nooit dezelfde lay-out twee keer achter elkaar, een rustige dia na een volle.',
          '- Drie of meer getallen worden een grafiek met labels direct bij de gegevens en de belangrijkste waarde uitgelicht; stappen worden een stroomschema; één groot getal kan een hele dia vullen.',
          '- Elke dia heeft sprekersnotities: twee tot vier zinnen over wat je vertelt.',
          '- Eindig met een echte afsluiting: een actie, een contactmogelijkheid of een datum.',
        ],
      },
      poster: {
        title: 'Voor een poster of flyer',
        lines: [
          '- Lever een tekengebied met vaste afmetingen (bijvoorbeeld A3 staand of 1080 × 1350 px), geen scrollende pagina.',
          '- Eén dominant element, de afbeelding of de kop, en drie duidelijke niveaus: kop, kerninformatie, kleine tekst. Het geheel is in een halve seconde te lezen op 300 px breed en vanaf enkele meters afstand.',
          '- Een kop van enkele woorden; datum, plaats en hoe je meedoet staan bij elkaar op het eindpunt van de leesroute.',
          '- Een visueel idee in plaats van versiering: beeld en woorden vormen één compositie.',
          '- Alle belangrijke elementen minstens 5 % van de randen naar binnen; voeg voor drukwerk 3 mm afloop toe en houd kleine tekst op minstens 8 pt.',
          '- Geen tekst op drukke gedeelten van een afbeelding; contrast dat ook op papier en bij daglicht overeind blijft.',
        ],
      },
      social: {
        title: 'Voor een bericht op sociale media',
        lines: [
          '- Gebruik de afmetingen van het platform: 1080 × 1080, 1080 × 1350 of 1080 × 1920 voor een verhaal (houd belangrijke tekst buiten de bovenste 220 en onderste 300 px).',
          '- Het bericht stopt het scrollen in een halve seconde: één onderwerp, één boodschap, een kop van drie tot acht woorden op minstens 80 px, niets kleiner dan 24 px.',
          '- Een carrousel opent met een aandachtstrekker, geeft één idee per dia en eindigt met de volgende stap; één visueel systeem, op elke dia een andere compositie.',
          '- Hoog contrast en weinig woorden; geen kleine tekst en geen links of QR-codes die niemand in een berichtenoverzicht kan gebruiken.',
        ],
      },
      doc: {
        title: 'Voor een document',
        lines: [
          '- Pagina’s in A4 of Letter met marges van 18 tot 25 mm; lopende tekst 10 tot 12 pt met een regelhoogte van ongeveer 1.45, regels van 60 tot 75 tekens; duidelijk verschillende kopniveaus die een inhoudsopgave kunnen vormen.',
          '- Laat de stijl vooral spreken op de omslag, in koppen, scheidingslijnen en accenten; tekstpagina’s blijven rustig en leesbaar en zijn ook goed af te drukken in grijstinten.',
          '- Open met een korte inleiding die de kern weergeeft; licht één citaat of kerncijfer groot uit als aandachtspunt van een pagina.',
          '- Tabellen met koprijen, uitgelijnde getallen met eenheden en zonder verticale lijnen; afbeeldingen met bijschriften.',
          '- Koppen blijven bij hun tekst, geen losse regel boven- of onderaan een pagina; paginanummers en een doorlopende koptekst.',
          '- Voeg in HTML afdruk-CSS toe (formaat en marges via @page).',
        ],
      },
      card: {
        title: 'Voor een kaart',
        lines: [
          '- Een vast klein formaat (een uitnodiging van 5 × 7 in, een wenskaart, een visitekaartje van 85 × 55 mm), een voorkant en zo nodig een rustigere achterkant.',
          '- Eén hoofdboodschap; de essentiële informatie (namen, datum, tijd, plaats, hoe je reageert) staat bij elkaar en is goed leesbaar, niets kleiner dan 7 pt op een visitekaartje of 9 pt elders.',
          '- Eén afbeelding of ornament dat kenmerkend is voor de stijl; gecentreerde composities passen bij uitnodigingen en wenskaarten.',
          '- Houd tekst 4 mm binnen de snijlijn en voeg voor drukwerk 3 mm afloop toe.',
        ],
      },
    },
  },
  subject:
    'Schrijf elke afbeeldingsprompt volgens dit sjabloon en vervang `{subject}` door één eenvoudige zin die alle elementen noemt die in beeld moeten komen, bijvoorbeeld: “Onderwerp: een stilleven op een tafelblad: een ronde keramische theepot, twee kleine kopjes en een gesloten boek.” Geen tekst, logo’s of gezichten in afbeeldingen.',
}
