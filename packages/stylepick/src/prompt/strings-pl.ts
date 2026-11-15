// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Polish (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_PL: Record<PageKind, string> = {
  deck: 'prezentacji',
  poster: 'plakatu',
  site: 'strony internetowej',
  doc: 'dokumentu',
  social: 'posta w mediach społecznościowych',
  card: 'kartki',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`

export const PROMPT_PL: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Charakter wizualny',
  palette: 'Paleta',
  type: 'Typografia',
  detail: 'Linie, kształty i obrazy',
  composition: 'Kompozycja',
  pictures: 'Obrazy',
  avoid: 'Unikaj',
  accentOnly: 'Jako subtelny akcent',
  picture: {
    lead: 'Styl {name}',
    palette: 'Paleta',
    roles: {
      ground: 'tło',
      text: 'elementy pierwszego planu',
      primary: 'kolor główny',
      accent: 'akcent',
      accent2: 'najdrobniejsze akcenty kolorystyczne',
    },
    aspect: 'Proporcje obrazu: 3:2 (zmień w razie potrzeby)',
    avoid: 'Unikaj',
    exclusions: {
      text: 'tekstu i liter',
      logos: 'logo',
      watermarks: 'znaków wodnych',
      brands: 'rzeczywistych marek',
      people: 'prawdziwych osób',
    },
  },
  forKind: (name, kind) => `Przygotuj szablon ${KIND_PL[kind]} w stylu ${name}.`,
  forUser: (name) => `Przygotuj projekt w stylu ${name}.`,
  forAi: (name) => `Styl: ${name}. Przygotuj projekt w tym stylu.`,
  reference:
    'Traktuj te wskazówki jako punkt odniesienia, a nie zbiór sztywnych reguł: zachowaj charakter stylu, a szczegóły dostosuj do treści.',
  roles: {
    ground: 'tło strony',
    surface: 'panele i karty',
    text: 'tekst',
    muted: 'tekst drugorzędny',
    primary: 'kolor główny: nagłówki, kluczowe kształty, przyciski',
    accent: 'drugi kolor, na mniejszych powierzchniach',
    accent2: 'trzeci kolor, najdrobniejsze akcenty',
    line: 'linie podziału i obramowania',
  },
  lightSet: 'Jasne strony',
  darkSet: 'Ciemne strony',
  voiceLabel: 'Ton tekstów',
  cjk: 'Dla tekstu po chińsku, japońsku i koreańsku',
  heading: 'Nagłówki',
  body: 'Tekst główny',
  accentFace: 'Cytaty i wyróżnienia',
  lines: 'Linie',
  shapes: 'Kształty i ramki obrazów',
  photos: 'Sposób opracowania zdjęć',
  icons: 'Ikony',
  density: 'Zagęszczenie elementów',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'podwójne',
          thickThin: 'gruba i cienka',
          thinThick: 'cienka i gruba',
          tri: 'potrójne',
        }[l.compound],
      l.dash &&
        { dashed: 'kreskowane', dotted: 'kropkowane', 'dash-dot': 'kreskowo-kropkowe' }[l.dash],
      `linie podziału o grubości ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'obrazy przycięte do tego kształtu'
        : s.corners === 0
          ? 'narożniki proste'
          : `narożniki zaokrąglone promieniem ${Math.round(s.corners * 100)} % krótszego boku`,
      s.shadow && 'miękki cień',
      s.glow && 'poświata',
      s.outlined && 'karty z obramowaniem',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Układy do stosowania naprzemiennie:',
  plan: {
    deck: (l) =>
      `Zaplanuj slajdy: okładka w układzie „${l[0]}”, slajdy działowe w układzie „${l[1] ?? l[0]}”, a slajdy z treścią z naprzemiennym wykorzystaniem układów: ${list(l)}. Nigdy nie stosuj tego samego układu na dwóch kolejnych slajdach; na każdym wyznacz jeden wyraźny punkt skupiający uwagę.`,
    poster: (l) =>
      `Wybierz jeden układ, „${l[0]}”${l[1] ? ` lub „${l[1]}”` : ''}, i konsekwentnie go stosuj: jeden element dominujący, wszystkie pozostałe wyraźnie mniejsze.`,
    site: (l) =>
      `Główna sekcja otwierająca w układzie „${l[0]}”; w kolejnych sekcjach stosuj naprzemiennie układy: ${list(l.slice(1).length ? l.slice(1) : l)}, na jednej spójnej siatce.`,
    doc: (l) =>
      `Okładka w układzie „${l[0]}”; strony wewnętrzne w układzie „${l[1] ?? l[0]}”, a strony z wyróżnioną treścią w układzie „${l[2] ?? l[0]}”.`,
    social: (l) =>
      `Jeden układ na post: „${l[0]}”; w obrębie serii stosuj naprzemiennie układy: ${list(l)}.`,
    card: (l) => `Przód w układzie „${l[0]}”; tył spokojniejszy, w układzie „${l[1] ?? l[0]}”.`,
  },
  examples: {
    title: 'Przykłady do przeanalizowania',
    intro:
      'Jeśli możesz otwierać linki internetowe, najpierw przeanalizuj te przykłady: pokazują ten styl w praktyce. Odtwórz charakter wizualny (kolory, typografię, linie, fakturę, kompozycję); nigdy nie kopiuj treści, tekstów ani obrazów. Bez dostępu do internetu pomiń ten krok.',
    page: 'Działająca strona internetowa w tym stylu',
    picture: 'Obraz w tym stylu',
    preview: 'Projekt w tym stylu',
    colon: ': ',
  },
  fonts: {
    title: 'Kroje pisma',
    roles: {
      heading: 'Nagłówki',
      body: 'Tekst główny',
      accent: 'Cytaty i wyróżnienia',
      'zh-heading': 'Nagłówki po chińsku',
      'zh-body': 'Tekst główny po chińsku',
      'ja-heading': 'Nagłówki po japońsku',
      'ja-body': 'Tekst główny po japońsku',
      'ko-heading': 'Nagłówki po koreańsku',
      'ko-body': 'Tekst główny po koreańsku',
    },
    gladoffice:
      'Wczytaj każdy krój pisma z serwisu z fontami GladOffice: umieść odpowiadający mu wiersz w <head> strony, a następnie ustaw jego font-family w CSS.',
    google:
      'Wczytaj kroje pisma z Google Fonts: umieść ten wiersz w <head> strony, a następnie ustaw font-family każdego kroju w CSS.',
    googleMissing:
      'Tych krojów nie ma w Google Fonts, więc wczytaj je z serwisu z fontami GladOffice, każdy za pomocą osobnego wiersza w <head>:',
    download: 'Udostępnij pliki fontów razem ze stroną. Dla każdego z poniższych krojów:',
    steps: [
      '1. Pobierz wszystkie jego archiwa zip i rozpakuj je do przeznaczonego dla niego folderu obok strony; zachowaj w nim plik licencji (każde archiwum zawiera ten sam plik).',
      '2. Umieść odpowiadające mu wiersze w <head> strony.',
      '3. Ustaw jego font-family w CSS.',
    ],
    zip: 'Archiwum zip',
    folder: 'Folder',
    fallback:
      'Jeśli krój pisma się nie wczyta, użyj najbliższej rodziny ogólnej (serif, sans-serif, monospace lub cursive, zależnie od charakteru pisma), nigdy innego kroju wskazanego z nazwy.',
    colon: ': ',
  },
  designmd: {
    title: '{name} — system projektowy',
    intro:
      'To jest system projektowy całego projektu. Każdy ekran, każda strona i każdy dokument w projekcie jest zgodny z tym plikiem: używaj wyłącznie tych tokenów i reguł i nigdy nie wymyślaj nowych kolorów, krojów pisma, rozmiarów ani efektów.',
    colours: 'Tokeny kolorów',
    lightScheme: 'Motyw jasny',
    darkScheme: 'Motyw ciemny',
    oneScheme: 'Ten styl ma tylko jeden motyw: zachowaj te kolory także w trybie ciemnym.',
    tokens: {
      bg: 'tło strony',
      surface: 'panele, karty i pola formularzy',
      text: 'tekst główny i nagłówki',
      'text-muted': 'tekst drugorzędny',
      primary:
        'kolor główny: przyciski podstawowe, kluczowe kształty, linki tam, gdzie kontrast na to pozwala',
      secondary: 'drugi kolor, na mniejszych powierzchniach',
      accent: 'trzeci kolor, najdrobniejsze akcenty',
      border: 'linie podziału i obramowania',
      'on-primary': 'tekst i ikony na kolorze głównym',
    },
    css: 'Zawsze używaj ich jako niestandardowych właściwości CSS, nigdy jako surowych wartości w komponentach:',
    pass: 'Pary tekstu spełniające AA (4.5:1); używaj tekstu tylko w tych parach:',
    pair: '{fg} na {bg}: {ratio}:1',
    typography: 'Typografia',
    families: 'Używaj tych rodzin pism dla całego tekstu:',
    scale:
      'Skala typograficzna: współczynnik {ratio} przy tekście głównym 16 px. Używaj wyłącznie tych rozmiarów:',
    scaleHead: '| Poziom | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Nagłówek 1',
      h2: 'Nagłówek 2',
      h3: 'Nagłówek 3',
      h4: 'Nagłówek 4',
      body: 'Tekst główny',
      small: 'Mały',
      caption: 'Podpis',
    },
    weights: 'Grubości: nagłówki {heading}, tekst główny {body}, wyróżnienie {bold}.',
    accentWeight: 'Cytaty i wyróżnienia: grubość {accent}.',
    leading:
      'Interlinia: nagłówki {heading}, tekst główny {body}, tekst główny po chińsku, japońsku i koreańsku {cjk}.',
    space: 'Odstępy, kształt i głębia',
    spacing:
      'Skala odstępów; krok bazowy to {base} px. Każdy margines, odstęp i dopełnienie to jeden z tych kroków:',
    corners: 'Narożniki: mały {sm}, średni {md}, duży {lg}, pełny {full}.',
    pillCorners:
      'Przyciski, pola i tagi są w pełni zaokrąglone; karty i okna dialogowe mają duży narożnik.',
    border: 'Obramowanie: {border}.',
    noBorder: 'Obramowanie: brak; oddzielaj obszary kolorem powierzchni i odstępem.',
    shadows: 'Cienie: {one} dla elementów uniesionych, {two} dla okien dialogowych i menu.',
    noShadow: 'Cienie: brak; głębia wynika wyłącznie z koloru i obramowań.',
    rules: 'Linie podziału: {name} ({detail}).',
    surface: 'Powierzchnie: płaskie wypełnienia.',
    glass:
      'Powierzchnie: półprzezroczyste panele na rozmytym tle (`backdrop-filter: blur(16px)`), z obramowaniem jako podświetleniem.',
    texture: 'Tekstura: {texture}, tylko na tle strony, nigdy pod małym tekstem.',
    components: 'Komponenty',
    componentsIntro:
      'Zbuduj każdy element sterujący z powyższych tokenów. Każdy element ma te stany:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Aktywny (wciśnięty): {active}.',
      focus: 'Focus-visible: {focus}; nigdy tego nie usuwaj.',
      disabled: 'Wyłączony: {disabled}; bez hovera.',
      selected: 'Zaznaczony: {selected}.',
    },
    parts: {
      primary: 'Przycisk podstawowy',
      secondary: 'Przycisk drugorzędny',
      ghost: 'Przycisk ghost',
      input: 'Pola i listy wyboru',
      card: 'Karty',
      nav: 'Pasek nawigacji',
      chip: 'Tagi i chipy',
      link: 'Linki',
      table: 'Tabele',
      dialog: 'Okna dialogowe',
      icons: 'Ikony',
    },
    layout: 'Układ i responsywność',
    patterns: 'Używaj tych wzorców stron i zmieniaj je ze strony na stronę:',
    grid: 'Siatka: 12 kolumn z odstępem {gutter} px; treść o szerokości najwyżej {max} px, wyśrodkowana.',
    breakpoints: 'Punkty graniczne:',
    steps: {
      small:
        'Poniżej 640 px: jedna kolumna; każdy nagłówek schodzi o jeden poziom niżej; marginesy boczne {margin} px.',
      medium: 'Od 640 do 1023 px: do 6 kolumn; nawigacja zwija się do przycisku menu.',
      large: 'Od 1024 do 1279 px: 12 kolumn i pełny pasek nawigacji.',
      wide: '1280 px i więcej: treść pozostaje przy {max} px; rośnie tylko przestrzeń wokół niej.',
    },
    pictures: 'Obrazy',
    photos: 'Sposób opracowania zdjęć: {photos}.',
    frames: 'Ramki: {name} ({detail}).',
    pattern: 'Polecenie dla modelu obrazów; zastąp {subject} tym, co pokazuje obraz:',
    materials: 'Pozostałe materiały',
    slides:
      'Slajdy: 1920 × 1080 px; tytuły {title} px (Nagłówek 1 × 2); tekst główny co najmniej 24 px; jedna myśl na slajd; zmieniaj powyższe wzorce stron.',
    documents:
      'Dokumenty: tekst główny {body} pt; nagłówki {h4}, {h3}, {h2} i {h1} pt; te same kolory i rodziny pism.',
    posters:
      'Plakaty: najpierw ustal rozmiar Display ({display} px przy szerokości 1080 px); wszystko inne jest wyraźnie mniejsze.',
    never: 'Nigdy',
    tokensOnly:
      'Nigdy nie używaj koloru, kroju pisma, rozmiaru, narożnika ani cienia, który nie jest jednym z powyższych tokenów.',
    failing: 'Nigdy nie ustawiaj tekstu w kolorze {fg} na {bg}: {ratio}:1 nie spełnia AA.',
  },
  forUserKind: (name, kind) => `Przygotuj projekt ${KIND_PL[kind]} w stylu ${name}.`,
  subject:
    'Napisz każde polecenie wygenerowania obrazu według tego wzorca, zastępując `{subject}` jednym prostym zdaniem, które wymienia wszystkie elementy mające się pojawić, na przykład: „Temat: martwa natura na blacie stołu: okrągły ceramiczny czajniczek, dwie małe filiżanki i zamknięta książka”. Bez tekstu, logo i twarzy na obrazach.',
  video: {
    intro: 'Przygotuj film w stylu {name}.',
    motion: 'Ruch',
    rules: 'Film',
    personalities: {
      calm: 'Spokojny: niespieszny i łagodny; nic się nie odbija. Krzywa ruchu: ease-out.',
      smooth:
        'Płynny: elementy suną na swoje miejsce z odległości około 12 px i zatrzymują się bez przeskoku. Krzywa ruchu: cubic-bezier(0.22, 1, 0.36, 1), mocne ease-out.',
      spring:
        'Sprężysty: elementy rosną od 96 % z lekkim przekroczeniem docelowego rozmiaru, po czym się ustalają. Krzywa ruchu: sprężyna.',
      'stop-motion':
        'Animacja poklatkowa: każdy ruch w 4 widocznych krokach, jakby został nagrany klatka po klatce; każdy element ląduje z losowym przechyłem do 1°.',
      showcase:
        'Efektowny: jeden charakterystyczny ruch niesie całą energię; wszystko inne pozostaje spokojne. Krzywa ruchu: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Tytuły i liczby',
      text: 'Tekst i przyciski',
      picture: 'Obrazy',
      other: 'Ikony, wykresy i kształty',
    },
    entrance: '{part} wchodzą: {effect}, {ms} ms (klatek: {frames})',
    stagger:
      'Przesunięcie {ms} ms (klatek: {frames}), na zewnątrz od tego, co wywołało ruch; każdy element startuje, gdy poprzedni jest w jednej trzeciej gotowy.',
    exit: 'Wyjścia {min}–{max} ms, o 40–50 % krótsze niż wejście i przyspieszające, albo odjeżdżające razem z kamerą; nigdy zanikanie po chwili bezruchu.',
    emphasis: 'Wyróżnienie: {effect}, jednorazowo, na kluczowej liczbie lub wezwaniu do działania.',
    noEmphasis: 'Wyróżnienie przez rozmiar i kolor, a nie przez ruch.',
    transition:
      'Przejście firmowe, zaczerpnięte z własnego medium stylu (papier zgina się lub rwie, tusz się rozlewa, zdjęcie otwiera się przez znajdujący się w nim obiekt): {effect}, {ms} ms (klatek: {frames}), przy cięciu, które liczy się najbardziej.',
    effects: {
      fade: 'wyłanianie się',
      'fly-up': 'wjazd z dołu na miejsce',
      'fly-left': 'wsunięcie się z lewej strony',
      zoom: 'narastanie od nieco mniejszego rozmiaru',
      wipe: 'odsłanianie',
      typewriter: 'pisanie litera po literze',
      pulse: 'jeden puls',
      grow: 'lekki wzrost i ustalenie się',
      teeter: 'małe kołysanie na boki',
      spin: 'jeden pełny obrót',
    },
    transitions: {
      fade: 'kolor tła wylewa się z obiektu na ekranie i ustępuje miejsca następnemu ujęciu',
      dissolve: 'cięcie na dopasowanie kształtu lub koloru wspólnego dla obu ujęć',
      push: 'następne ujęcie wypycha poprzednie w kierunku, w którym już poruszają się rzeczy',
      wipe: 'wycieranie za pomocą kształtu ze świata obrazu (krawędzi kartki, pociągnięcia pędzla, obiektu przecinającego kadr)',
      zoom: 'kamera przechodzi przez obiekt (okno, literę, kropkę) do następnego ujęcia',
      cover: 'następne ujęcie wsuwa się na poprzednie za obiektem przecinającym kadr',
      uncover: 'poprzednie ujęcie odsuwa się jak kartka lub karta, odsłaniając następne',
      split: 'kadr rozchyla się wzdłuż linii na obrazie',
      morph: 'wspólne elementy przechodzą na nowe miejsca',
      circle: 'przesłona irysowa otwierająca się od obiektu na ekranie (słońca, kropki, soczewki)',
    },
    frame:
      'Kadr: 16:9 (1920 × 1080) lub 9:16 (1080 × 1920), 30 fps. Trzymaj tekst i twarze w bezpiecznym obszarze, 5 % od każdej krawędzi; w formacie 9:16 zostaw też wolne górne 15 % i dolne 20 %, gdzie aplikacje umieszczają swoje przyciski.',
    shots:
      'Ujęcia po {min}–{max} s; każde mówi, co robi główny motyw (czasownikiem czynności: „pojawia się” nim nie jest). Zmieniaj powyższe układy z ujęcia na ujęcie.',
    subject:
      'Filmuj główny motyw, a nie stronę: {subject}. Motyw robi coś w każdym ujęciu (wędruje, obraca się, przechyla się, ląduje) i prowadzi oko przez cięcia; w co najmniej połowie ujęć coś się obraca.',
    subjects: {
      photo: 'wycinek jednego prawdziwego przedmiotu ze zdjęć (łódź, filiżanka, rower)',
      painting: 'jeden namalowany przedmiot (łódź, owoc, ptak)',
      drawing: 'jeden przedmiot narysowany linią, który sam się rysuje',
      print: 'jeden drukowany motyw, wycięty jak matryca albo pieczątka (ptak, klucz, słońce)',
      craft:
        'jeden przedmiot z papieru lub rękodzieła (ptak z wycinanki, złożona łódka, uszyte serce)',
      digital: 'jeden płaski obiekt wektorowy lub piktogram',
      'art-movement': 'jeden przedmiot narysowany w formach właściwych dla danego nurtu',
      'east-asian': 'jeden przedmiot namalowany pędzlem (ryba, gałąź, księżyc)',
      'world-folk': 'jeden motyw ludowy (ptak, kwiat, postać)',
      design:
        'jeden geometryczny przedmiot, który zachowuje się jak rzecz (krążek i uchwyt: patelnia podniesiona, przechylona i odstawiona)',
      animation: 'jedna postać lub jeden rekwizyt narysowane w tym stylu',
      genre: 'jeden emblematyczny przedmiot danego gatunku',
      literature: 'jeden przedmiot ze świata opowieści (książka, lampa, list)',
      profession: 'jedno narzędzie lub jeden produkt danego zawodu',
      'world-contemporary': 'jeden przedmiot z ulic i ekranów tej kultury',
    },
    phrase:
      'Naraz jedna fraza o długości 1–5 słów, w jednym rozmiarze; przed planszą końcową żadnego tytułu z podtytułem, a plansza końcowa wciąż się porusza (motyw dryfuje o 1–2 % albo obraca się o 1–3°).',
    cuts: 'Każde cięcie ma przyczynę na ekranie (obiekt muska obiektyw, rośnie poza kadr albo jest przebijany na wylot); 3–5 rodzajów przejść, co najwyżej jedna trzecia z nich to zwykłe cięcia, bez przenikania.',
    density:
      'Jeden główny ruch na ujęcie, co najwyżej jedna trzecia elementów rusza się naraz; nic nie stoi w bezruchu dłużej niż 1.5 s oprócz ostatniej klatki; tytuł, który już wylądował, pozostaje nieruchomy.',
    read: 'Gdy linijka wyląduje, trzymaj ją 0.5 s plus 0.3 s na słowo; w chińskim, japońskim lub koreańskim 1.5 s plus 1 s na każde 4.5 znaku.',
    photos:
      'Zdjęcia: miejsce, do którego się wchodzi, a nie slajd do przybliżania: zbliżaj się do detalu, który nazywają słowa, ślizgaj się, by odsłaniać, albo przechodź przez okno w nim. Powolny zoom (Ken Burns) to faktura, nigdy pomysł na ujęcie, i nie przekracza około 1.15×. Tytuł może leżeć za głównym motywem, pod jego wycinką, która względem zdjęcia przesuwa się najwyżej o 3–4 px.',
    realism:
      'Realizm: jedna korekcja kolorów i jedno ziarno na cały film; żadnego ostrego kształtu wektorowego na miękkim zdjęciu; ciężkie rzeczy poruszają się wolno; szybki ruch wymaga rozmycia ruchu.',
    captions:
      'Napisy: na dole pośrodku, w bezpiecznym obszarze, najwyżej dwa wiersze, nigdy szybciej niż 25 znaków na sekundę; na tle ruchliwego obrazu umieść je na ciemnej, półprzezroczystej podkładce. Przenieś je na górę tylko wtedy, gdy dół musi zostać wolny.',
    beat: 'Przy muzyce tnij w rytm i zgrywaj z rytmem kluczowe wejścia; bez muzyki tnij, gdy tylko ostatni tekst zostanie przeczytany.',
    loop: 'Klip krótszy niż 15 s do feedu w mediach społecznościowych zapętla się: jego ostatnia klatka wraca płynnie do pierwszej. Dłuższy film kończy się klatką końcową utrzymaną co najmniej 2 s.',
  },
}
